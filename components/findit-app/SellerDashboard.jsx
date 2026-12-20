"use client";

import { MAX_PRODUCT_DESCRIPTION_LENGTH } from "@/lib/productLimits";
import { useEffect, useMemo, useState } from "react";
import NextImage from "next/image";
import { motion, AnimatePresence } from "motion/react";
import { CheckCircle2, Truck, Send, LayoutDashboard, Package, ArrowRight, Plus, Pencil, Trash2, Image as ImageIcon, MapPin, Clock, MessageCircle, Crown, EyeOff, Palette, Lock, BarChart3, TrendingUp, ShieldCheck, ShieldAlert, AlertTriangle, Landmark, Link2 as LinkIcon, Star, X, Sparkles, Store, Copy, Check, LayoutTemplate, Megaphone } from "lucide-react";
import { naira, SELLER_STEPS, GROUPS } from "./data";
import { Pill, Field } from "./shared";
import { api } from "./api";
import { haversineKm, formatDistanceKm } from "@/lib/geo";
import DeliveryPricingField, { pricingFormFrom, pricingFormValid, pricingPayload } from "./DeliveryPricingField";
import { applyProPurchaseDiscount } from "@/lib/proPricing";
import { DURATION, EASE, STAGGER_CONTAINER, SPRING_BOUNCY, press } from "./motion";
import DeliveryDetails from "./DeliveryDetails";
import SetupGuide, { setupSteps } from "./SetupGuide";
import { needsUrgentPayoutPrompt } from "@/lib/sellerSetup";
import PushPrompt from "./PushPrompt";
import SellerMenu, { SellerMenuBar, currentLabel } from "./SellerMenu";
import SellerCustomers from "./SellerCustomers";
import SellerShipping from "./SellerShipping";
import { isLowStock, isBoosted, customersFromOrders } from "@/lib/sellerCustomers";

// A bouncier mount pop for this dashboard's listing/order cards — scale
// only, no rotate/tilt. This screen manages real inventory and payouts, so
// it stays a notch more grounded than Home's card grid (which does tilt).
const bounceCard = { initial: { opacity: 0, y: 10, scale: 0.96 }, animate: { opacity: 1, y: 0, scale: 1 }, transition: SPRING_BOUNCY };
const ORDER_ITEM = { hidden: { opacity: 0, y: 14, scale: 0.97 }, visible: { opacity: 1, y: 0, scale: 1, transition: SPRING_BOUNCY } };
// For positive/promotional actions only (add listing, boost) — delete/edit
// keep the plain `press` feedback so destructive actions never feel playful.
const bouncyPress = { whileTap: { scale: 0.93 }, transition: SPRING_BOUNCY };

// Display-only call into the real lib/proPricing.ts#applyProPurchaseDiscount
// — used by the boost picker and AdvertiseCard's plan picker so a FindIt
// Pro seller sees the price they'll actually be charged, not the
// undiscounted list price. Calling the real function (not a hardcoded
// mirror of its 20%) means this can never drift from what checkout
// actually charges; the real discount is still always recomputed
// server-side at checkout — this never decides what anyone pays.
function proDisplayPrice(price) {
  return applyProPurchaseDiscount(price, true);
}

function budgetLabel(r) {
  if (!r.budgetMin && !r.budgetMax) return "Open";
  if (r.budgetMin && r.budgetMax && r.budgetMin !== r.budgetMax) {
    return `${naira(r.budgetMin)}–${naira(r.budgetMax).replace("₦", "")}`;
  }
  return naira(r.budgetMax || r.budgetMin);
}

function statusTone(status) {
  if (status === "Delivered") return "green";
  if (status === "Awaiting payment" || status === "Cancelled") return "stone";
  return "gold";
}

// SELLER_STEPS deliberately excludes "Delivered" (only the buyer can mark an
// order delivered) — so SELLER_STEPS.indexOf("Delivered") returns -1, and a
// naive `SELLER_STEPS[SELLER_STEPS.indexOf(status) + 1]` reads index 0
// instead of "no next step": every delivered order would compute
// nextStatus = "Awaiting payment" (index 0's value, truthy), rendering an
// enabled "Mark as Awaiting payment" button on every completed order
// instead of the "Delivered — payment released" pill.
function nextSellerStep(status) {
  if (status === "Delivered" || status === "Cancelled") return undefined;
  return SELLER_STEPS[SELLER_STEPS.indexOf(status) + 1];
}

// deliveryOption/deliveryFee are what the buyer chooses from at checkout:
// the fee is added to the price only if they choose delivery.
const EMPTY_OFFER = { price: "", deliveryOption: "Both", deliveryFee: "", eta: "", warranty: "", note: "" };
const OFFER_DELIVERY_LABELS = { Both: "Delivery or pickup", Delivery: "Delivery only", Pickup: "Pickup only" };

function OfferForm({ onSend, onCancel, sending }) {
  const [form, setForm] = useState(EMPTY_OFFER);
  const feeOk = form.deliveryOption === "Pickup" || form.deliveryFee === "" || (Number.isInteger(Number(form.deliveryFee)) && Number(form.deliveryFee) >= 0);
  const valid = Number(form.price) > 0 && feeOk && form.eta.trim() && form.warranty.trim();

  return (
    <div className="bg-[#F5F2FC] rounded-xl p-3 mt-2 space-y-2.5">
      <Field label="Your price (₦)">
        <input
          type="number"
          min={1}
          value={form.price}
          onChange={(e) => setForm({ ...form, price: e.target.value })}
          className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Delivery">
          <select
            value={form.deliveryOption}
            onChange={(e) => setForm({ ...form, deliveryOption: e.target.value })}
            className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
          >
            {Object.entries(OFFER_DELIVERY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </Field>
        {form.deliveryOption !== "Pickup" && (
          <Field label="Delivery fee (₦)">
            <input
              type="number"
              min={0}
              inputMode="numeric"
              value={form.deliveryFee}
              onChange={(e) => setForm({ ...form, deliveryFee: e.target.value })}
              placeholder="0 = free"
              className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
            />
          </Field>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="ETA">
          <input
            value={form.eta}
            onChange={(e) => setForm({ ...form, eta: e.target.value })}
            placeholder="e.g. 1–2 days"
            className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
          />
        </Field>
        <Field label="Warranty">
          <input
            value={form.warranty}
            onChange={(e) => setForm({ ...form, warranty: e.target.value })}
            placeholder="e.g. 6 months"
            className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
          />
        </Field>
      </div>
      <Field label="Note to buyer (optional)">
        <textarea
          value={form.note}
          onChange={(e) => setForm({ ...form, note: e.target.value })}
          rows={2}
          className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none resize-none"
        />
      </Field>
      <div className="flex gap-2 pt-1">
        <button
          onClick={() => onSend(form)}
          disabled={sending || !valid}
          className={`flex-1 text-white text-[12px] font-semibold py-2 rounded-lg ${sending || !valid ? "opacity-50" : ""}`}
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          {sending ? "Sending…" : "Send offer"}
        </button>
        <button onClick={onCancel} disabled={sending} className="px-3 text-[12px] font-semibold text-[#6B6483] border border-[#ECE9F7] rounded-lg bg-white">
          Cancel
        </button>
      </div>
    </div>
  );
}

// Keep in sync with lib/repo.ts#MAX_PRODUCT_IMAGES — this just decides when
// to hide the "add photo" slot, the server is what actually enforces it.
const MAX_PRODUCT_IMAGES = 4;
const DELIVERY_OPTIONS = ["Delivery", "Pickup", "Both"];

const EMPTY_FORM = {
  name: "",
  category: Object.keys(GROUPS)[0],
  price: "",
  images: [],
  description: "",
  condition: "New",
  qty: "1",
  location: "",
  deliveryOption: "Delivery",
  deliveryPricing: "",
  shippingProfileId: "",
  deliveryFee: "",
  deliveryRates: [],
  weightKg: "",
  lengthCm: "",
  widthCm: "",
  heightCm: "",
  color: "",
  variation: "",
};

function ListingForm({ initial, onSave, onCancel, saving, onUploadImage, shippingProfiles = [] }) {
  const [form, setForm] = useState(initial);
  const [uploading, setUploading] = useState(false);
  const [generatingDescription, setGeneratingDescription] = useState(false);

  const addPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const url = await onUploadImage(file);
      setForm((f) => ({ ...f, images: [...f.images, url] }));
    } catch {
      // onUploadImage already surfaces a toast on failure
    } finally {
      setUploading(false);
    }
  };

  const removePhoto = (url) => setForm((f) => ({ ...f, images: f.images.filter((u) => u !== url) }));

  const generateDescription = async () => {
    setGeneratingDescription(true);
    try {
      const description = await api.generateProductDescription({
        name: form.name,
        categoryLabel: GROUPS[form.category]?.label ?? form.category,
        condition: form.condition || null,
        color: form.color || null,
        variation: form.variation || null,
      });
      setForm((f) => ({ ...f, description }));
    } catch {
      // MainApp already surfaces a toast on the underlying request; nothing
      // else to do here but leave the field as the seller left it.
    } finally {
      setGeneratingDescription(false);
    }
  };

  // Clothes, shoes and the like must say their size (categories.requires_size; the server checks too).
  const needsSize = Boolean(GROUPS[form.category]?.requiresSize);
  const sizeMissing = needsSize && !form.variation.trim();
  const valid = form.name.trim() && Number(form.price) > 0 && form.condition && form.deliveryOption && pricingFormValid(form) && !sizeMissing;

  return (
    <div className="bg-[#F5F2FC] rounded-xl p-3 mt-2 space-y-2.5">
      <Field label={`Photos (${form.images.length}/${MAX_PRODUCT_IMAGES})`}>
        <div className="flex items-center gap-2 flex-wrap">
          {form.images.map((url) => (
            <div key={url} className="relative w-16 h-16 rounded-lg overflow-hidden bg-white border border-[#ECE9F7]">
              <NextImage src={url} alt="" fill sizes="64px" className="object-cover" />
              <button
                type="button"
                onClick={() => removePhoto(url)}
                aria-label="Remove photo"
                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/60 flex items-center justify-center"
              >
                <X size={10} className="text-white" />
              </button>
            </div>
          ))}
          {form.images.length < MAX_PRODUCT_IMAGES && (
            <label className={`w-16 h-16 rounded-lg border border-dashed border-[#7C3AED]/40 bg-white flex items-center justify-center cursor-pointer shrink-0 ${uploading ? "opacity-50 pointer-events-none" : ""}`}>
              {uploading ? (
                <span className="text-[9px] text-[#7C3AED] font-semibold">Uploading…</span>
              ) : (
                <Plus size={18} className="text-[#7C3AED]" />
              )}
              <input type="file" accept="image/*" className="hidden" onChange={addPhoto} disabled={uploading} />
            </label>
          )}
        </div>
      </Field>
      <Field label="Product name">
        <input
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
        />
      </Field>
      <Field label="Category">
        <select
          value={form.category}
          onChange={(e) => setForm({ ...form, category: e.target.value })}
          className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
        >
          {Object.entries(GROUPS).map(([key, g]) => (
            <option key={key} value={key}>{g.label}</option>
          ))}
        </select>
      </Field>
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="block text-[11.5px] font-medium text-[#514B67]">Description</span>
          <button
            type="button"
            onClick={generateDescription}
            disabled={generatingDescription || !form.name.trim()}
            className={`flex items-center gap-1 text-[10.5px] font-semibold text-[#7C3AED] ${generatingDescription || !form.name.trim() ? "opacity-40" : ""}`}
          >
            <Sparkles size={11} /> {generatingDescription ? "Generating…" : "Generate with AI"}
          </button>
        </div>
        <textarea
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value.slice(0, MAX_PRODUCT_DESCRIPTION_LENGTH) })}
          maxLength={MAX_PRODUCT_DESCRIPTION_LENGTH}
          rows={4}
          placeholder="What is it, what condition, how to use/care for it — anything a buyer should know?"
          className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none resize-none"
        />
        {/* Turns amber near the limit and red at it, so sellers aren't surprised. */}
        <p
          className={`text-right text-[10.5px] mt-1 ${
            form.description.length >= MAX_PRODUCT_DESCRIPTION_LENGTH
              ? "text-[#E64980] font-semibold"
              : form.description.length >= MAX_PRODUCT_DESCRIPTION_LENGTH * 0.9
                ? "text-[#B7791F]"
                : "text-[#8A8372]"
          }`}
          aria-live="polite"
        >
          {form.description.length.toLocaleString()} / {MAX_PRODUCT_DESCRIPTION_LENGTH.toLocaleString()}
        </p>
      </div>
      <Field label="Price (₦)">
        <input
          type="number"
          min={1}
          value={form.price}
          onChange={(e) => setForm({ ...form, price: e.target.value })}
          className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Condition">
          <select
            value={form.condition}
            onChange={(e) => setForm({ ...form, condition: e.target.value })}
            className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
          >
            <option value="New">New</option>
            {/* FindIt only accepts new-condition listings going forward —
                "Used" is never offered for a new listing. It only appears
                here at all when editing a listing that was already Used
                before this policy, so a seller keeps full control over an
                item they've already honestly listed (switch it to New, or
                leave it as the accurate Used it always was) without being
                silently relabeled or locked out of editing anything else
                on it. */}
            {initial.condition === "Used" && <option value="Used">Used</option>}
          </select>
          {initial.condition !== "Used" && (
            <p className="text-[10px] text-[#8A8372] mt-1">FindIt is new-condition items only.</p>
          )}
        </Field>
        <Field label="Quantity available">
          <input
            type="number"
            min={0}
            value={form.qty}
            onChange={(e) => setForm({ ...form, qty: e.target.value })}
            className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
          />
        </Field>
      </div>
      <Field label="Location">
        <input
          value={form.location}
          onChange={(e) => setForm({ ...form, location: e.target.value })}
          placeholder="e.g. Yaba, Lagos"
          className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
        />
      </Field>
      <Field label="Delivery option">
        <select
          value={form.deliveryOption}
          onChange={(e) => setForm({ ...form, deliveryOption: e.target.value })}
          className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
        >
          {DELIVERY_OPTIONS.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      </Field>
      {/* What delivery costs the buyer: added to their total only when they
          choose delivery at checkout, and FindIt's fee is never taken from it. */}
      {form.deliveryOption !== "Pickup" && <DeliveryPricingField form={form} setForm={setForm} profiles={shippingProfiles} />}
      {/* The package, for weight-based rates (and carriers later). */}
      <p className="text-[11.5px] font-medium text-[#514B67] pt-1">Package (optional)</p>
      <div className="grid grid-cols-4 gap-2">
        <Field label="Weight (kg)">
          <input type="number" min={0} step="0.1" inputMode="decimal" value={form.weightKg} onChange={(e) => setForm({ ...form, weightKg: e.target.value })} className="w-full bg-white border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12.5px] outline-none" />
        </Field>
        <Field label="L (cm)">
          <input type="number" min={0} inputMode="numeric" value={form.lengthCm} onChange={(e) => setForm({ ...form, lengthCm: e.target.value })} className="w-full bg-white border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12.5px] outline-none" />
        </Field>
        <Field label="W (cm)">
          <input type="number" min={0} inputMode="numeric" value={form.widthCm} onChange={(e) => setForm({ ...form, widthCm: e.target.value })} className="w-full bg-white border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12.5px] outline-none" />
        </Field>
        <Field label="H (cm)">
          <input type="number" min={0} inputMode="numeric" value={form.heightCm} onChange={(e) => setForm({ ...form, heightCm: e.target.value })} className="w-full bg-white border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12.5px] outline-none" />
        </Field>
      </div>
      {needsSize && (
        <Field label="Size (required)">
          <input
            value={form.variation}
            onChange={(e) => setForm({ ...form, variation: e.target.value })}
            placeholder="e.g. M, 42, UK 8, 2–3 years, One size"
            aria-required="true"
            aria-invalid={sizeMissing}
            className={`w-full bg-white border rounded-lg px-3 py-2 text-[12.5px] outline-none ${sizeMissing ? "border-[#F59E0B]" : "border-[#ECE9F7]"}`}
          />
          <p className="text-[10.5px] text-[#8A8372] mt-1">Several sizes? List them all, e.g. S, M, L.</p>
        </Field>
      )}
      <p className="text-[10.5px] font-medium text-[#8A8372] uppercase tracking-wide pt-1">Optional</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Color">
          <input
            value={form.color}
            onChange={(e) => setForm({ ...form, color: e.target.value })}
            className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
          />
        </Field>
        {!needsSize && (
          <Field label="Size / variation">
            <input
              value={form.variation}
              onChange={(e) => setForm({ ...form, variation: e.target.value })}
              placeholder="only when relevant"
              className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
            />
          </Field>
        )}
      </div>
      {sizeMissing && <p className="text-[11px] font-medium text-[#B45309]">Add the size to save this listing.</p>}
      <div className="flex gap-2 pt-1">
        <button
          onClick={() => onSave(form)}
          disabled={saving || uploading || !valid}
          className={`flex-1 text-white text-[12px] font-semibold py-2 rounded-lg ${saving || uploading || !valid ? "opacity-50" : ""}`}
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button onClick={onCancel} disabled={saving} className="px-3 text-[12px] font-semibold text-[#6B6483] border border-[#ECE9F7] rounded-lg bg-white">
          Cancel
        </button>
      </div>
    </div>
  );
}

