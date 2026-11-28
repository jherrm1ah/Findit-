import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { uploadProductImage } from "@/lib/storage";
import { recordImageUpload } from "@/lib/imageSafety";
import { checkRateLimit } from "@/lib/rateLimit";
import { errorResponse } from "@/lib/errors";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_UPLOADS = 20;
const WINDOW_MS = 15 * 60 * 1000;

export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) {
    return NextResponse.json({ error: "Log in first." }, { status: 401 });
  }

  // This endpoint is shared by product photos, store branding, seller
  // verification... and account avatars — a pending/rejected/suspended
  // seller uploading their own profile photo isn't a restricted seller
  // action, so it isn't gated here. The actual restricted actions
  // (creating a listing, setting store branding) each independently check
  // assertSellerCanTransact/assertCanCustomizeStore before the resulting
  // URL is ever attached to anything public.
  const { allowed, retryAfterSeconds } = await checkRateLimit(`upload:${user.id}`, MAX_UPLOADS, WINDOW_MS);
  if (!allowed) {
    return NextResponse.json(
      { error: "Too many uploads. Try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Invalid upload." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided." }, { status: 400 });
  }
  if (!ALLOWED_TYPES.has(file.type)) {
    return NextResponse.json(
      { error: "Only JPEG, PNG, WEBP, or GIF images are allowed." },
      { status: 400 }
    );
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "Image must be smaller than 5MB." }, { status: 400 });
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    // uploadProductImage verifies the file's actual bytes match file.type
    // (not just the client's say-so) and never uses the original filename.
    const { url, image } = await uploadProductImage(buffer, file.type);
    // Who uploaded it and its fingerprint, so listings can only use their own seller's photos
    // and a photo another account already uploaded gets noticed (lib/imageSafety.ts).
    await recordImageUpload(url, user.id, image);
    return NextResponse.json({ url });
  } catch (err) {
    return errorResponse(err, "Couldn't upload that image.");
  }
}
