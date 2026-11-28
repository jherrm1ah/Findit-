import { createClient, SupabaseClient } from "@supabase/supabase-js";
import crypto from "crypto";
import { ValidationError } from "./repo";
import { processImage, ProcessedImage } from "./imageSafety";

const BUCKET = "product-images";
// Verification evidence (product/shop photos submitted for seller trust
// review) is NOT public — unlike product images, this can include a home-
// based seller's shop interior or other material they only intended an
// admin to see. Served only via short-lived signed URLs, only to the owning
// seller or an admin — see getSignedEvidenceUrl and
// app/api/sellers/me/verification and app/api/admin/seller-verifications.
const EVIDENCE_BUCKET = "seller-verification";

let client: SupabaseClient | null = null;
const bucketsEnsured = new Set<string>();

function getSupabase(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Image uploads aren't configured yet (missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)."
    );
  }
  if (!client) {
    client = createClient(url, key, { auth: { persistSession: false } });
  }
  return client;
}

// Creates a bucket on first use so there's no manual dashboard setup step,
// the same way lib/db.ts creates tables on first use.
async function ensureBucket(supabase: SupabaseClient, bucket: string, isPublic: boolean) {
  if (bucketsEnsured.has(bucket)) return;
  const { data: buckets, error: listError } = await supabase.storage.listBuckets();
  if (listError) throw new Error(listError.message);
  if (!buckets?.some((b) => b.name === bucket)) {
    const { error: createError } = await supabase.storage.createBucket(bucket, {
      public: isPublic,
      fileSizeLimit: "5MB",
    });
    if (createError && !/already exists/i.test(createError.message)) {
      throw new Error(createError.message);
    }
  }
  bucketsEnsured.add(bucket);
}

// Real file-signature ("magic bytes") checks — the multipart Content-Type a
// client sends is just a string it typed; nothing stops a request claiming
// "image/png" while the bytes are actually an HTML/script payload. This
// checks what the file's first bytes actually are, independent of whatever
// the client declared, so a spoofed Content-Type can't get past validation.
const SIGNATURES: Record<string, (b: Buffer) => boolean> = {
  "image/jpeg": (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/png": (b) =>
    b.length >= 8 &&
    b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
    b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a,
  "image/gif": (b) =>
    b.length >= 6 &&
    b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 &&
    (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61,
  "image/webp": (b) =>
    b.length >= 12 &&
    b.subarray(0, 4).toString("ascii") === "RIFF" &&
    b.subarray(8, 12).toString("ascii") === "WEBP",
};


export function matchesDeclaredImageType(buffer: Buffer, declaredType: string): boolean {
  const check = SIGNATURES[declaredType];
  return check ? check(buffer) : false;
}

// Returns the public URL plus the re-encoded image's fingerprint (lib/imageSafety.ts), for the
// caller to record against the uploader.
export async function uploadProductImage(
  buffer: Buffer,
  declaredType: string
): Promise<{ url: string; image: ProcessedImage }> {
  if (!matchesDeclaredImageType(buffer, declaredType)) {
    throw new ValidationError("That file doesn't look like a valid image.");
  }
  // Decoded and re-encoded: location/camera data and anything hidden in the file are dropped.
  const image = await processImage(buffer);

  const supabase = getSupabase();
  await ensureBucket(supabase, BUCKET, true);

  // The stored path never uses the client-supplied filename at all — only a
  // random id plus an extension WE choose from the verified type. This
  // rules out path traversal, dangerous filenames (e.g. a double extension
  // like "photo.jpg.html"), and any filename-based trickery entirely.
  const path = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}.${image.extension}`;

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, image.buffer, { contentType: image.contentType, upsert: false, cacheControl: "31536000" });
  if (uploadError) throw new Error(uploadError.message);

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return { url: data.publicUrl, image };
}

// Same validation as uploadProductImage, but into the PRIVATE evidence
// bucket and returning a storage PATH, never a public URL — nothing calls
// getPublicUrl on this bucket, because it isn't public. Scoped under
// `${sellerId}/` so an admin browsing evidence can tell at a glance whose
// submission a file belongs to, and so a compromised path can't collide
// across sellers.
export async function uploadVerificationEvidence(
  buffer: Buffer,
  declaredType: string,
  sellerId: string
): Promise<string> {
  if (!matchesDeclaredImageType(buffer, declaredType)) {
    throw new ValidationError("That file doesn't look like a valid image.");
  }

  const supabase = getSupabase();
  await ensureBucket(supabase, EVIDENCE_BUCKET, false);

  // ID documents and shop photos lose their location and camera data the same way.
  const image = await processImage(buffer);
  const path = `${sellerId}/${Date.now()}-${crypto.randomBytes(8).toString("hex")}.${image.extension}`;
  const { error: uploadError } = await supabase.storage
    .from(EVIDENCE_BUCKET)
    .upload(path, image.buffer, { contentType: image.contentType, upsert: false });
  if (uploadError) throw new Error(uploadError.message);
  return path;
}

// Short-lived (10 minute) signed URL — the only way anything outside the
// service role can ever read a file in the private evidence bucket. Callers
// (app/api/sellers/me/verification, app/api/admin/seller-verifications) are
// responsible for checking the caller is the owning seller or an admin
// BEFORE calling this; it does no authorization of its own.
export async function getSignedEvidenceUrl(path: string): Promise<string | null> {
  const supabase = getSupabase();
  const { data, error } = await supabase.storage.from(EVIDENCE_BUCKET).createSignedUrl(path, 600);
  if (error) return null;
  return data.signedUrl;
}