// A tiny, schematic mockup of each real storefront layout (app/store/
// [slug]/StoreBody.tsx) — not a screenshot, just abstract shapes tracing
// the one structural trait that actually distinguishes each template, so a
// seller choosing between them has something to look at instead of four
// identical-looking text buttons: classic's banner+3-square grid, compact's
// thin banner+stacked rows (the list layout, not a grid at all), gallery's
// bannerless header+one big "featured" tile, showcase's tall banner with
// the name sitting ON it (dark overlay) above its own featured tile. Pure
// CSS — no network request, never out of sync with a real photo.
function TemplateThumb({ id, accent }) {
  const grad = { background: `linear-gradient(135deg,${accent.from},${accent.to})` };
  const base = "relative w-full h-16 rounded-lg overflow-hidden bg-[#FAFAFF] mb-2";
  const tile = "rounded-[3px] bg-[#EDE9FB]";

  if (id === "compact") {
    return (
      <div className={base}>
        <div className="h-2.5 w-full" style={grad} />
        <div className="absolute left-2 top-1.5 w-3.5 h-3.5 rounded-full border-2 border-white" style={grad} />
        <div className="flex flex-col gap-1 px-2 pt-2.5">
          <div className={`${tile} h-2`} />
          <div className={`${tile} h-2`} />
          <div className={`${tile} h-2`} />
        </div>
      </div>
    );
  }
  if (id === "gallery") {
    return (
      <div className={base}>
        <div className="flex items-center gap-1 px-2 pt-1.5">
          <div className="w-3 h-3 rounded-full shrink-0" style={grad} />
          <div className="h-1.5 w-9 rounded-full bg-[#ECE9F7]" />
        </div>
        <div className="px-2 pt-1.5">
          <div className={`${tile} h-6 mb-1`} style={{ background: accent.tint }} />
          <div className="flex gap-1">
            <div className={`${tile} flex-1 h-3`} />
            <div className={`${tile} flex-1 h-3`} />
          </div>
        </div>
      </div>
    );
  }
  if (id === "showcase") {
    return (
      <div className={base}>
        <div className="relative h-9 w-full" style={grad}>
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
          <div className="absolute left-2 bottom-1 flex items-end gap-1">
            <div className="w-4 h-4 rounded-[4px] border-[1.5px] border-white/90" style={grad} />
            <div className="h-1.5 w-7 rounded-full bg-white/90 mb-0.5" />
          </div>
        </div>
        <div className="px-2 pt-1.5">
          <div className={`${tile} h-4 mb-1`} style={{ background: accent.tint }} />
          <div className="flex gap-1">
            <div className={`${tile} flex-1 h-2.5`} />
            <div className={`${tile} flex-1 h-2.5`} />
          </div>
        </div>
      </div>
    );
  }
  // classic — the default/fallback, same as StoreBody.tsx's own switch.
  return (
    <div className={base}>
      <div className="h-5 w-full" style={grad} />
      <div className="absolute left-2 top-2.5 w-4 h-4 rounded-full border-2 border-white" style={grad} />
      <div className="flex gap-1 px-2 pt-2.5">
        <div className={`${tile} flex-1 h-5`} />
        <div className={`${tile} flex-1 h-5`} />
        <div className={`${tile} flex-1 h-5`} />
      </div>
    </div>
  );
}

