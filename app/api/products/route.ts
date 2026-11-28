import { NextRequest, NextResponse } from "next/server";
import { checkListingImages, flagListingForReview } from "@/lib/imageSafety";
import { listProducts, createProduct, getSellerStatusForUser, assertSellerCanTransact, getSellerIdForUser, isValidProductImageUrl, MAX_PRODUCT_IMAGES } from "@/lib/repo";
import { getSessionUser } from "@/lib/auth";
import { errorResponse } from "@/lib/errors";
import { checkRateLimit } from "@/lib/rateLimit";

const MAX_LISTINGS = 30;
const WINDOW_MS = 60 * 60 * 1000;

// The public feed is the same for everyone, so Vercel's CDN may serve it for a few seconds
// before asking again (and keep serving the last copy while it refreshes). Most app opens then
// never reach the server or the database. A seller who just changed something asks with
// ?fresh=… (components/findit-app/api.js), which the CDN treats as a different address.
export async function GET() {
  return NextResponse.json(
    { products: await listProducts() },
    { headers: { "Cache-Control": "public, max-age=0, s-maxage=15, stale-while-revalidate=60" } }
  );
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (user?.role !== "seller") {
    return NextResponse.json({ error: "Seller access required." }, { status: 403 });
  }

  // An admin's approve/reject/suspend decision must actually control
  // whether a seller can list — see assertSellerCanTransact, the one place
  // this lifecycle is enforced (pending/rejected/suspended all blocked now,
  // not just rejected).
  try {
    assertSellerCanTransact(await getSellerStatusForUser(user.id));
  } catch (err) {
    return errorResponse(err, "Your seller account isn't approved to list products.");
  }

  const { allowed, retryAfterSeconds } = await checkRateLimit(`listing:${user.id}`, MAX_LISTINGS, WINDOW_MS);
  if (!allowed) {
    return NextResponse.json(
      { error: "Too many listings created recently. Try again later." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } }
    );
  }

  let body: {
    category?: string;
    name?: string;
    price?: number;
    images?: string[];
    lat?: number | null;
    lng?: number | null;
    description?: string | null;
    condition?: string;
    qty?: number;
    location?: string | null;
    deliveryOption?: string;
    deliveryFee?: number | null;
    deliveryPricing?: "free" | "fixed" | "location" | null;
    deliveryRates?: Record<string, number> | null;
    weightG?: number | null;
    lengthCm?: number | null;
    widthCm?: number | null;
    heightCm?: number | null;
    shippingProfileId?: string | null;
    color?: string | null;
    variation?: string | null;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.category || !body.name || typeof body.price !== "number") {
    return NextResponse.json(
      { error: "category, name, and price are required" },
      { status: 400 }
    );
  }
  // FindIt is new-condition only — this is the policy boundary at the HTTP
  // edge; createProduct enforces the same thing independently (see its own
  // comment) so this isn't the only thing standing between a request and a
  // "Used" listing actually landing in the database.
  if (body.condition !== "New") {
    return NextResponse.json(
      { error: "New listings must be marked \"New\" — FindIt only accepts new-condition listings." },
      { status: 400 }
    );
  }
  if (body.deliveryOption !== "Delivery" && body.deliveryOption !== "Pickup" && body.deliveryOption !== "Both") {
    return NextResponse.json({ error: "deliveryOption must be Delivery, Pickup, or Both" }, { status: 400 });
  }
  if (body.images !== undefined) {
    if (!Array.isArray(body.images) || body.images.some((u) => typeof u !== "string")) {
      return NextResponse.json({ error: "images must be an array of strings" }, { status: 400 });
    }
    if (body.images.length > MAX_PRODUCT_IMAGES) {
      return NextResponse.json({ error: `You can add up to ${MAX_PRODUCT_IMAGES} photos.` }, { status: 400 });
    }
    // Every photo must come from our own upload endpoint, never an
    // arbitrary external URL — otherwise anyone could point a listing at a
    // tracking pixel served to every viewer, or content we don't control.
    if (body.images.some((u) => !isValidProductImageUrl(u, storagePrefix()))) {
      return NextResponse.json(
        { error: "Every photo must be an image uploaded through FindIt." },
        { status: 400 }
      );
    }
  }

  try {
    // Looked up alongside the text business name so the reliable seller_id
    // (migration 009) gets recorded on every new listing — see
    // lib/sellerIdentityMatch.ts for why this can't just be guessed later.
    const sellerId = await getSellerIdForUser(user.id);
    // Only this seller's own uploads; a photo another account uploaded sends it to review.
    const { flagReason } = await checkListingImages({ sellerUserId: user.id, sellerId, images: body.images ?? [] });
    const product = await createProduct({
      category: body.category,
      name: body.name,
      price: body.price,
      seller: user.businessName!,
      sellerId,
      images: body.images ?? [],
      // Sent by the client from the seller's current known location (see
      // components/findit-app/location.js); null if they haven't granted it.
      lat: typeof body.lat === "number" ? body.lat : null,
      lng: typeof body.lng === "number" ? body.lng : null,
      description: body.description ?? null,
      condition: body.condition,
      qty: typeof body.qty === "number" ? body.qty : undefined,
      location: body.location ?? null,
      deliveryOption: body.deliveryOption,
      deliveryFee: body.deliveryFee ?? 0,
      deliveryPricing: body.deliveryPricing ?? null,
      deliveryRates: body.deliveryRates ?? null,
      weightG: body.weightG ?? null,
      lengthCm: body.lengthCm ?? null,
      widthCm: body.widthCm ?? null,
      heightCm: body.heightCm ?? null,
      shippingProfileId: body.shippingProfileId ?? null,
      color: body.color ?? null,
      variation: body.variation ?? null,
    });
    if (flagReason) {
      await flagListingForReview(product.id, flagReason);
      return NextResponse.json({ product: { ...product, moderationStatus: "under_review", moderationReason: flagReason } });
    }
    return NextResponse.json({ product });
  } catch (err) {
    return errorResponse(err, "Couldn't create that listing.");
  }
}

function storagePrefix(): string {
  return `${process.env.SUPABASE_URL ?? ""}/storage/v1/object/public/product-images/`;
}
