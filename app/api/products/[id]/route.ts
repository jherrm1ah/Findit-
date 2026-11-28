import { NextRequest, NextResponse } from "next/server";
import { checkListingImages, flagListingForReview, userIdForSeller } from "@/lib/imageSafety";
import { getProduct, updateProduct, deleteProduct, isValidProductImageUrl, getSellerIdForUser, getSellerStatusForUser, assertSellerCanTransact, Product, MAX_PRODUCT_IMAGES } from "@/lib/repo";
import { getSessionUser, User } from "@/lib/auth";
import { errorResponse } from "@/lib/errors";
import { sellerOwnsItem } from "@/lib/sellerIdentityMatch";

function storagePrefix(): string {
  return `${process.env.SUPABASE_URL ?? ""}/storage/v1/object/public/product-images/`;
}

// Matching by business name alone isn't safe once two sellers can share a
// name (business_name has no uniqueness constraint) — sellerOwnsItem also
// requires seller_id to agree when both sides have one. See migration 009.
async function canManage(user: User | null, product: Product): Promise<boolean> {
  if (user?.role === "admin") return true;
  if (user?.role !== "seller") return false;
  const callerSellerId = await getSellerIdForUser(user.id);
  return sellerOwnsItem(user.businessName, callerSellerId, product.seller, product.sellerId);
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const product = await getProduct(params.id);
  if (!product) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const user = await getSessionUser(req);
  if (!(await canManage(user, product))) {
    return NextResponse.json(
      { error: "Only the seller who owns this listing (or an admin) can edit it." },
      { status: 403 }
    );
  }

  let body: {
    name?: string;
    category?: string;
    price?: number;
    images?: string[];
    lat?: number | null;
    lng?: number | null;
    active?: boolean;
    description?: string | null;
    condition?: "New" | "Used" | null;
    qty?: number;
    location?: string | null;
    deliveryOption?: "Delivery" | "Pickup" | "Both" | null;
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
  if (body.images !== undefined) {
    if (!Array.isArray(body.images) || body.images.some((u) => typeof u !== "string")) {
      return NextResponse.json({ error: "images must be an array of strings" }, { status: 400 });
    }
    if (body.images.length > MAX_PRODUCT_IMAGES) {
      return NextResponse.json({ error: `You can add up to ${MAX_PRODUCT_IMAGES} photos.` }, { status: 400 });
    }
    if (body.images.some((u) => !isValidProductImageUrl(u, storagePrefix()))) {
      return NextResponse.json(
        { error: "Every photo must be an image uploaded through FindIt." },
        { status: 400 }
      );
    }
  }

  // Taking a listing down yourself (active: false, nothing else) is always
  // allowed regardless of seller status — a suspended seller can still
  // remove their own content. Anything else editing a live listing
  // (including reactivating one) requires the same approved-seller check
  // creating a new listing does.
  const isSelfTakedownOnly = body.active === false && Object.keys(body).length === 1;
  if (user?.role === "seller" && !isSelfTakedownOnly) {
    try {
      assertSellerCanTransact(await getSellerStatusForUser(user.id));
    } catch (err) {
      return errorResponse(err, "Your seller account isn't approved to edit listings.");
    }
  }

  try {
    let flagReason: string | null = null;
    if (body.images !== undefined) {
      // Photos new to this listing must be the store owner's own uploads (also when an admin edits).
      const ownerUserId = user!.role === "seller" ? user!.id : await userIdForSeller(product.sellerId);
      if (ownerUserId) {
        ({ flagReason } = await checkListingImages({
          sellerUserId: ownerUserId,
          sellerId: product.sellerId,
          images: body.images,
          alreadyOnListing: product.images,
        }));
      }
    }
    const updated = await updateProduct(params.id, body);
    if (flagReason && updated) {
      await flagListingForReview(params.id, flagReason);
      return NextResponse.json({ product: { ...updated, moderationStatus: "under_review", moderationReason: flagReason } });
    }
    return NextResponse.json({ product: updated });
  } catch (err) {
    return errorResponse(err, "Couldn't update that listing.");
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const product = await getProduct(params.id);
  if (!product) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const user = await getSessionUser(req);
  if (!(await canManage(user, product))) {
    return NextResponse.json(
      { error: "Only the seller who owns this listing (or an admin) can delete it." },
      { status: 403 }
    );
  }

  try {
    await deleteProduct(params.id, user?.role === "admin" ? user.id : null);
  } catch (err) {
    return errorResponse(err, "Couldn't delete that listing.");
  }
  return NextResponse.json({ ok: true });
}
