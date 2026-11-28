import crypto from "crypto";
import sharp, { Metadata, OutputInfo } from "sharp";
import { getDb, assertNoError } from "./db";
import { ValidationError } from "./errors";

// Every product photo (and verification photo) is decoded and re-encoded on the server before
// it's stored, so what we serve is only ever a plain picture we made ourselves:
// - anything hidden in the original (EXIF GPS location, camera and owner details, extra data
//   after the image, a crafted chunk aimed at an image library) is dropped;
// - huge "decompression bomb" images are refused before they're decoded in full;
// - photos are turned the right way up (from EXIF) and capped at MAX_SIDE pixels, so buyers
//   download a sensibly sized image.
// It also fingerprints the result (SHA-256 + a 64-bit perceptual hash) so a photo another
// account already uploaded can be spotted when it turns up on a listing (image_uploads,
// migration 054).

export const MAX_INPUT_PIXELS = 40_000_000; // ~ 7700 × 5200: far beyond any phone photo
export const MAX_INPUT_SIDE = 12_000;
export const MAX_SIDE = 2000;
// dHash bits that may differ for two photos to count as the same picture.
export const SAME_PHOTO_DISTANCE = 6;

export type ProcessedImage = {
  buffer: Buffer;
  contentType: "image/webp";
  extension: "webp";
  width: number;
  height: number;
  sha256: string;
  phash: bigint;
};

export async function processImage(input: Buffer): Promise<ProcessedImage> {
  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch {
    throw new ValidationError("That file doesn't look like a valid image.");
  }
  if (!meta.width || !meta.height) throw new ValidationError("That file doesn't look like a valid image.");
  if (meta.width > MAX_INPUT_SIDE || meta.height > MAX_INPUT_SIDE || meta.width * meta.height > MAX_INPUT_PIXELS) {
    throw new ValidationError("That image is too large. Use a photo under 40 megapixels.");
  }
  const animated = (meta.pages ?? 1) > 1;

  let out: { data: Buffer; info: OutputInfo };
  try {
    out = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, animated, failOn: "error" })
      .rotate() // the right way up, from EXIF, before EXIF is dropped
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 }) // no withMetadata(): EXIF/XMP/ICC comments are not copied
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new ValidationError("That image couldn't be read. Try another photo.");
  }

  return {
    buffer: out.data,
    contentType: "image/webp",
    extension: "webp",
    width: out.info.width,
    height: animated && out.info.pageHeight ? out.info.pageHeight : out.info.height,
    sha256: crypto.createHash("sha256").update(out.data).digest("hex"),
    phash: await differenceHash(out.data),
  };
}

// 64-bit difference hash: shrink to 9×8 grey, then one bit per pixel for "brighter than its
// right-hand neighbour". Survives resizing, recompression and small colour changes. Returned as
// a signed 64-bit value so it fits a Postgres bigint.
export async function differenceHash(image: Buffer): Promise<bigint> {
  const { data } = await sharp(image, { limitInputPixels: MAX_INPUT_PIXELS })
    .grayscale()
    .resize(9, 8, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  let bits = BigInt(0);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      bits = (bits << BigInt(1)) | BigInt(data[y * 9 + x] > data[y * 9 + x + 1] ? 1 : 0);
    }
  }
  return BigInt.asIntN(64, bits);
}

export function hammingDistance(a: bigint, b: bigint): number {
  let x = BigInt.asUintN(64, a ^ b);
  let n = 0;
  const one = BigInt(1);
  while (x > BigInt(0)) {
    n += Number(x & one);
    x >>= one;
  }
  return n;
}

export async function recordImageUpload(url: string, userId: string, image: ProcessedImage): Promise<void> {
  const result = await getDb().from("image_uploads").insert({
    url,
    user_id: userId,
    sha256: image.sha256,
    phash: image.phash.toString(),
    width: image.width,
    height: image.height,
  });
  assertNoError(result, "recording image upload");
}

// Checks the photos on a listing being saved by sellerUserId.
// - A photo that's new to this listing must be one this seller uploaded (or one already on
//   another of their own listings, for photos from before uploads were recorded). Otherwise a
//   listing could simply point at another store's photo URLs.
// - Returns a reason when a photo matches one another account uploaded, for the listing to go
//   to review (it stays visible; an admin decides).
export async function checkListingImages(input: {
  sellerUserId: string;
  sellerId: string | null;
  images: string[];
  alreadyOnListing?: string[];
}): Promise<{ flagReason: string | null }> {
  const fresh = input.images.filter((u) => !(input.alreadyOnListing ?? []).includes(u));
  if (fresh.length === 0) return { flagReason: null };
  const db = getDb();

  const uploadsResult = await db.from("image_uploads").select("url, user_id, sha256, phash").in("url", fresh);
  const uploads = assertNoError(uploadsResult, "checking listing photos") as Array<{ url: string; user_id: string; sha256: string; phash: string | number }>;
  const byUrl = new Map(uploads.map((u) => [u.url, u]));

  const unrecorded = fresh.filter((u) => !byUrl.has(u));
  if (unrecorded.length && input.sellerId) {
    const usedResult = await db.from("product_images").select("url, product_id").in("url", unrecorded);
    const used = assertNoError(usedResult, "checking listing photos") as Array<{ url: string; product_id: string }>;
    const productIds = [...new Set(used.map((r) => r.product_id))];
    const mineResult = productIds.length
      ? await db.from("products").select("id").in("id", productIds).eq("seller_id", input.sellerId)
      : { data: [], error: null };
    const mine = new Set((assertNoError(mineResult, "checking listing photos") as Array<{ id: string }>).map((r) => r.id));
    const own = new Set(used.filter((r) => mine.has(r.product_id)).map((r) => r.url));
    if (unrecorded.some((u) => !own.has(u))) throw new ValidationError("Upload your own photos for this listing.");
  } else if (unrecorded.length) {
    throw new ValidationError("Upload your own photos for this listing.");
  }
  if (uploads.some((u) => u.user_id !== input.sellerUserId)) {
    throw new ValidationError("Upload your own photos for this listing.");
  }

  for (const u of uploads) {
    const similar = await db.rpc("similar_images_from_others", {
      p_sha256: u.sha256,
      p_phash: String(u.phash),
      p_user_id: input.sellerUserId,
      p_max_distance: SAME_PHOTO_DISTANCE,
    });
    const rows = (similar.error ? [] : similar.data ?? []) as Array<{ url: string }>;
    if (rows.length) return { flagReason: "A photo on this listing matches a photo another account uploaded." };
  }
  return { flagReason: null };
}

// Sends a listing to review with this reason, unless an admin already acted on it. The listing
// stays visible (moderation 'under_review' is a soft flag, see lib/repo.ts).
export async function flagListingForReview(productId: string, reason: string): Promise<void> {
  const result = await getDb()
    .from("products")
    .update({ moderation_status: "under_review", moderation_reason: reason })
    .eq("id", productId)
    .eq("moderation_status", "active");
  assertNoError(result, "flagging listing for review");
}

// The user account that owns a store, for checks made on a seller's behalf (an admin editing).
export async function userIdForSeller(sellerId: string | null): Promise<string | null> {
  if (!sellerId) return null;
  const result = await getDb().from("sellers").select("user_id").eq("id", sellerId).maybeSingle();
  const row = assertNoError(result, "loading store owner") as { user_id: string } | null;
  return row?.user_id ?? null;
}