// Real backing for the plan's "customization" benefit — a Free/Basic seller
// sees exactly why this is locked and what unlocks it; a Business/Pro
// seller can actually set the images that show on their public storefront
// (see SellerProfile.jsx). The server enforces the same gate independently
// (assertCanCustomizeStore) — this UI gate is a convenience, not the
// security boundary.
function BrandingCard({ plan, branding, storeTemplates = [], storeAccents = [], onUpdateBranding, saving, onUploadImage, go }) {
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [selectingTemplate, setSelectingTemplate] = useState(null); // template id being applied, or null
  const [selectingAccent, setSelectingAccent] = useState(null); // accent id being applied, or null
  // Each save's onUpdateBranding call fills in the OTHER fields from
  // `branding` as it stood at the moment this specific save started — it's
  // a closure over a prop value, never re-read after the await. If two
  // saves are allowed to run at once (a logo upload immediately followed
  // by picking a template, or either upload overlapping the other), the
  // second one's stale `branding` still shows the first's field as unset,
  // and its onUpdateBranding call overwrites what the first save just
  // successfully saved — no error, just something silently reverting.
  // Disabling every control while ANY of them is busy (not just each
  // one's own flag) serializes them, so by the time the next save can
  // start, `branding` has already re-rendered with the previous result.
  const busy = uploadingLogo || uploadingBanner || selectingTemplate !== null || selectingAccent !== null;
  const locked = !plan || plan.customizationLevel === "none";
  const currentTemplate = branding?.storeTemplate ?? "classic";
  const currentAccent = branding?.storeAccent ?? "violet";
  // The seller's own live color, so a template thumbnail previews in the
  // color their real storefront actually uses — not a generic swatch.
  const previewAccent = storeAccents.find((a) => a.id === currentAccent) ?? { from: "#A855F7", to: "#7C3AED", tint: "#F1ECFD" };

  const upload = async (file, kind) => {
    const setUploading = kind === "logo" ? setUploadingLogo : setUploadingBanner;
    setUploading(true);
    try {
      const url = await onUploadImage(file);
      await onUpdateBranding(
        kind === "logo" ? url : branding?.logoUrl ?? null,
        kind === "banner" ? url : branding?.bannerUrl ?? null
      );
    } catch {
      // MainApp already surfaced a toast
    } finally {
      setUploading(false);
    }
  };

  const selectTemplate = async (templateId) => {
    if (templateId === currentTemplate || busy) return;
    setSelectingTemplate(templateId);
    try {
      await onUpdateBranding(branding?.logoUrl ?? null, branding?.bannerUrl ?? null, templateId);
    } catch {
      // MainApp already surfaced a toast
    } finally {
      setSelectingTemplate(null);
    }
  };

  const selectAccent = async (accentId) => {
    if (accentId === currentAccent || busy) return;
    setSelectingAccent(accentId);
    try {
      await onUpdateBranding(branding?.logoUrl ?? null, branding?.bannerUrl ?? null, undefined, accentId);
    } catch {
      // MainApp already surfaced a toast
    } finally {
      setSelectingAccent(null);
    }
  };

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-7 shadow-sm shadow-[#4C1D95]/5">
      <div className="flex items-center gap-2 mb-3">
        <Palette size={14} className="text-[#7C3AED]" />
        <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide">Store branding</p>
      </div>
      {locked ? (
        <div className="flex items-start gap-3 bg-[#F5F2FC] rounded-xl p-3">
          <Lock size={15} className="text-[#7C3AED] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-[12px] text-[#514B67] mb-2">
              Add a store logo/banner and pick a storefront layout and color on Basic Store and above — they show on
              your public storefront.
            </p>
            <button onClick={() => go?.("storePlans")} className="text-[11.5px] font-semibold text-[#7C3AED]">
              See upgrade options
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 mb-5">
            {[
              { key: "logo", label: "Logo", url: branding?.logoUrl, uploading: uploadingLogo, className: "w-16 h-16 rounded-full" },
              { key: "banner", label: "Banner", url: branding?.bannerUrl, uploading: uploadingBanner, className: "w-full h-16 rounded-lg" },
            ].map(({ key, label, url, uploading, className }) => (
              <div key={key}>
                <p className="text-[10.5px] font-medium text-[#8A8372] uppercase tracking-wide mb-1.5">{label}</p>
                <div className={`relative bg-[#F5F2FC] overflow-hidden flex items-center justify-center mb-2 ${className}`}>
                  {url ? <NextImage src={url} alt="" fill sizes="120px" className="object-cover" /> : <ImageIcon size={16} className="text-[#B7AFD6]" />}
                </div>
                <label className={`inline-block text-[11px] font-semibold text-[#7C3AED] px-2.5 py-1.5 rounded-lg border border-[#7C3AED]/30 cursor-pointer ${saving || busy ? "opacity-50 pointer-events-none" : ""}`}>
                  {uploading ? "Uploading…" : url ? "Change" : "Upload"}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={saving || busy}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) upload(file, key);
                    }}
                  />
                </label>
              </div>
            ))}
          </div>

          {storeTemplates.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 mb-2">
                <LayoutTemplate size={12} className="text-[#8A8372]" />
                <p className="text-[10.5px] font-medium text-[#8A8372] uppercase tracking-wide">Storefront layout</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {storeTemplates.map((t) => {
                  const selected = t.id === currentTemplate;
                  // A locked template always navigates to the upgrade
                  // screen, regardless of `busy` — only an unlocked
                  // selection needs serializing against other saves.
                  const disabledForBusy = busy && !t.locked;
                  return (
                    <button
                      key={t.id}
                      onClick={() => (t.locked ? go?.("storePlans") : selectTemplate(t.id))}
                      disabled={disabledForBusy}
                      className={`text-left rounded-xl border p-2.5 transition ${
                        selected ? "border-[#7C3AED] bg-[#F5F2FC]" : "border-[#ECE9F7] bg-white"
                      } ${t.locked ? "opacity-70" : ""} ${disabledForBusy ? "opacity-50 pointer-events-none" : ""}`}
                    >
                      <TemplateThumb id={t.id} accent={previewAccent} />
                      <div className="flex items-center justify-between gap-1 mb-0.5">
                        <p className="text-[12px] font-semibold text-[#1E1B4B]">{t.name}</p>
                        {t.locked ? (
                          <Lock size={11} className="text-[#8A8372] shrink-0" />
                        ) : selected ? (
                          <CheckCircle2 size={13} className="text-[#7C3AED] shrink-0" />
                        ) : null}
                      </div>
                      <p className="text-[10.5px] text-[#8A8372] leading-snug">{t.description}</p>
                      {selectingTemplate === t.id && <p className="text-[10px] text-[#7C3AED] mt-1">Applying…</p>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {storeAccents.length > 0 && (
            <div className="mt-5">
              <div className="flex items-center gap-1.5 mb-2">
                <Palette size={12} className="text-[#8A8372]" />
                <p className="text-[10.5px] font-medium text-[#8A8372] uppercase tracking-wide">Storefront color</p>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {storeAccents.map((a) => {
                  const selected = a.id === currentAccent;
                  // Same reasoning as the template picker: a locked swatch
                  // always navigates to the upgrade screen regardless of
                  // `busy`, only an unlocked pick needs serializing.
                  const disabledForBusy = busy && !a.locked;
                  return (
                    <button
                      key={a.id}
                      onClick={() => (a.locked ? go?.("storePlans") : selectAccent(a.id))}
                      disabled={disabledForBusy}
                      title={a.locked ? `${a.name} — needs a Store plan with customization` : a.name}
                      className={`relative w-9 h-9 rounded-full shrink-0 ${disabledForBusy ? "opacity-50 pointer-events-none" : ""}`}
                      style={{
                        background: `linear-gradient(135deg,${a.from},${a.to})`,
                        boxShadow: selected ? `0 0 0 2px white, 0 0 0 4px ${a.to}` : undefined,
                      }}
                    >
                      {a.locked && (
                        <span className="absolute inset-0 rounded-full bg-black/35 flex items-center justify-center">
                          <Lock size={11} className="text-white" />
                        </span>
                      )}
                      {!a.locked && selected && (
                        <span className="absolute inset-0 rounded-full flex items-center justify-center">
                          <CheckCircle2 size={14} className="text-white drop-shadow" />
                        </span>
                      )}
                      {selectingAccent === a.id && (
                        <span className="absolute inset-0 rounded-full bg-black/25 flex items-center justify-center">
                          <span className="text-[8px] font-semibold text-white">…</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const REVENUE_MS = 7 * 24 * 60 * 60 * 1000;

// Downloads a CSV of this seller's own paid orders — client-side only, no
// route needed since `orders` is already loaded in the browser. One row
// per real sale (date, item, amount), newest first.
function downloadOrdersCsv(paidOrders) {
  const rows = [["Date", "Item", "Amount (NGN)"]];
  for (const o of [...paidOrders].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))) {
    rows.push([new Date(o.createdAt).toISOString().slice(0, 10), o.item.replace(/"/g, '""'), String(o.price)]);
  }
  const csv = rows.map((r) => r.map((cell) => `"${cell}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `findit-sales-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// Business analytics — FindIt Pro's own value, not a Store plan's (see
// lib/subscriptions.ts#applyProPurchaseDiscount's comment for the matching
// "what belongs to Pro vs. a Store tier" split). Gated on isFindItPro, not
// plan.analyticsLevel — a Free Seller + FindIt Pro combo gets the full
// picture below even at a 10-product cap; Pro Store without FindIt Pro
// gets none of it. Every number here is computed from this seller's own
// real order data, nothing fabricated.
function StoreAnalytics({ isFindItPro, orders, go }) {
  const data = useMemo(() => {
    // Only orders that actually collected money and kept it count as
    // revenue — an "Awaiting payment" order was never charged, and one an
    // admin resolved as refunded gave the money back to the buyer, so
    // neither is real revenue for this seller even though both still sit
    // in `orders`.
    const paidOrders = orders.filter((o) => o.paymentStatus === "paid" && o.escrowStatus !== "refunded");
    const now = Date.now();
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    const lastMonthStart = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).getTime();
    const thisMonth = paidOrders.filter((o) => new Date(o.createdAt).getTime() >= monthStart);
    const lastMonth = paidOrders.filter((o) => {
      const t = new Date(o.createdAt).getTime();
      return t >= lastMonthStart && t < monthStart;
    });
    const monthRevenue = thisMonth.reduce((sum, o) => sum + o.price, 0);
    const lastMonthRevenue = lastMonth.reduce((sum, o) => sum + o.price, 0);
    // null (not 0%) when there's no prior month to compare against — a
    // first month of sales isn't a "+∞%" or "0%" change from nothing.
    const revenueChangePct = lastMonthRevenue > 0 ? Math.round(((monthRevenue - lastMonthRevenue) / lastMonthRevenue) * 100) : null;

    const revenueByProduct = new Map();
    for (const o of paidOrders) revenueByProduct.set(o.item, (revenueByProduct.get(o.item) || 0) + o.price);
    const ranked = [...revenueByProduct.entries()].sort((a, b) => b[1] - a[1]);
    const topProducts = ranked.slice(0, 3);
    // Only a real "needs attention" list when there's enough of a catalogue
    // for "bottom" to mean something other than restating the top list.
    const bottomProducts = ranked.length > 3 ? ranked.slice(-3).reverse() : [];

    // Repeat vs. new buyers — grouped by buyer id across this seller's own
    // paid orders, not a platform-wide stat.
    const ordersByBuyer = new Map();
    for (const o of paidOrders) ordersByBuyer.set(o.userId, (ordersByBuyer.get(o.userId) || 0) + 1);
    const repeatCustomers = [...ordersByBuyer.values()].filter((c) => c > 1).length;
    const newCustomers = ordersByBuyer.size - repeatCustomers;

    const weeks = [0, 1, 2, 3].map((i) => {
      const end = now - i * REVENUE_MS;
      const start = end - REVENUE_MS;
      const revenue = paidOrders
        .filter((o) => {
          const t = new Date(o.createdAt).getTime();
          return t >= start && t < end;
        })
        .reduce((sum, o) => sum + o.price, 0);
      return revenue;
    }).reverse();

    return {
      monthOrders: thisMonth.length,
      monthRevenue,
      revenueChangePct,
      avgOrderValue: paidOrders.length ? Math.round(paidOrders.reduce((sum, o) => sum + o.price, 0) / paidOrders.length) : 0,
      topProducts,
      bottomProducts,
      repeatCustomers,
      newCustomers,
      weeks,
      paidOrders,
    };
  }, [orders]);

  if (!isFindItPro) {
    return (
      <div className="bg-[#F5F2FC] rounded-[20px] p-4 mb-7 flex items-start gap-3">
        <Lock size={15} className="text-[#7C3AED] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-[12px] font-semibold text-[#1E1B4B] mb-1">Business analytics</p>
          <p className="text-[11.5px] text-[#6B6483] mb-2">
            Real revenue trends, top/bottom products, and customer insights — unlock with FindIt Pro, on any Store plan.
          </p>
          <button onClick={() => go?.("findItPro")} className="text-[11.5px] font-semibold text-[#7C3AED]">
            See FindIt Pro
          </button>
        </div>
      </div>
    );
  }

  const maxWeek = Math.max(1, ...data.weeks);

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-7 shadow-sm shadow-[#4C1D95]/5">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <BarChart3 size={14} className="text-[#7C3AED]" />
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide">Business analytics</p>
        </div>
        <button
          onClick={() => downloadOrdersCsv(data.paidOrders)}
          disabled={data.paidOrders.length === 0}
          className="text-[10.5px] font-semibold text-[#7C3AED] disabled:opacity-40"
        >
          Export CSV
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 mb-3">
        <div className="bg-[#F5F2FC] rounded-xl p-3">
          <p className="text-[14px] font-bold text-[#1E1B4B]">{naira(data.monthRevenue)}</p>
          <p className="text-[9.5px] text-[#8A8372] uppercase tracking-wide">
            This month{data.revenueChangePct != null && (
              <span className={data.revenueChangePct >= 0 ? "text-[#10B981]" : "text-[#E64980]"}>
                {" "}{data.revenueChangePct >= 0 ? "+" : ""}{data.revenueChangePct}%
              </span>
            )}
          </p>
        </div>
        <div className="bg-[#F5F2FC] rounded-xl p-3">
          <p className="text-[14px] font-bold text-[#1E1B4B]">{data.monthOrders}</p>
          <p className="text-[9.5px] text-[#8A8372] uppercase tracking-wide">Orders this month</p>
        </div>
      </div>

      {data.topProducts.length > 0 && (
        <div className="bg-[#F5F2FC] rounded-xl p-3 mb-3">
          <p className="text-[9.5px] text-[#8A8372] uppercase tracking-wide mb-1.5">Top products by revenue</p>
          <div className="space-y-1">
            {data.topProducts.map(([name, revenue]) => (
              <div key={name} className="flex items-center justify-between gap-2">
                <p className="text-[12px] font-semibold text-[#1E1B4B] truncate">{name}</p>
                <p className="text-[12px] font-bold text-[#1E1B4B] shrink-0">{naira(revenue)}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {data.bottomProducts.length > 0 && (
        <div className="bg-[#FDF6EC] rounded-xl p-3 mb-3">
          <p className="text-[9.5px] text-[#B45309] uppercase tracking-wide mb-1.5">Needs attention — lowest revenue</p>
          <div className="space-y-1">
            {data.bottomProducts.map(([name, revenue]) => (
              <div key={name} className="flex items-center justify-between gap-2">
                <p className="text-[12px] font-semibold text-[#1E1B4B] truncate">{name}</p>
                <p className="text-[12px] font-bold text-[#1E1B4B] shrink-0">{naira(revenue)}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {(data.repeatCustomers > 0 || data.newCustomers > 0) && (
        <div className="grid grid-cols-2 gap-2 mb-3">
          <div className="bg-[#F5F2FC] rounded-xl p-3">
            <p className="text-[14px] font-bold text-[#1E1B4B]">{data.newCustomers}</p>
            <p className="text-[9.5px] text-[#8A8372] uppercase tracking-wide">New customers</p>
          </div>
          <div className="bg-[#F5F2FC] rounded-xl p-3">
            <p className="text-[14px] font-bold text-[#1E1B4B]">{data.repeatCustomers}</p>
            <p className="text-[9.5px] text-[#8A8372] uppercase tracking-wide">Repeat customers</p>
          </div>
        </div>
      )}

      <div>
        <div className="flex items-center gap-1.5 mb-2">
          <TrendingUp size={11} className="text-[#7C3AED]" />
          <p className="text-[9.5px] text-[#8A8372] uppercase tracking-wide">Revenue, last 4 weeks</p>
        </div>
        <div className="flex items-end gap-2 h-16">
          {data.weeks.map((rev, i) => (
            <div key={i} className="flex-1 flex flex-col items-center gap-1">
              <div
                className="w-full rounded-t-md"
                style={{ height: `${Math.max(4, (rev / maxWeek) * 56)}px`, background: "linear-gradient(180deg,#A855F7,#7C3AED)" }}
                title={naira(rev)}
              />
              <p className="text-[8.5px] text-[#8A8372]">W{i + 1}</p>
            </div>
          ))}
        </div>
      </div>

      <p className="text-[9.5px] text-[#8A8372] mt-2">Average order value: {naira(data.avgOrderValue)}</p>
    </div>
  );
}

const CAMPAIGN_HEADLINE_MAX = 60;
const CAMPAIGN_BODY_MAX = 140;
const CAMPAIGN_CTA_MAX = 24;

// One campaign's real performance — impressions and clicks are counted
// server-side (lib/adCampaigns.ts#pickAdCampaignForImpression /
// #recordAdCampaignClick), never estimated. This is what makes "entered
// the rotation" a legitimate product instead of a vague promise: a seller
// can see exactly how many times their slide was actually shown.
function CampaignStatRow({ campaign: c, live }) {
  const ctr = c.impressions > 0 ? ((c.clicks / c.impressions) * 100).toFixed(1) : "0.0";
  return (
    <div className="bg-[#F5F2FC] rounded-xl p-3">
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <p className="text-[12px] font-semibold text-[#1E1B4B] truncate">{c.headline}</p>
        <span
          className={`text-[9.5px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
            live ? "text-[#10B981] bg-[#10B981]/12" : "text-[#8A8372] bg-[#8A8372]/12"
          }`}
        >
          {live ? "Live" : "Ended"}
        </span>
      </div>
      <p className="text-[9.5px] text-[#8A8372] mb-2">
        {live ? "Until" : "Ended"} {new Date(c.endsAt).toLocaleDateString("en-NG", { day: "numeric", month: "short" })}
      </p>
      <div className="flex gap-4">
        <div>
          <p className="text-[13px] font-bold text-[#1E1B4B]">{c.impressions.toLocaleString("en-NG")}</p>
          <p className="text-[8.5px] text-[#8A8372] uppercase tracking-wide">Impressions</p>
        </div>
        <div>
          <p className="text-[13px] font-bold text-[#1E1B4B]">{c.clicks.toLocaleString("en-NG")}</p>
          <p className="text-[8.5px] text-[#8A8372] uppercase tracking-wide">Clicks</p>
        </div>
        <div>
          <p className="text-[13px] font-bold text-[#1E1B4B]">{ctr}%</p>
          <p className="text-[8.5px] text-[#8A8372] uppercase tracking-wide">CTR</p>
        </div>
      </div>
    </div>
  );
}

// Paid Sponsored slides in Home's promo carousel (see lib/adCampaigns.ts).
// Self-contained the same way StoreAnalytics above is: this card owns its
// own form/submit state rather than threading a dozen fields through the
// parent, which only ever needs the one onCreateAdCampaign callback plus
// the plan catalogue, this seller's own listings, and campaign history.
function AdvertiseCard({ plans, myCampaigns, listings, creating, onCreate, showToast, isFindItPro = false }) {
  // A campaign always promotes one of the seller's own listings — see
  // app/api/sellers/me/ad-campaigns, which now rejects anything else. Its
  // image IS that listing's own photo (no separate upload step), so only
  // listings that actually have one are eligible to pick from. Memoized —
  // this is a useEffect dependency below, and a plain .filter() would
  // recompute a new array identity (and re-run that effect) on every
  // keystroke in the form inputs further down, not just when `listings`
  // itself actually changes.
  const eligibleListings = useMemo(() => listings.filter((p) => p.imageUrl), [listings]);

  const [open, setOpen] = useState(false);
  const [planId, setPlanId] = useState(plans[0]?.id ?? null);
  const [headline, setHeadline] = useState("");
  const [body, setBody] = useState("");
  const [ctaLabel, setCtaLabel] = useState("Shop now");
  const [targetProductId, setTargetProductId] = useState(eligibleListings[0]?.id ?? "");

  // MainApp loads plans/products asynchronously (api.getAdCampaignPlans,
  // api.getProducts), so this card can mount before either has arrived —
  // the useState initializers above would then see empty arrays and lock
  // in planId=null/targetProductId="" for good, since this card doesn't
  // remount when its props later update with the real data. Resyncs
  // whenever the current selection isn't (or is no longer) one of the
  // real options — covers both that first-load case and a selected plan
  // dropping out from under the seller (an admin deactivating it while
  // this form is open). A user's own pick via the buttons below always
  // wins over this, since picking one makes it valid again.
  useEffect(() => {
    if (plans.length > 0 && !plans.some((p) => p.id === planId)) setPlanId(plans[0].id);
  }, [plans, planId]);
  useEffect(() => {
    if (eligibleListings.length > 0 && !eligibleListings.some((p) => p.id === targetProductId)) {
      setTargetProductId(eligibleListings[0].id);
    }
  }, [eligibleListings, targetProductId]);

  const now = Date.now();
  const live = myCampaigns.filter((c) => new Date(c.endsAt).getTime() > now);
  const past = myCampaigns.filter((c) => new Date(c.endsAt).getTime() <= now);
  const selectedListing = eligibleListings.find((p) => p.id === targetProductId) ?? null;

  const resetForm = () => {
    setHeadline("");
    setBody("");
    setCtaLabel("Shop now");
    setTargetProductId(eligibleListings[0]?.id ?? "");
  };

  const canSubmit =
    planId && targetProductId &&
    headline.trim() && headline.trim().length <= CAMPAIGN_HEADLINE_MAX &&
    body.trim() && body.trim().length <= CAMPAIGN_BODY_MAX &&
    ctaLabel.trim() && ctaLabel.trim().length <= CAMPAIGN_CTA_MAX &&
    !creating;

  const submit = async () => {
    if (!canSubmit) return;
    await onCreate({
      planId,
      headline: headline.trim(),
      body: body.trim(),
      ctaLabel: ctaLabel.trim(),
      targetProductId,
    });
    resetForm();
    setOpen(false);
  };

  if (plans.length === 0 && myCampaigns.length === 0) return null;

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-7 shadow-sm shadow-[#4C1D95]/5">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Megaphone size={14} className="text-[#7C3AED]" />
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide">Advertise on FindIt</p>
        </div>
        {!open && plans.length > 0 && eligibleListings.length > 0 && (
          <button onClick={() => setOpen(true)} className="text-[11.5px] font-semibold text-[#7C3AED]">
            New campaign
          </button>
        )}
      </div>

      {live.length === 0 && past.length === 0 && !open && eligibleListings.length > 0 && (
        <p className="text-[11.5px] text-[#6B6483]">
          Pay to enter FindIt&apos;s homepage promotional rotation — your campaign promotes one of your own
          listings, using its own photo, with real impressions and clicks tracked below.
        </p>
      )}
      {myCampaigns.length === 0 && eligibleListings.length === 0 && !open && (
        <p className="text-[11.5px] text-[#6B6483]">
          Add a photo to one of your listings first — a campaign always promotes a real listing, using its
          own photo.
        </p>
      )}

      {live.length > 0 && (
        <div className="space-y-2 mb-2">
          {live.map((c) => (
            <CampaignStatRow key={c.id} campaign={c} live />
          ))}
        </div>
      )}
      {past.length > 0 && !open && (
        <div className="space-y-2">
          {past.map((c) => (
            <CampaignStatRow key={c.id} campaign={c} live={false} />
          ))}
        </div>
      )}

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: DURATION.fast }}
            className="overflow-hidden"
          >
            <div className="pt-3 space-y-3">
              {plans.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {plans.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setPlanId(p.id)}
                      className={`text-[11px] font-semibold px-3 py-1.5 rounded-full border ${
                        planId === p.id ? "bg-[#7C3AED] text-white border-[#7C3AED]" : "text-[#514B67] border-[#ECE9F7]"
                      }`}
                    >
                      {isFindItPro ? (
                        <>{p.durationDays}d — <span className="line-through opacity-60">{naira(p.price)}</span> {naira(proDisplayPrice(p.price))}</>
                      ) : (
                        `${p.durationDays}d — ${naira(p.price)}`
                      )}
                    </button>
                  ))}
                </div>
              )}

              <Field label="Promote which listing?">
                <select
                  value={targetProductId}
                  onChange={(e) => setTargetProductId(e.target.value)}
                  className="w-full text-[13px] text-[#1E1B4B] outline-none bg-transparent"
                >
                  {eligibleListings.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </Field>
              {selectedListing && (
                <div className="relative w-full h-28 rounded-xl overflow-hidden">
                  <NextImage src={selectedListing.imageUrl} alt="" fill sizes="400px" className="object-cover" />
                  <span className="absolute bottom-1.5 right-1.5 text-[9px] font-semibold text-white bg-black/50 px-2 py-0.5 rounded-full">
                    Campaign image — from this listing
                  </span>
                </div>
              )}

              <Field label={`Headline (${headline.length}/${CAMPAIGN_HEADLINE_MAX})`}>
                <input
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value.slice(0, CAMPAIGN_HEADLINE_MAX))}
                  placeholder="Premium Tech at the Best Prices"
                  className="w-full text-[13px] text-[#1E1B4B] outline-none"
                />
              </Field>
              <Field label={`Supporting text (${body.length}/${CAMPAIGN_BODY_MAX})`}>
                <textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value.slice(0, CAMPAIGN_BODY_MAX))}
                  placeholder="Latest iPhones, Samsung & more. Fast delivery. Trusted sellers."
                  rows={2}
                  className="w-full text-[13px] text-[#1E1B4B] outline-none resize-none"
                />
              </Field>
              <Field label={`Button label (${ctaLabel.length}/${CAMPAIGN_CTA_MAX})`}>
                <input
                  value={ctaLabel}
                  onChange={(e) => setCtaLabel(e.target.value.slice(0, CAMPAIGN_CTA_MAX))}
                  className="w-full text-[13px] text-[#1E1B4B] outline-none"
                />
              </Field>
              <div className="flex gap-2">
                <button
                  onClick={() => { setOpen(false); resetForm(); }}
                  className="flex-1 text-[12px] font-semibold text-[#6B6483] border border-[#ECE9F7] rounded-xl py-2.5"
                >
                  Cancel
                </button>
                <button
                  onClick={submit}
                  disabled={!canSubmit}
                  className={`flex-1 text-white text-[12.5px] font-semibold py-2.5 rounded-xl ${!canSubmit ? "opacity-50" : ""}`}
                  style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
                >
                  {creating ? "Working…" : "Pay & publish"}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// A single review, with a reply box the seller can open once. Self-contained
// so ReviewsCard below stays a plain list — the reply mutation and its
// pending/error state live here, per-row, rather than one shared "which row
// am I editing" id threaded through the parent.
function ReviewRow({ review, onReply }) {
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const send = async () => {
    setSending(true);
    try {
      await onReply(review.id, text);
      setReplying(false);
      setText("");
    } catch {
      // ReviewsCard's reply() already surfaced a toast; keep the box open
      // (and the typed text) so they can retry without losing what they wrote.
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-[16px] p-3.5">
      <div className="flex items-center justify-between mb-1.5">
        <span className="flex items-center gap-0.5">
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} size={12} className={n <= review.rating ? "fill-[#F59E0B] text-[#F59E0B]" : "text-[#E4DFF5]"} />
          ))}
        </span>
        <span className="text-[10.5px] text-[#8A8372]">
          {new Date(review.createdAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}
        </span>
      </div>
      {review.comment && <p className="text-[12.5px] text-[#514B67] leading-relaxed mb-2">{review.comment}</p>}

      {review.sellerReply ? (
        <div className="pl-3 border-l-2 border-[#ECE9F7]">
          <p className="text-[10.5px] font-semibold text-[#7C3AED] mb-0.5">Your reply</p>
          <p className="text-[12px] text-[#514B67] leading-relaxed">{review.sellerReply}</p>
        </div>
      ) : replying ? (
        <div>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            placeholder="Thank them or address what they said…"
            className="w-full border border-[#ECE9F7] rounded-xl px-3 py-2 text-[12px] outline-none resize-none mb-2"
          />
          <div className="flex gap-2">
            <button
              onClick={send}
              disabled={sending || text.trim().length < 2}
              className={`text-[11.5px] font-semibold text-white px-3.5 py-1.5 rounded-lg ${sending || text.trim().length < 2 ? "opacity-40" : ""}`}
              style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
            >
              {sending ? "Sending…" : "Send reply"}
            </button>
            <button onClick={() => setReplying(false)} disabled={sending} className="text-[11.5px] font-semibold text-[#6B6483] px-3.5 py-1.5">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button onClick={() => setReplying(true)} className="text-[11.5px] font-semibold text-[#7C3AED]">
          Reply
        </button>
      )}
    </div>
  );
}

// Reviews previously lived only as two columns on the buyer's own order row
// (my_rating/review_comment) — a seller had no list of what people actually
// wrote and no way to answer any of it. This reads and replies to the real
// lib/reviews.ts table (GET/PATCH /api/sellers/me/reviews). Self-fetching,
// same pattern as SellerDirectory.jsx, since nothing else on this screen
// needs a seller's reviews.
function ReviewsCard({ showToast }) {
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api
      .getMyReviews()
      .then((data) => {
        if (!cancelled) setReviews(data ?? []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const reply = async (reviewId, text) => {
    try {
      const updated = await api.replyToReview(reviewId, text);
      setReviews((rs) => rs.map((r) => (r.id === reviewId ? updated : r)));
    } catch (err) {
      showToast?.(err.message || "Couldn't send your reply — try again.", "error");
      throw err;
    }
  };

  if (loading || reviews.length === 0) return null;

  return (
    <div className="mb-7">
      <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
        <Star size={13} className="text-[#7C3AED]" /> Reviews
      </p>
      <div className="space-y-3">
        {reviews.map((r) => (
          <ReviewRow key={r.id} review={r} onReply={reply} />
        ))}
      </div>
    </div>
  );
}

// Real backing for getting paid — without this on file, a delivered order's
// payout is recorded 'manual_required' rather than an actual bank transfer
// (see lib/payments.ts#initiateSellerPayout). Account name is always
// resolved from Paystack's own lookup, never typed by the seller, so a
// payout can't silently go to the wrong account.
function PayoutAccountCard({ payoutAccount, banks, onSave, saving }) {
  const [editing, setEditing] = useState(false);
  const [accountNumber, setAccountNumber] = useState("");
  const [bankCode, setBankCode] = useState("");
  const [password, setPassword] = useState("");

  const save = async (e) => {
    e.preventDefault();
    try {
      await onSave(accountNumber, bankCode, password);
      setEditing(false);
      setAccountNumber("");
      setBankCode("");
      setPassword("");
    } catch {
      // MainApp already surfaced a toast
    }
  };

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-7">
      <div className="flex items-center gap-2 mb-1">
        <Landmark size={15} className="text-[#7C3AED]" />
        <p className="text-[13px] font-semibold text-[#1E1B4B]">Payout account</p>
      </div>

      {!editing && payoutAccount?.hasAccount && (
        <div className="flex items-center justify-between">
          <p className="text-[12px] text-[#514B67]">{payoutAccount.bankAccountName} · {payoutAccount.maskedAccountNumber}</p>
          <button onClick={() => setEditing(true)} className="text-[11.5px] font-semibold text-[#7C3AED]">Change</button>
        </div>
      )}

      {!editing && !payoutAccount?.hasAccount && (
        <div>
          <p className="text-[12px] text-[#6B6483] mb-2.5">
            Add your bank account so FindIt can pay you once a buyer confirms delivery. Without this, a delivered order's payment is held for an admin to settle manually.
          </p>
          <button
            onClick={() => setEditing(true)}
            className="text-[12.5px] font-semibold text-white px-3.5 py-2 rounded-xl"
            style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
          >
            Add payout account
          </button>
        </div>
      )}

      {editing && (
        <form onSubmit={save} className="space-y-2.5 mt-2">
          {banks.length === 0 ? (
            <p className="text-[11.5px] text-[#D97706] bg-[#FDF6EC] border border-[#F5D9A8] rounded-lg px-2.5 py-2">
              Payouts aren't set up in this environment yet (no Paystack keys) — an admin can pay you manually until then.
            </p>
          ) : (
            <>
              <select
                value={bankCode}
                onChange={(e) => setBankCode(e.target.value)}
                required
                className="w-full border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12.5px] outline-none"
              >
                <option value="">Select your bank</option>
                {banks.map((b) => (
                  <option key={b.code} value={b.code}>{b.name}</option>
                ))}
              </select>
              <input
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, "").slice(0, 10))}
                placeholder="10-digit account number"
                required
                className="w-full border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12.5px] outline-none"
              />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your FindIt password"
                autoComplete="current-password"
                required
                aria-label="Your FindIt password, to confirm this change"
                className="w-full border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12.5px] outline-none"
              />
              <p className="text-[10.5px] text-[#8A8372]">For your safety we ask for your password and send you an alert whenever your payout account changes.</p>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={saving || accountNumber.length !== 10 || !bankCode || !password}
                  className="flex-1 text-white text-[12.5px] font-semibold py-2 rounded-xl disabled:opacity-40"
                  style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
                >
                  {saving ? "Verifying…" : "Verify & save"}
                </button>
                <button type="button" onClick={() => setEditing(false)} className="px-3 text-[12.5px] font-semibold text-[#6B6483] border border-[#ECE9F7] rounded-xl">
                  Cancel
                </button>
              </div>
            </>
          )}
        </form>
      )}
    </div>
  );
}

// The five sections a seller actually comes here for, previously all
// stacked in one long scroll with no way to jump between them — "Store
// branding" sat between the revenue chart and "My listings," "Orders to
// fulfill" came after the payout card, and everything for one seller with
// a modest catalog was several screens of scrolling before reaching
// requests. Grouped by what a seller is actually trying to do: check in
// (Overview), manage the catalog (Listings), fulfill what's sold
// (Orders), respond to buyers (Requests), and the one-time/occasional
// setup (Store — branding, payout account, reviews).

export default function SellerDashboard({
  requests, onSendOffer, user, mySellerId, orders, onAdvanceOrderStatus, onSellerCancelOrder,
  products, onCreateProduct, onUpdateProduct, onDeleteProduct, onUploadImage,
  onMessageBuyer,
  myLocation,
  showToast,
  storePlan, go,
  storeBranding, onUpdateBranding, savingBranding,
  verification,
  payoutAccount, banks = [], onSavePayoutAccount, savingPayoutAccount,
  boostPlans = [], onBoostProduct,
  // Display-only — the real discount is always recomputed server-side at
  // checkout (lib/subscriptions.ts#applyProPurchaseDiscount); this just
  // keeps the picker from showing a price the seller won't actually pay.
  isFindItPro = false,
  adCampaignPlans = [], myAdCampaigns = [], creatingAdCampaign, onCreateAdCampaign,
  myStore, onClaimStore, claimingStore,
  transactionRecords = [],
}) {
  const [offeringId, setOfferingId] = useState(null);
  const [sendingOffer, setSendingOffer] = useState(false);
  const [advancingId, setAdvancingId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [savingListing, setSavingListing] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [messagingId, setMessagingId] = useState(null);
  // "Can't fulfil this order": which order is asking, why, and whether it's sending.
  const [cancellingOrder, setCancellingOrder] = useState(null);
  const [cancelReason, setCancelReason] = useState("out_of_stock");
  const [cancelSending, setCancelSending] = useState(false);
  const cancelPaidOrder = async (orderId) => {
    setCancelSending(true);
    try {
      await onSellerCancelOrder?.(orderId, cancelReason);
      setCancellingOrder(null);
    } catch {
      // MainApp showed the error; keep the panel open to retry
    } finally {
      setCancelSending(false);
    }
  };
  const [boostPickerId, setBoostPickerId] = useState(null);
  const [boostingId, setBoostingId] = useState(null);
  // Where the seller is: a section from the menu (SellerMenu.jsx), a listings
  // filter (all / low stock / boosted), and an optional search picked there.
  const [activeTab, setActiveTab] = useState("overview");
  const [listingFilter, setListingFilter] = useState("all");
  const [searchText, setSearchText] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  // Shipping profiles, for the listing form's "Shipping profile" choice.
  const [shippingProfiles, setShippingProfiles] = useState([]);
  useEffect(() => {
    api.getShipping().then((c) => setShippingProfiles(c.profiles)).catch(() => {});
  }, []);
  const defaultShippingProfile = shippingProfiles.find((p) => p.isDefault) ?? null;
  const [storeLinkCopied, setStoreLinkCopied] = useState(false);

  const boostListing = async (productId, boostPlanId) => {
    setBoostingId(productId);
    try {
      await onBoostProduct(productId, boostPlanId);
      setBoostPickerId(null);
    } finally {
      setBoostingId(null);
    }
  };

  const messageBuyer = async (order) => {
    setMessagingId(order.id);
    try {
      await onMessageBuyer(order);
    } catch {
      // MainApp already surfaced a toast
    } finally {
      setMessagingId(null);
    }
  };

  // sellerId-first, business_name only as the fallback for a legacy row that
  // predates the seller_id backfill (migration 009) and so has none — the
  // same union lib/repo.ts#listOrders already does server-side. Plain name
  // matching alone (the old code) would also catch a same-named stranger's
  // listings here — business_name has no uniqueness constraint — and, for
  // orders specifically, this account's OWN purchases from that stranger too
  // (orders already includes this user's own buyer-side orders, and one of
  // those could carry `seller === user.businessName` purely by the name
  // collision, with nothing to do with this account's own sales).
  //
  // While mySellerId hasn't loaded yet (its own fetch, racing products'/
  // orders' own fetches on every mount — see MainApp.jsx), falling straight
  // to the sellerId branch would show NOTHING for a seller whose rows all
  // carry a real seller_id, until that fetch resolves — a listings/orders
  // section that visibly empties out and refills on every page load. Until
  // it's known, matching by name alone (the old behaviour) is the safer
  // default: it can't under-count, only (rarely) over-count under an actual
  // name collision, and only for that brief window.
  const isMine = (row) =>
    mySellerId != null
      ? row.sellerId === mySellerId || (row.sellerId == null && row.seller === user.businessName)
      : row.seller === user.businessName;
  const myOrders = orders.filter(isMine);
  const myListings = products.filter(isMine);
  const search = searchText.trim().toLowerCase();
  const visibleListings = myListings.filter(
    (p) =>
      (listingFilter === "low" ? isLowStock(p) : listingFilter === "boosted" ? isBoosted(p) : true) &&
      (!search || p.name.toLowerCase().includes(search))
  );
  const visibleOrders = search ? myOrders.filter((o) => `${o.item} ${o.id}`.toLowerCase().includes(search)) : myOrders;
  // Paid orders the seller still has to move along.
  const toFulfil = myOrders.filter((o) => o.paymentStatus === "paid" && nextSellerStep(o.status)).length;
  const navigate = (target) => {
    if (target.screen) {
      go?.(target.screen);
      return;
    }
    setActiveTab(target.tab);
    if (target.listingFilter) setListingFilter(target.listingFilter);
    setSearchText(target.search ?? "");
    setAdding(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const plan = storePlan?.plan ?? null;
  // Active-listing count derived live from myListings — the same list
  // rendered below — rather than storePlan.usage.activeProducts, a
  // separately-fetched snapshot that goes stale the moment a listing is
  // added or deleted (neither handleCreateProduct nor handleDeleteProduct
  // in MainApp.jsx refetches storePlan). That staleness used to leave this
  // gate and the usage label out of sync with the actual list until some
  // unrelated action (e.g. a plan change) happened to refresh storePlan.
  const activeListingCount = myListings.filter((p) => p.active !== false).length;
  const atListingLimit = plan && plan.productLimit !== null && activeListingCount >= plan.productLimit;
  const usageLabel = plan
    ? plan.productLimit === null
      ? `${activeListingCount} product${activeListingCount === 1 ? "" : "s"}`
      : `${activeListingCount} / ${plan.productLimit} products used`
    : null;

  const reviewedOrders = myOrders.filter((o) => o.reviewed && o.myRating != null);
  const avgRating = reviewedOrders.length
    ? (reviewedOrders.reduce((sum, o) => sum + o.myRating, 0) / reviewedOrders.length).toFixed(1)
    : null;
  // A cancelled order was never a sale.
  const orderValue = myOrders.filter((o) => o.status !== "Cancelled").reduce((sum, o) => sum + o.price, 0);
  const STATS = [
    ["Rating", avgRating ?? "—"],
    ["Orders", String(myOrders.filter((o) => o.status !== "Cancelled").length)],
    ["Listings", String(myListings.length)],
    ["Order value", naira(orderValue)],
  ];

  const sendOffer = async (requestId, form) => {
    setSendingOffer(true);
    try {
      await onSendOffer(requestId, {
        price: Number(form.price),
        deliveryOption: form.deliveryOption,
        deliveryFee: form.deliveryOption === "Pickup" ? 0 : Number(form.deliveryFee || 0),
        eta: form.eta.trim(),
        warranty: form.warranty.trim(),
        note: form.note.trim() || null,
      });
      setOfferingId(null);
    } finally {
      setSendingOffer(false);
    }
  };

  // Sending a delivery order out asks (optionally) for the carrier and
  // tracking reference first; everything else moves on straight away.
  const [dispatching, setDispatching] = useState(null); // order id with the tracking form open
  const [tracking, setTracking] = useState({ carrier: "", trackingNumber: "", trackingUrl: "" });
  const advance = async (order, withTracking = null) => {
    const nextStatus = nextSellerStep(order.status);
    if (!nextStatus) return;
    if (nextStatus === "Dispatched" && order.deliveryMethod === "delivery" && !withTracking) {
      setDispatching(order.id);
      setTracking({ carrier: "", trackingNumber: "", trackingUrl: "" });
      return;
    }
    setAdvancingId(order.id);
    try {
      await onAdvanceOrderStatus(order.id, nextStatus, withTracking);
      setDispatching(null);
    } finally {
      setAdvancingId(null);
    }
  };

  const listingPayload = (form) => ({
    name: form.name,
    category: form.category,
    price: Number(form.price),
    images: form.images,
    description: form.description.trim() || null,
    condition: form.condition,
    qty: form.qty === "" ? undefined : Number(form.qty),
    location: form.location.trim() || null,
    deliveryOption: form.deliveryOption,
    ...pricingPayload(form),
    weightG: form.weightKg === "" || form.weightKg == null ? null : Math.max(1, Math.round(Number(form.weightKg) * 1000)),
    lengthCm: form.lengthCm === "" || form.lengthCm == null ? null : Math.round(Number(form.lengthCm)),
    widthCm: form.widthCm === "" || form.widthCm == null ? null : Math.round(Number(form.widthCm)),
    heightCm: form.heightCm === "" || form.heightCm == null ? null : Math.round(Number(form.heightCm)),
    color: form.color.trim() || null,
    variation: form.variation.trim() || null,
  });

  const saveNew = async (form) => {
    setSavingListing(true);
    try {
      await onCreateProduct(listingPayload(form));
      setAdding(false);
    } finally {
      setSavingListing(false);
    }
  };

  const saveEdit = async (id, form) => {
    setSavingListing(true);
    try {
      await onUpdateProduct(id, listingPayload(form));
      setEditingId(null);
    } finally {
      setSavingListing(false);
    }
  };

  const remove = async (id) => {
    setDeletingId(id);
    try {
      await onDeleteProduct(id);
    } finally {
      setDeletingId(null);
    }
  };

  // Real distance from the seller's own location to each open request —
  // sorted nearest-first when we have it, otherwise left in the API's
  // default (most-recent-first) order.
  const sortedRequests = useMemo(() => {
    if (!myLocation) return requests;
    return [...requests]
      .map((r) => ({ ...r, _km: r.lat != null && r.lng != null ? haversineKm(myLocation.lat, myLocation.lng, r.lat, r.lng) : Infinity }))
      .sort((a, b) => a._km - b._km);
  }, [requests, myLocation]);

  return (
    <div className="px-5 pt-6 pb-10">
      <div className="flex items-center gap-2 mb-1">
        <LayoutDashboard size={17} className="text-[#7C3AED]" />
        <h1 className="text-[19px] font-bold text-[#1E1B4B]" style={{ fontFamily: "var(--font-fraunces), Fraunces, serif" }}>Seller dashboard</h1>
      </div>
      <p className="text-[12px] text-[#6B6483] mb-5 flex items-center gap-1.5">
        {user.businessName}
        {plan?.proBadge && (
          <span className="flex items-center gap-1 text-[9.5px] font-bold text-white px-1.5 py-0.5 rounded-full" style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}>
            <Crown size={9} /> PRO STORE
          </span>
        )}
      </p>

      <SellerMenuBar onOpen={() => setMenuOpen(true)} label={currentLabel(activeTab, listingFilter)} attention={toFulfil} />
      <SellerMenu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        tab={activeTab}
        listingFilter={listingFilter}
        onNavigate={navigate}
        listings={myListings}
        orders={myOrders}
        counts={{
          listings: myListings.length,
          low: myListings.filter((p) => isLowStock(p)).length,
          boosted: myListings.filter((p) => isBoosted(p)).length,
          toFulfil,
          customers: customersFromOrders(myOrders).length,
          requests: requests.length,
        }}
      />
      {search && (activeTab === "listings" || activeTab === "orders") && (
        <div className="flex items-center gap-2 mb-4">
          <span className="text-[12px] text-[#514B67]">Matching &ldquo;{searchText}&rdquo;</span>
          <button onClick={() => setSearchText("")} className="text-[12px] font-semibold text-[#7C3AED]">Show all</button>
        </div>
      )}

      {activeTab === "overview" && (
      <>
      <PushPrompt forSeller showToast={showToast} />
      {needsUrgentPayoutPrompt({ payoutAccount, myOrders }) && (
        <div className="flex items-start gap-3 bg-[#FDF0F4] rounded-2xl p-4 mb-4">
          <AlertTriangle size={18} className="text-[#E64980] shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-[#1E1B4B] mb-1">You have a paid order, but no bank account on file</p>
            <p className="text-[12px] text-[#514B67] leading-relaxed mb-3">
              FindIt is holding that payment until you add where it should go. Add your bank account now so it pays
              out automatically instead of needing an admin to send it to you by hand.
            </p>
            <button
              onClick={() => navigate({ tab: "store" })}
              className="text-[12px] font-semibold text-white px-4 py-2 rounded-full"
              style={{ background: "#E64980" }}
            >
              Add bank account
            </button>
          </div>
        </div>
      )}
      <SetupGuide
        sellerKey={mySellerId ?? user.id}
        steps={setupSteps({ user, storeBranding, verification, myListings, payoutAccount, myOrders, hasDefaultShippingProfile: Boolean(defaultShippingProfile) })}
        onAction={(action) => {
          if (action.to) {
            go?.(action.to);
            return;
          }
          navigate({ tab: action.tab, listingFilter: action.tab === "listings" ? "all" : undefined });
          if (action.addListing) setAdding(true);
        }}
      />
      {plan && (
        <button
          onClick={() => go?.("storePlans")}
          className="w-full flex items-center justify-between gap-3 bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-4 shadow-sm shadow-[#4C1D95]/5 text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#F5F2FC] flex items-center justify-center shrink-0">
              <Crown size={16} className="text-[#7C3AED]" />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[#1E1B4B]">{plan.name} plan</p>
              <p className="text-[11px] text-[#6B6483]">
                {usageLabel}
                {storePlan.subscription.status === "trialing" && " · Trial"}
              </p>
            </div>
          </div>
          <span className="text-[11px] font-semibold text-[#7C3AED] shrink-0">Manage</span>
        </button>
      )}

      {/* The seller's dedicated public storefront. Eligibility is decided
          server-side from the live subscription (lib/store.ts); this card
          only reflects the answer it already gave. */}
      {myStore && (
        <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-4 shadow-sm shadow-[#4C1D95]/5">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-9 h-9 rounded-full bg-[#F5F2FC] flex items-center justify-center shrink-0">
              <LinkIcon size={15} className="text-[#7C3AED]" />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[#1E1B4B]">Your store link</p>
              <p className="text-[11px] text-[#6B6483]">
                {myStore.slug
                  ? myStore.claimedButUnavailable
                    ? "Saved for you \u2014 reopens when your plan is active again"
                    : "Share this anywhere"
                  : myStore.eligible
                    ? "Claim your own shareable store page"
                    : myStore.reason}
              </p>
            </div>
          </div>

          {myStore.slug ? (
            <div className="flex items-center gap-2 flex-wrap">
              <code className="text-[11.5px] text-[#1E1B4B] bg-[#F7F5FD] border border-[#ECE9F7] rounded-lg px-2.5 py-1.5 break-all">
                {myStore.url}
              </code>
              <div className="flex items-center gap-1 ml-auto">
                {!myStore.claimedButUnavailable && (
                  <a
                    href={`/store/${myStore.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11.5px] font-semibold text-[#7C3AED] px-2.5 py-1.5"
                  >
                    Visit
                  </a>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(myStore.url);
                      setStoreLinkCopied(true);
                      setTimeout(() => setStoreLinkCopied(false), 1500);
                    } catch {
                      // Clipboard permission denied or unavailable — nothing to recover.
                    }
                  }}
                  className="flex items-center gap-1 text-[11.5px] font-semibold text-[#7C3AED] px-2.5 py-1.5"
                >
                  {storeLinkCopied ? <Check size={13} /> : <Copy size={13} />}
                  {storeLinkCopied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          ) : myStore.eligible ? (
            <button
              onClick={onClaimStore}
              disabled={claimingStore}
              className="text-[12px] font-semibold text-white px-4 py-2 rounded-full disabled:opacity-60"
              style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
            >
              {claimingStore ? "Creating\u2026" : "Create my store link"}
            </button>
          ) : (
            <button
              onClick={() => go?.("storePlans")}
              className="text-[12px] font-semibold text-[#7C3AED]"
            >
              See Store plans
            </button>
          )}
        </div>
      )}

      {verification && verification.status !== "approved" && (
        <button
          onClick={() => go?.("sellerOnboarding")}
          className="w-full flex items-center justify-between gap-3 bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-4 shadow-sm shadow-[#4C1D95]/5 text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#F5F2FC] flex items-center justify-center shrink-0">
              {verification.status === "rejected" || verification.status === "needs_info" ? (
                <ShieldAlert size={16} className="text-[#C22468]" />
              ) : (
                <ShieldCheck size={16} className="text-[#7C3AED]" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[#1E1B4B]">
                {{
                  incomplete: "Complete your seller verification",
                  pending: "Verification under review",
                  needs_info: "FindIt needs more information",
                  rejected: "Verification wasn't approved",
                }[verification.status]}
              </p>
              <p className="text-[11px] text-[#6B6483]">
                {verification.status === "incomplete"
                  ? "Get the Verified badge on your storefront"
                  : verification.status === "pending"
                    ? "We'll notify you once it's reviewed"
                    : "Tap to review and resubmit"}
              </p>
            </div>
          </div>
          {verification.status === "incomplete" && <span className="text-[11px] font-semibold text-[#7C3AED] shrink-0">Start</span>}
        </button>
      )}

      <div className="grid grid-cols-4 gap-2 mb-6">
        {STATS.map(([l, v]) => (
          <div key={l} className="bg-white border border-[#ECE9F7] rounded-[20px] py-3 text-center shadow-sm shadow-[#4C1D95]/5">
            <p className="text-[14px] font-bold text-[#1E1B4B]">{v}</p>
            <p className="text-[9.5px] text-[#8A8372] uppercase tracking-wide">{l}</p>
          </div>
        ))}
      </div>

      </>
      )}

      {activeTab === "analytics" && <StoreAnalytics isFindItPro={isFindItPro} orders={myOrders} go={go} />}

      {activeTab === "ads" && (
        <AdvertiseCard
          plans={adCampaignPlans}
          myCampaigns={myAdCampaigns}
          listings={myListings}
          creating={creatingAdCampaign}
          onCreate={onCreateAdCampaign}
          showToast={showToast}
          isFindItPro={isFindItPro}
        />
      )}

      {activeTab === "shipping" && <SellerShipping showToast={showToast} onProfilesChange={setShippingProfiles} orders={myOrders} />}

      {activeTab === "customers" && (
        <SellerCustomers orders={myOrders} onMessage={messageBuyer} messagingId={messagingId} />
      )}

      {activeTab === "listings" && (
      <>
      <div className="flex items-center justify-between mb-3">
        <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide">My listings</p>
        {!adding && !atListingLimit && (
          <motion.button onClick={() => setAdding(true)} {...bouncyPress} className="flex items-center gap-1 text-[11px] font-semibold text-[#7C3AED]">
            <Plus size={13} /> Add listing
          </motion.button>
        )}
      </div>
      <div className="space-y-3 mb-7">
        <AnimatePresence initial={false}>
          {atListingLimit && !adding && (
            <motion.div
              key="limit-upsell"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: DURATION.fast, ease: EASE }}
              className="bg-[#F5F2FC] rounded-[20px] p-4"
            >
              <p className="text-[12.5px] font-semibold text-[#1E1B4B] mb-1">
                You&apos;ve reached the {plan.name} plan&apos;s limit of {plan.productLimit} active products.
              </p>
              <p className="text-[11px] text-[#6B6483] mb-3">Upgrade for more room to list — your existing listings are safe either way.</p>
              <motion.button
                onClick={() => go?.("storePlans")}
                {...press}
                className="text-white text-[11.5px] font-semibold px-3.5 py-2 rounded-xl"
                style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
              >
                See upgrade options
              </motion.button>
            </motion.div>
          )}
          {adding && (
            <motion.div
              key="add-form"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: DURATION.fast, ease: EASE }}
              className="bg-white border border-[#ECE9F7] rounded-[20px] p-3 shadow-sm shadow-[#4C1D95]/5"
            >
              <ListingForm
                initial={{
                  ...EMPTY_FORM,
                  // With a default shipping profile, new listings start on it.
                  ...(defaultShippingProfile ? { deliveryPricing: "profile", shippingProfileId: defaultShippingProfile.id } : {}),
                }}
                onSave={saveNew}
                onCancel={() => setAdding(false)}
                saving={savingListing}
                onUploadImage={onUploadImage}
                shippingProfiles={shippingProfiles}
              />
            </motion.div>
          )}
        </AnimatePresence>
        {myListings.length > 0 && (
          <div className="flex gap-1.5">
            {[["all", "All"], ["low", "Low stock"], ["boosted", "Boosted"]].map(([key, label]) => (
              <button
                key={key}
                onClick={() => setListingFilter(key)}
                className={`text-[11.5px] font-semibold px-3 py-1.5 rounded-full border ${
                  listingFilter === key ? "text-white border-transparent" : "bg-white text-[#514B67] border-[#ECE9F7]"
                }`}
                style={listingFilter === key ? { background: "linear-gradient(135deg,#A855F7,#7C3AED)" } : {}}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {myListings.length === 0 && !adding && (
          <p className="text-[12px] text-[#6B6483]">No listings yet — add your first product above.</p>
        )}
        {myListings.length > 0 && visibleListings.length === 0 && (
          <p className="text-[12px] text-[#6B6483]">
            {search ? "No listings match that search." : listingFilter === "low" ? "Nothing is low on stock." : "No listings are boosted right now."}
          </p>
        )}
        {visibleListings.map((p) => (
          <motion.div key={p.id} {...bounceCard} className={`bg-white border border-[#ECE9F7] rounded-[20px] p-3 shadow-sm shadow-[#4C1D95]/5 ${p.active === false || p.moderationStatus === "removed" ? "opacity-60" : ""}`}>
            {editingId === p.id ? (
              <ListingForm
                initial={{
                  name: p.name,
                  category: p.category,
                  price: String(p.price),
                  images: p.images ?? (p.imageUrl ? [p.imageUrl] : []),
                  description: p.description ?? "",
                  condition: p.condition ?? "New",
                  qty: String(p.qty ?? 1),
                  location: p.location ?? "",
                  deliveryOption: p.deliveryOption ?? "Delivery",
                  ...pricingFormFrom(p),
                  weightKg: p.weightG ? String(p.weightG / 1000) : "",
                  lengthCm: p.lengthCm ? String(p.lengthCm) : "",
                  widthCm: p.widthCm ? String(p.widthCm) : "",
                  heightCm: p.heightCm ? String(p.heightCm) : "",
                  color: p.color ?? "",
                  variation: p.variation ?? "",
                }}
                onSave={(form) => saveEdit(p.id, form)}
                shippingProfiles={shippingProfiles}
                onCancel={() => setEditingId(null)}
                saving={savingListing}
                onUploadImage={onUploadImage}
              />
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 p-1">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-[13px] font-semibold text-[#1E1B4B] truncate">{p.name}</p>
                      {p.active === false && (
                        <span className="flex items-center gap-1 text-[9.5px] font-semibold text-[#B45309] bg-[#F59E0B]/12 px-1.5 py-0.5 rounded-full shrink-0">
                          <EyeOff size={9} /> Hidden — over plan limit
                        </span>
                      )}
                      {p.moderationStatus === "under_review" && (
                        <span className="flex items-center gap-1 text-[9.5px] font-semibold text-[#B45309] bg-[#F59E0B]/12 px-1.5 py-0.5 rounded-full shrink-0">
                          <ShieldAlert size={9} /> Needs review
                        </span>
                      )}
                      {p.moderationStatus === "removed" && (
                        <span className="flex items-center gap-1 text-[9.5px] font-semibold text-[#C22468] bg-[#E64980]/10 px-1.5 py-0.5 rounded-full shrink-0">
                          <X size={9} /> Rejected{p.moderationReason ? `: ${p.moderationReason}` : ""}
                        </span>
                      )}
                      {p.deliveryOption !== "Pickup" && !p.deliveryPricing && !p.shippingProfileId && !defaultShippingProfile && (
                        <span className="flex items-center gap-1 text-[9.5px] font-semibold text-[#B45309] bg-[#F59E0B]/12 px-1.5 py-0.5 rounded-full shrink-0">
                          <Truck size={9} /> Set delivery pricing
                        </span>
                      )}
                      {p.boostedUntil && new Date(p.boostedUntil).getTime() > Date.now() && (
                        <span className="flex items-center gap-1 text-[9.5px] font-semibold text-white px-1.5 py-0.5 rounded-full shrink-0" style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}>
                          <TrendingUp size={9} /> Boosted until {new Date(p.boostedUntil).toLocaleDateString("en-NG", { day: "numeric", month: "short" })}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#6B6483]">{GROUPS[p.category]?.label} · {naira(p.price)}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {p.active !== false && p.moderationStatus !== "removed" && (
                      <motion.button
                        onClick={() => setBoostPickerId(boostPickerId === p.id ? null : p.id)}
                        aria-label={`Boost ${p.name}`}
                        aria-expanded={boostPickerId === p.id}
                        {...press}
                        className="w-8 h-8 rounded-lg bg-[#F5F2FC] flex items-center justify-center"
                      >
                        <TrendingUp size={13} className="text-[#7C3AED]" />
                      </motion.button>
                    )}
                    <motion.button onClick={() => setEditingId(p.id)} aria-label={`Edit ${p.name}`} {...press} className="w-8 h-8 rounded-lg bg-[#F5F2FC] flex items-center justify-center">
                      <Pencil size={13} className="text-[#7C3AED]" />
                    </motion.button>
                    <motion.button
                      onClick={() => remove(p.id)}
                      disabled={deletingId !== null}
                      aria-label={`Delete ${p.name}`}
                      {...press}
                      className="w-8 h-8 rounded-lg bg-[#FDF0F4] flex items-center justify-center disabled:opacity-50"
                    >
                      <Trash2 size={13} className="text-[#E64980]" />
                    </motion.button>
                  </div>
                </div>
                <AnimatePresence initial={false}>
                  {boostPickerId === p.id && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: DURATION.fast, ease: EASE }}
                      className="overflow-hidden"
                    >
                      <div className="mt-2 pt-2.5 border-t border-[#ECE9F7] px-1">
                        <p className="text-[11px] text-[#6B6483] mb-2">Pay to move this listing to the front of Home & Browse:</p>
                        <div className="flex flex-wrap gap-1.5">
                          {boostPlans.length === 0 && <p className="text-[11px] text-[#8A8372]">Boosting isn&apos;t available right now.</p>}
                          {boostPlans.map((bp) => (
                            <motion.button
                              key={bp.id}
                              onClick={() => boostListing(p.id, bp.id)}
                              disabled={boostingId !== null}
                              {...bouncyPress}
                              className="text-[11.5px] font-semibold text-white px-3 py-1.5 rounded-lg disabled:opacity-60"
                              style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
                            >
                              {boostingId === p.id ? "Working…" : isFindItPro ? (
                                <>{bp.durationDays}d — <span className="line-through opacity-60">{naira(bp.price)}</span> {naira(proDisplayPrice(bp.price))}</>
                              ) : (
                                `${bp.durationDays}d — ${naira(bp.price)}`
                              )}
                            </motion.button>
                          ))}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            )}
          </motion.div>
        ))}
      </div>
      </>
      )}

      {activeTab === "store" && (
      <>
      <ReviewsCard showToast={showToast} />
      <BrandingCard
        plan={plan}
        branding={storeBranding}
        storeTemplates={storePlan?.storeTemplates ?? []}
        storeAccents={storePlan?.storeAccents ?? []}
        onUpdateBranding={onUpdateBranding}
        saving={savingBranding}
        onUploadImage={onUploadImage}
        go={go}
      />
      <PayoutAccountCard
        payoutAccount={payoutAccount}
        banks={banks}
        onSave={onSavePayoutAccount}
        saving={savingPayoutAccount}
      />
      </>
      )}

      {activeTab === "orders" && (
      <>
      <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3">Orders to fulfill</p>
      <motion.div className="space-y-3 mb-7" initial="hidden" animate="visible" variants={STAGGER_CONTAINER}>
        {myOrders.length === 0 && (
          <p className="text-[12px] text-[#6B6483]">No orders under your business name yet.</p>
        )}
        <AnimatePresence initial={false}>
        {visibleOrders.map((o) => {
          const nextStatus = nextSellerStep(o.status);
          const awaitingBuyer = !nextStatus && o.status !== "Delivered";
          return (
            <motion.div key={o.id} layout="position" variants={ORDER_ITEM} className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 shadow-sm shadow-[#4C1D95]/5">
              <div className="flex items-start justify-between mb-1">
                <div className="flex items-center gap-2">
                  <Package size={13} className="text-[#7C3AED] shrink-0" />
                  <p className="text-[13px] font-semibold text-[#1E1B4B]">{o.item}</p>
                </div>
                {/* Crossfade instead of an instant swap when the seller's own
                    "Mark as…" action (or a buyer/system change) moves the
                    order to its next status. */}
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={o.status}
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    transition={{ duration: DURATION.fast, ease: EASE }}
                  >
                    <Pill tone={statusTone(o.status)}>{o.status}</Pill>
                  </motion.span>
                </AnimatePresence>
              </div>
              <p className="text-[11px] text-[#6B6483] mb-3">
                {o.id} · {naira(o.price)}
                {o.deliveryFee > 0 ? ` (incl. ${naira(o.deliveryFee)} delivery)` : ""}
                {o.buyerName ? ` · Buyer: ${o.buyerName}` : ""}
              </p>
              {/* What the seller actually receives, fixed when the buyer paid (the fee never
                  changes afterwards). Shown on paid orders only. */}
              {o.paymentStatus === "paid" && o.sellerPayoutAmount != null && o.status !== "Cancelled" && (
                <p className="text-[11px] text-[#1E1B4B] -mt-2 mb-3">
                  You get <span className="font-semibold">{naira(o.sellerPayoutAmount)}</span>
                  {o.platformFeeAmount > 0 ? ` · FindIt fee ${naira(o.platformFeeAmount)}` : ""}
                  {o.escrowStatus === "released" ? " · released to you" : " · released to you after delivery"}
                </p>
              )}
              <DeliveryDetails order={o} forSeller showToast={showToast} />
              {/* The verified record for this sale, once it exists. Only
                  rendered when the server actually created one — never
                  inferred from the order's own status. */}
              {(() => {
                const record = transactionRecords.find((r) => r.orderId === o.id);
                if (!record) return null;
                const refunded = record.status === "refunded";
                return (
                  <div className="flex items-center gap-2 flex-wrap mb-2.5">
                    <span className={`text-[11px] font-semibold ${refunded ? "text-[#B45309]" : "text-[#15803D]"}`}>
                      {refunded ? "\u26a0 Refunded" : "\u2713 Completed"}
                    </span>
                    <span className="text-[11px] text-[#6B6483] font-mono">{record.code}</span>
                    <a
                      href={`/verify/${record.code}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-semibold text-[#7C3AED]"
                    >
                      View record
                    </a>
                  </div>
                );
              })()}
              <motion.button
                onClick={() => messageBuyer(o)}
                disabled={messagingId !== null}
                {...press}
                className={`flex items-center gap-1.5 text-[12px] font-semibold text-[#7C3AED] mb-2.5 ${messagingId !== null ? "opacity-60" : ""}`}
              >
                <MessageCircle size={13} /> {messagingId === o.id ? "Opening…" : "Message buyer"}
              </motion.button>
              {/* The fulfillment action itself crossfades between states
                  (waiting on payment → "Mark as…" → waiting on the buyer →
                  settled) instead of cutting instantly when an order moves. */}
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={o.status === "Cancelled" ? "cancelled" : o.paymentStatus !== "paid" ? "unpaid" : nextStatus ? `next:${nextStatus}` : awaitingBuyer ? "awaiting" : o.escrowStatus === "refunded" ? "refunded" : "delivered"}
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: DURATION.fast, ease: EASE }}
                >
                  {o.status === "Cancelled" ? (
                    <Pill tone="stone">{o.paymentStatus === "paid" ? "Cancelled · buyer refunded" : "Cancelled before payment"}</Pill>
                  ) : o.paymentStatus !== "paid" ? (
                    <Pill tone="stone"><Clock size={11} /> Waiting for the buyer to pay</Pill>
                  ) : nextStatus && dispatching === o.id ? (
                    <div className="bg-[#F5F2FC] rounded-xl p-3 space-y-2">
                      <p className="text-[12px] font-semibold text-[#1E1B4B]">Sending it out</p>
                      <input
                        list="findit-carriers"
                        value={tracking.carrier}
                        onChange={(e) => setTracking({ ...tracking, carrier: e.target.value })}
                        placeholder="Carrier (e.g. GIG Logistics, my own rider)"
                        className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none"
                      />
                      <datalist id="findit-carriers">
                        {["My own rider", "GIG Logistics", "Sendbox", "Shipbubble", "DHL", "Kwik", "Gokada"].map((c) => <option key={c} value={c} />)}
                      </datalist>
                      <div className="grid grid-cols-2 gap-2">
                        <input value={tracking.trackingNumber} onChange={(e) => setTracking({ ...tracking, trackingNumber: e.target.value })} placeholder="Tracking number (optional)" className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none" />
                        <input value={tracking.trackingUrl} onChange={(e) => setTracking({ ...tracking, trackingUrl: e.target.value })} placeholder="Tracking link (optional)" className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none" />
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => advance(o, tracking)}
                          disabled={advancingId !== null}
                          className="flex-1 text-white text-[12px] font-semibold py-2 rounded-lg disabled:opacity-60"
                          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
                        >
                          {advancingId === o.id ? "Updating…" : "Mark as sent"}
                        </button>
                        <button onClick={() => setDispatching(null)} className="px-3 text-[12px] font-semibold text-[#6B6483] border border-[#ECE9F7] rounded-lg bg-white">Cancel</button>
                      </div>
                    </div>
                  ) : nextStatus ? (
                    <motion.button
                      onClick={() => advance(o)}
                      disabled={advancingId !== null}
                      {...press}
                      className={`flex items-center gap-1.5 text-white text-[12px] font-semibold px-3.5 py-2 rounded-xl ${advancingId !== null ? "opacity-60" : ""}`}
                      style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
                    >
                      {advancingId === o.id ? (
                        "Updating…"
                      ) : o.deliveryMethod === "pickup" && nextStatus === "Dispatched" ? (
                        <>Mark ready for collection <ArrowRight size={12} /></>
                      ) : (
                        <>Mark as {nextStatus} <ArrowRight size={12} /></>
                      )}
                    </motion.button>
                  ) : awaitingBuyer ? (
                    <div>
                      <Pill tone="gold"><Clock size={11} /> Waiting for buyer to confirm</Pill>
                      <p className="text-[11px] text-[#6B6483] mt-2">
                        {o.escrowStatus === "disputed"
                          ? "The buyer reported a problem — FindIt is reviewing it before releasing your payment."
                          : "Your payment is released as soon as the buyer confirms the order arrived."}
                      </p>
                    </div>
                  ) : o.escrowStatus === "refunded" ? (
                    <Pill tone="stone">Refunded to buyer</Pill>
                  ) : (
                    <div>
                      <Pill tone="green"><CheckCircle2 size={11} /> Delivered — payment released</Pill>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
              {/* Sold out, can't deliver, wrong price: the seller can cancel a paid
                  order before dispatching it, and the buyer is refunded. */}
              {o.paymentStatus === "paid" && o.escrowStatus === "held" && !o.dispatchedAt &&
                ["Awaiting payment", "Seller preparing"].includes(o.status) && (
                cancellingOrder === o.id ? (
                  <div className="mt-3 bg-[#FDF6F6] border border-[#F3D9D9] rounded-xl p-3">
                    <p className="text-[12px] font-semibold text-[#1E1B4B] mb-2">Cancel this order and refund the buyer?</p>
                    <select
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      className="w-full bg-white border border-[#ECE9F7] rounded-lg px-3 py-2 text-[12.5px] outline-none mb-2"
                    >
                      <option value="out_of_stock">It's out of stock</option>
                      <option value="cant_deliver">I can't deliver it</option>
                      <option value="price_error">The price was wrong</option>
                      <option value="other">Another reason</option>
                    </select>
                    <p className="text-[11px] text-[#6B6483] mb-2.5">
                      The buyer gets all {naira(o.price)} back and is told why. The item goes back on sale.
                    </p>
                    <div className="flex gap-2">
                      <button
                        onClick={() => cancelPaidOrder(o.id)}
                        disabled={cancelSending}
                        className="flex-1 text-white text-[12px] font-semibold py-2 rounded-lg bg-[#B91C1C] disabled:opacity-60"
                      >
                        {cancelSending ? "Cancelling…" : "Cancel and refund"}
                      </button>
                      <button
                        onClick={() => setCancellingOrder(null)}
                        disabled={cancelSending}
                        className="px-3 text-[12px] font-semibold text-[#6B6483] border border-[#ECE9F7] rounded-lg bg-white"
                      >
                        Keep order
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => { setCancellingOrder(o.id); setCancelReason("out_of_stock"); }}
                    className="mt-3 text-[11px] font-semibold text-[#6B6483] underline"
                  >
                    Can't fulfil this order?
                  </button>
                )
              )}
            </motion.div>
          );
        })}
        </AnimatePresence>
      </motion.div>
      </>
      )}

      {activeTab === "requests" && (
      <>
      <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3">Matching customer requests</p>
      <div className="space-y-3">
        {requests.length === 0 && (
          <p className="text-[12px] text-[#6B6483]">No open requests right now.</p>
        )}
        {sortedRequests.map((r) => (
          <div key={r.id} className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 shadow-sm shadow-[#4C1D95]/5">
            <div className="flex items-start justify-between mb-1">
              <p className="text-[13px] font-semibold text-[#1E1B4B] pr-2">{r.title}</p>
              <span className="text-[10px] text-[#8A8372] whitespace-nowrap">{r.posted}</span>
            </div>
            <p className="text-[11px] text-[#6B6483] mb-3 flex items-center gap-2 flex-wrap">
              <span>{r.customerName || "A buyer"} · Budget {budgetLabel(r)}</span>
              {Number.isFinite(r._km) && (
                <span className="flex items-center gap-0.5 text-[#7C3AED] font-medium"><MapPin size={10} /> {formatDistanceKm(r._km)}</span>
              )}
            </p>
            {/* myOfferSent — whether THIS seller specifically already sent
                an offer — not offerCount, which is every seller's offers
                combined. Gating on offerCount used to hide "Send offer"
                the moment ANY other seller responded, even for a seller
                who'd never touched this request themselves. */}
            {r.myOfferSent ? (
              <Pill tone="green"><CheckCircle2 size={11} /> Offer sent</Pill>
            ) : offeringId === r.id ? (
              <OfferForm onSend={(form) => sendOffer(r.id, form)} onCancel={() => setOfferingId(null)} sending={sendingOffer} />
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => setOfferingId(r.id)}
                  className="flex items-center gap-1.5 text-white text-[12px] font-semibold px-3.5 py-2 rounded-xl"
                  style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
                >
                  <Send size={12} /> Send offer
                </button>
                {r.offerCount > 0 && (
                  <span className="text-[10.5px] text-[#8A8372]">
                    {r.offerCount} other offer{r.offerCount === 1 ? "" : "s"} sent — still open
                  </span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      </>
      )}
    </div>
  );
}
