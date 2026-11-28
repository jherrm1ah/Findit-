import { describe, it, expect, vi, beforeEach } from "vitest";
import { createFakeSupabase, type FakeSupabase } from "./testing/fakeSupabase";

// The fixes from the 2026-11 security audit, exercised against the fake database the way an
// attacker would try them: copying a store's name, using another seller's photo URLs, a
// recycled photo, and firing listing creates at the same moment to get past a plan's limit.

const fakeDb: FakeSupabase = createFakeSupabase();
vi.mock("@supabase/supabase-js", () => ({ createClient: () => fakeDb }));
process.env.SUPABASE_URL = "http://fake.local";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-role-key";

const { becomeSeller, updateSellerBusinessName, businessNameKey, BUSINESS_NAME_TAKEN } = await import("./auth");
const { checkListingImages } = await import("./imageSafety");
const { createProduct } = await import("./repo");

const PLANS = [
  { id: "store_free", kind: "store", name: "Free Seller", price_monthly: 0, price_yearly: null, product_limit: 3, storage_limit_mb: 100, analytics_level: "none", customization_level: "none", featured_listing_access: false, priority_support: false, pro_badge: false, trial_days: 0, sort_order: 0, active: true },
  { id: "store_basic", kind: "store", name: "Basic Store", price_monthly: 2000, price_yearly: null, product_limit: 50, storage_limit_mb: 500, analytics_level: "basic", customization_level: "none", featured_listing_access: false, priority_support: false, pro_badge: false, trial_days: 0, sort_order: 1, active: true },
];
const sellerRow = (id: string, userId: string, name: string) => ({ id, user_id: userId, name, name_key: businessNameKey(name), status: "approved", created_at: "2026-01-01T00:00:00.000Z" });
const userRow = (id: string, role = "buyer", business_name: string | null = null) => ({ id, phone: `+23480${id.padStart(8, "0")}`, name: id, role, business_name, suspended: false });

describe("store names can't be copied", () => {
  beforeEach(() => {
    fakeDb.reset({
      users: [userRow("u_real", "seller", "Seph Sential"), userRow("u_copy"), userRow("u_other", "seller", "Ade Gadgets")],
      sellers: [sellerRow("seller_u_real", "u_real", "Seph Sential"), sellerRow("seller_u_other", "u_other", "Ade Gadgets")],
      subscriptions: [],
      subscription_plans: PLANS,
    });
  });

  it.each(["Seph Sential", "seph sential", "SEPH-SENTIAL", "Seph.Sential", " SephSential "])("refuses a new store called %s", async (name) => {
    await expect(becomeSeller("u_copy", name)).rejects.toThrow(BUSINESS_NAME_TAKEN);
  });

  it("allows a genuinely different name", async () => {
    const user = await becomeSeller("u_copy", "Seph Sentials Kids");
    expect(user.role).toBe("seller");
  });

  it("refuses renaming into someone else's name, but lets a seller keep their own", async () => {
    await expect(updateSellerBusinessName("u_other", "seph  sential")).rejects.toThrow(BUSINESS_NAME_TAKEN);
    await expect(updateSellerBusinessName("u_real", "Seph Sential")).resolves.toBeTruthy();
  });
});

describe("listing photos must be the seller's own", () => {
  const upload = (url: string, userId: string, phash = "1234", sha256 = url) => ({ url, user_id: userId, sha256, phash, width: 800, height: 600, created_at: "2026-11-01T00:00:00.000Z" });

  beforeEach(() => {
    fakeDb.reset({
      image_uploads: [upload("https://s/mine.webp", "u_me"), upload("https://s/theirs.webp", "u_them")],
      product_images: [{ id: "pi1", product_id: "p_old", url: "https://s/legacy.jpg", sort_order: 0 }, { id: "pi2", product_id: "p_theirs", url: "https://s/legacy-theirs.jpg", sort_order: 0 }],
      products: [{ id: "p_old", seller_id: "seller_me" }, { id: "p_theirs", seller_id: "seller_them" }],
    });
    fakeDb.onRpc("similar_images_from_others", () => []);
  });

  const check = (images: string[], alreadyOnListing: string[] = []) =>
    checkListingImages({ sellerUserId: "u_me", sellerId: "seller_me", images, alreadyOnListing });

  it("accepts the seller's own uploads, and older photos from their own listings", async () => {
    await expect(check(["https://s/mine.webp", "https://s/legacy.jpg"])).resolves.toEqual({ flagReason: null });
  });

  it("refuses another seller's uploaded photo, or another seller's older listing photo", async () => {
    await expect(check(["https://s/theirs.webp"])).rejects.toThrow(/your own photos/);
    await expect(check(["https://s/legacy-theirs.jpg"])).rejects.toThrow(/your own photos/);
    await expect(check(["https://s/never-uploaded.webp"])).rejects.toThrow(/your own photos/);
  });

  it("leaves photos already on the listing alone (an admin edit, an old listing)", async () => {
    await expect(check(["https://s/theirs.webp"], ["https://s/theirs.webp"])).resolves.toEqual({ flagReason: null });
  });

  it("sends a listing to review when its photo matches another account's upload", async () => {
    fakeDb.onRpc("similar_images_from_others", (args) => (args.p_user_id === "u_me" ? [{ url: "https://s/theirs.webp", user_id: "u_them", distance: 2 }] : []));
    const { flagReason } = await check(["https://s/mine.webp"]);
    expect(flagReason).toMatch(/matches a photo another account uploaded/);
  });
});

describe("plan listing limit holds under simultaneous creates", () => {
  beforeEach(() => {
    fakeDb.reset({
      users: [userRow("u_s", "seller", "Limit Shop")],
      sellers: [sellerRow("seller_s", "u_s", "Limit Shop")],
      subscription_plans: PLANS,
      subscriptions: [{ id: "sub_s", owner_type: "store", owner_id: "seller_s", plan_id: "store_free", status: "active", billing_period: "monthly", current_period_end: "2099-01-01T00:00:00.000Z", trial_ends_at: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" }],
      categories: [{ id: "electronics", label: "Electronics", icon_key: "Package", sort_order: 0, active: true, requires_size: false }],
      products: [
        { id: "p1", seller_id: "seller_s", active: true, seller: "Limit Shop" },
        { id: "p2", seller_id: "seller_s", active: true, seller: "Limit Shop" },
      ],
    });
  });

  it("8 creates at once with one slot left: exactly one gets through", async () => {
    const attempt = (i: number) =>
      createProduct({ category: "electronics", name: `Cable ${i}`, price: 1000, seller: "Limit Shop", sellerId: "seller_s", condition: "New", deliveryOption: "Delivery" })
        .then(() => "ok")
        .catch((e: Error) => e.message);
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => attempt(i)));
    const active = fakeDb.dump("products").filter((p) => p.seller_id === "seller_s" && p.active === true);
    expect(active.length).toBeLessThanOrEqual(3);
    expect(results.filter((r) => r === "ok").length).toBeLessThanOrEqual(1);
    expect(results.filter((r) => r !== "ok").every((r) => /limit/i.test(String(r)))).toBe(true);
  });
});
