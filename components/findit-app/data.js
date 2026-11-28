import {
  Wrench, Lightbulb, Droplet, Utensils, Droplets, GraduationCap, Briefcase,
  Smartphone, Car, BatteryCharging, Sparkles, Leaf, Monitor, BookOpen, Package,
  Send, ShieldCheck, Star, Truck, BadgeCheck, ShieldPlus, PackageSearch,
  Bell, MessageCircle, Wallet, ShieldAlert, Tag, Zap,
  Shirt, Footprints, Gem, Scissors, Brush, Palette, Baby, Dumbbell, Gamepad2, Sofa, ShoppingBasket, PawPrint, Gift,
} from "lucide-react";
import { CATEGORY_LABELS } from "../../lib/categories";

/* Category icons. Categories themselves are now admin-editable, DB-backed
   data (see lib/categoryCatalog.ts, GET /api/categories) — lib/categories.js
   is kept only as this file's static default/fallback, so GROUPS below has
   something real to render before the one live fetch (made once, from
   MainApp) resolves. This map is the fixed set of icon components a
   category's `iconKey` can name; an admin-added category whose iconKey
   isn't in here just falls back to Package rather than breaking anything —
   a database row can't literally contain a React component. */
const CATEGORY_ICON_COMPONENTS = {
  BookOpen, Wrench, Package, Lightbulb, Droplet, Utensils, Droplets,
  GraduationCap, Briefcase, Smartphone, Car, BatteryCharging, Sparkles, Leaf, Monitor,
  Shirt, Footprints, Gem, Scissors, Brush, Palette, Baby, Dumbbell, Gamepad2, Sofa, ShoppingBasket, PawPrint, Gift,
};

const DEFAULT_CATEGORY_ICON_KEYS = {
  fashion: "Shirt",
  shoesbags: "Footprints",
  jewellery: "Gem",
  fabrics: "Scissors",
  hair: "Brush",
  beauty: "Palette",
  reading: "BookOpen",
  tools: "Wrench",
  organization: "Package",
  lighting: "Lightbulb",
  cleaning: "Droplet",
  kitchen: "Utensils",
  bathroom: "Droplets",
  campus: "GraduationCap",
  travel: "Briefcase",
  phonetech: "Smartphone",
  car: "Car",
  power: "BatteryCharging",
  weird: "Sparkles",
  plant: "Leaf",
  desk: "Monitor",
  kids: "Baby",
  sports: "Dumbbell",
  gaming: "Gamepad2",
  furniture: "Sofa",
  food: "ShoppingBasket",
  pets: "PawPrint",
  gifts: "Gift",
};

// Categories whose listings must say their size, until GET /api/categories says otherwise
// (categories.requires_size, migration 053). The server enforces it either way.
const DEFAULT_SIZED_CATEGORIES = new Set(["fashion", "shoesbags", "kids", "sports"]);

export const GROUPS = Object.fromEntries(
  Object.entries(CATEGORY_LABELS).map(([key, label]) => [
    key,
    { label, icon: CATEGORY_ICON_COMPONENTS[DEFAULT_CATEGORY_ICON_KEYS[key]] || Package, requiresSize: DEFAULT_SIZED_CATEGORIES.has(key) },
  ])
);

// Called once by MainApp after GET /api/categories resolves. Mutates GROUPS
// IN PLACE (every consumer already does GROUPS[key] at render time, never a
// module-scope destructure — see e.g. ProductDetail.jsx) rather than
// reassigning the export, so every existing `import { GROUPS }` call site
// picks up a live admin edit on its next render with no changes of its own.
// A category an admin deactivates or removes stays in GROUPS rather than
// being deleted from it — an OLDER listing/request already tagged with that
// category still needs a label/icon to display, same as a lapsed Store plan
// never deletes a seller's existing listings.
// Safe accessor for a product/request's category — GROUPS[key] is undefined
// until applyCategoryOverrides runs for any category outside the static
// default 15 (a brand-new admin-created one), and getProducts()/getRequests()
// resolve independently of, often before, GET /api/categories (see MainApp's
// bootstrap effect) — so that gap is real, not just theoretical. Every
// render-time GROUPS[key] lookup should go through this rather than
// indexing GROUPS directly, the same "never let a database row crash the
// render" principle applyCategoryOverrides above already applies to iconKey.
export function categoryGroup(key) {
  return GROUPS[key] || { label: key || "Uncategorized", icon: Package };
}

export function applyCategoryOverrides(categories) {
  for (const c of categories) {
    GROUPS[c.id] = { label: c.label, icon: CATEGORY_ICON_COMPONENTS[c.iconKey] || Package, requiresSize: Boolean(c.requiresSize) };
  }
}

/* Gradient swatches for ArtBlock — product.art (from /api/products) indexes into this. */
export const ART = [
  "from-[#8B5CF6] to-[#4C1D95]", "from-[#A855F7] to-[#6D28D9]", "from-[#7C3AED] to-[#312E81]",
  "from-[#C026D3] to-[#5B21B6]", "from-[#6D28D9] to-[#1E1B4B]",
];

// Every real notification `type` a route/lib function writes must have an
// entry here — Notifications.jsx renders `<Icon .../>` straight off this
// map, and an unmapped type used to render `<undefined .../>`, which React
// throws on ("Element type is invalid"), crashing the whole screen for
// every recipient. admin_broadcast (lib/broadcast.ts) and support_reply
// (lib/support.ts) were both missing this exact way — Notifications.jsx
// also now falls back to Bell for any type added here late, but keep this
// map complete rather than leaning on that fallback.
export const NOTIFICATION_ICONS = {
  offer: Send,
  delivery: Truck,
  payment: ShieldCheck,
  review: Star,
  seller: BadgeCheck,
  admin: ShieldPlus,
  // A new buyer request matched what this seller sells (or the buyer left
  // it open to any seller) — see lib/repo.ts#notifySellersOfNewRequest.
  request: PackageSearch,
  admin_broadcast: Bell,
  support_reply: MessageCircle,
  // A new message landed in a conversation the recipient didn't have open
  // — see lib/repo.ts#sendMessage. The 4s in-thread poll only ever covered
  // someone already looking at that exact thread.
  message: MessageCircle,
  // A seller's payout actually succeeded, needs manual handling, or was
  // later settled manually by an admin — see lib/payments.ts.
  payout: Wallet,
  // The outcome of a product report, told to the person who filed it (the
  // seller-facing "your listing was flagged/removed" side reuses `seller`,
  // below, since it's the same "status of your account" voice as an
  // application approved/rejected/suspended).
  moderation: ShieldAlert,
  // A price drop or restock on a listing someone has saved (the heart icon)
  // — see lib/repo.ts#updateProduct.
  saved_item: Tag,
  // A paid listing boost ran out — see lib/boosts.ts#notifyExpiredBoosts.
  // Subscription (Store/FindIt Pro) expiry reuses `seller`, above, since
  // it's the same account-status voice — see lib/subscriptions.ts.
  boost: Zap,
};

export const STEPS = ["Awaiting payment", "Seller preparing", "Dispatched", "Out for delivery", "Delivered"];

// How far a seller can move an order on their own. The last step belongs to
// the buyer: "Delivered" means the person who paid confirmed it arrived, and
// that confirmation is what releases the payment. Mirrors
// SELLER_SETTABLE_STATUSES in lib/repo.ts, which enforces the same rule
// server-side.
export const SELLER_STEPS = STEPS.filter((s) => s !== "Delivered");

export const naira = (n) => `₦${Number(n).toLocaleString("en-NG")}`;
