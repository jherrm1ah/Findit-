"use client";

import { useEffect, useRef, useState } from "react";
import NextImage from "next/image";
import { motion, AnimatePresence, useAnimate } from "motion/react";
import {
  Search, ShieldCheck, Truck, MessageCircle,
  ArrowRight, X, ChevronRight,
  ListOrdered, Bell, Menu, ShoppingCart, SlidersHorizontal,
  MapPin, Store, Tag, UserRound, Star,
} from "lucide-react";
import { GROUPS, categoryGroup, naira } from "./data";
import { Logo, ArtBlock } from "./shared";
import { IconButton, FavoriteButton } from "./sharedMotion";
import { haversineKm } from "@/lib/geo";
import { AnimatedNumber, DURATION, EASE, SPRING_SNAPPY, SPRING_BOUNCY, STAGGER_CONTAINER, STAGGER_ITEM, revealOnView, press, floatLoop, wiggleIn } from "./motion";

const BANNERS = [
  { tag: "Request-first", title: "Can't find it?\nAsk FindIt.", cta: "Request now", action: "request" },
  { tag: "Verified sellers", title: "Shop the\nfull catalogue.", cta: "Browse all", action: "browse" },
];

// Deliberately excludes Home/Browse catalogue/Request/Seller dashboard/
// Admin queue — every one of those is already exactly one tap away on the
// bottom tab bar (see MainApp.jsx#tabsFor), so repeating them here was real
// redundancy, not redundancy-as-safety-net: the same destination reachable
// 3 different ways (bottom tab + this menu + Home's own top-right icon row)
// on a 5-inch screen, not extra convenience. This menu only holds what the
// bottom tab bar genuinely has no room for. Module-level, not rebuilt every
// render, since it depends on nothing from props or state.
const MENU_LINKS = [
  { label: "Browse sellers", screen: "sellers", icon: Store },
  { label: "Cart", screen: "cart", icon: ShoppingCart },
  { label: "My orders & saved items", screen: "account", icon: ListOrdered },
  { label: "Notifications", screen: "notifications", icon: Bell },
];

// A passive nudge, not a wall — browsing never requires an account (see
// App.jsx's requireAuth), so this is the one place that gently suggests
// signing in rather than forcing it. Dismissed once, it stays dismissed on
// this device, same try/catch-wrapped localStorage pattern as
// App.jsx#hasSeenWelcome — a guest who's already said "not now" shouldn't
// see this again every single visit.
const SIGNIN_NUDGE_DISMISSED_KEY = "findit_signin_nudge_dismissed";

function hasDismissedSigninNudge() {
  try {
    return localStorage.getItem(SIGNIN_NUDGE_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function markSigninNudgeDismissed() {
  try {
    localStorage.setItem(SIGNIN_NUDGE_DISMISSED_KEY, "1");
  } catch {
    // best-effort — private browsing / storage blocked, just re-shows next visit
  }
}

// Home is the one browsing surface this app leans playful on — checkout,
// payment and forms elsewhere keep the base system's restrained feel (see
// motion.jsx). A bouncier stagger just for this screen's product grid, not
// a change to STAGGER_ITEM/CONTAINER themselves.
const BOUNCE_CONTAINER = { hidden: {}, visible: { transition: { staggerChildren: 0.056 } } };
const BOUNCE_ITEM = {
  hidden: { opacity: 0, y: 26, scale: 0.75, rotate: -4 },
  visible: { opacity: 1, y: 0, scale: 1, rotate: 0, transition: SPRING_BOUNCY },
};

// A subtle pulse on the cart glyph itself, plus the badge popping in/out
// and its number counting rather than jumping — the "cart icon responds"
// half of the add-to-cart moment. Kept separate from the generic
// IconButton so this one animated case doesn't complicate every other
// header icon that has nothing to animate.
function CartIconButton({ count, onClick }) {
  const [iconScope, animateIcon] = useAnimate();
  const prevCount = useRef(count);

  useEffect(() => {
    if (count > prevCount.current && iconScope.current) {
      animateIcon(iconScope.current, { scale: [1, 1.2, 1] }, { duration: DURATION.base, ease: EASE });
    }
    prevCount.current = count;
  }, [count, animateIcon, iconScope]);

  return (
    <button
      onClick={onClick}
      aria-label="Cart"
      className="relative w-11 h-11 rounded-full bg-white shadow-md shadow-[#4C1D95]/10 flex items-center justify-center shrink-0"
    >
      <span ref={iconScope} className="flex">
        <ShoppingCart size={17} className="text-[#1E1B4B]" />
      </span>
      <AnimatePresence>
        {count > 0 && (
          <motion.span
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.4, opacity: 0 }}
            transition={SPRING_SNAPPY}
            className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-0.5 rounded-full bg-[#F59E0B] text-white text-[9px] font-bold flex items-center justify-center"
          >
            <AnimatedNumber value={count} />
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}

export default function Home({
  go, openProduct, products, unreadCount = 0, savedIds, onToggleSaved,
  myLocation, locationStatus, onEnableLocation, role,
  orders = [], myRequests = [], cartCount = 0, onRequireAuth,
  adCampaign = null, onViewSeller, onAdCampaignClick,
}) {
  const [banner, setBanner] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [sellerSearch, setSellerSearch] = useState("");
  // Lazy initializer, not a plain `useState(false)` + effect — reading
  // localStorage synchronously on first render is what stops this from
  // flashing on screen for one frame on every load before disappearing.
  const [signinNudgeDismissed, setSigninNudgeDismissed] = useState(hasDismissedSigninNudge);

  const dismissSigninNudge = () => {
    setSigninNudgeDismissed(true);
    markSigninNudgeDismissed();
  };

  // The carousel's real slide list: FindIt's own BANNERS, unchanged and
  // always first, with AT MOST ONE paid campaign appended after them — the
  // rotation engine (lib/adCampaigns.ts#pickAdCampaignForImpression)
  // already picked this one load's slide server-side and counted it as an
  // impression, so there is never a list to choose from here. Showing
  // every active campaign at once was the exact "10 advertisers fighting
  // over one homepage card" problem the rotation exists to avoid — never
  // the other way around either, so advertising can never push the app's
  // own Request-first feature out of the default/first position. A
  // campaign slide is marked "Sponsored" in the render below; BANNERS never
  // are, because neither is an advertisement.
  const slides = [
    ...BANNERS.map((b) => ({ kind: "static", ...b })),
    ...(adCampaign ? [{ kind: "campaign", campaign: adCampaign }] : []),
  ];

  // The promo banner used to only change on a manual dot tap — auto-advance
  // makes the loudest moment on the screen actually keep moving, the way a
  // carousel is expected to. A manual tap (the dot buttons below) still
  // works and just resets this same timer via the effect's own dependency.
  useEffect(() => {
    const id = setInterval(() => setBanner((b) => (b + 1) % slides.length), 2000);
    return () => clearInterval(id);
  }, [banner, slides.length]);
  // A campaign ending (or a fresh one landing) between renders can shrink
  // slides.length out from under whatever index `banner` was sitting on —
  // without this, the carousel would render nothing at all for that slide
  // until the next manual tap or auto-advance.
  useEffect(() => {
    if (banner >= slides.length) setBanner(0);
  }, [slides.length, banner]);
  const activeSlide = slides[banner] ?? slides[0];
  // The live, currently-loaded version of whatever listing this campaign
  // targets — not a separate fetch, the same already-loaded product list
  // every other lookup here uses. Backs both the rating below AND the
  // card's photo (see the <NextImage> src below): activeSlide.campaign.imageUrl
  // is a snapshot taken at the moment the seller paid, so if they've since
  // changed that listing's photo, showing the snapshot would mean a buyer
  // taps an ad for one photo and lands on a product page showing a
  // different one. Preferring the live photo keeps the ad honest; the
  // snapshot is still the fallback for a listing that's since been
  // deactivated or deleted, where there's no live photo to show instead.
  const activeCampaignProduct =
    activeSlide.kind === "campaign" ? products.find((p) => p.id === activeSlide.campaign.targetProductId) ?? null : null;
  // The advertiser's own store rating — every product already carries its
  // seller's rating (see lib/repo.ts#computeSellerStatsMap). A buyer
  // deciding whether to tap a paid placement deserves the same trust
  // signal they'd see anywhere else that seller shows up.
  const activeCampaignRating = activeCampaignProduct?.rating ?? null;

  // Static slides (BANNERS) navigate to another screen; a campaign slide
  // goes to the specific listing it's promoting when it has one, or
  // otherwise to the advertiser's own store page — never a dead tap. Also
  // records a real click (fire-and-forget — never awaited, so it can't
  // delay the navigation itself) for the seller's own impressions/clicks/
  // CTR numbers on their Advertise card.
  const handleSlideTap = (slide) => {
    if (slide.kind === "static") {
      go(slide.action);
      return;
    }
    onAdCampaignClick?.(slide.campaign.id);
    const product = slide.campaign.targetProductId
      ? products.find((p) => p.id === slide.campaign.targetProductId)
      : null;
    if (product) {
      openProduct(product);
    } else {
      onViewSeller?.(slide.campaign.sellerId);
    }
  };

  // The one thing this screen used to have no room for: what's actually
  // happening with the buyer's own stuff, as opposed to generic browsing.
  // Only the two states that need a decision or are worth a status check —
  // an order still in flight, or a request with an offer waiting to be
  // reviewed — not every order ever placed or every request ever sent.
  const activeOrder = [...orders]
    .filter((o) => o.status !== "Delivered")
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
  const requestWithOffers = [...myRequests]
    .filter((r) => r.status === "open" && r.offers?.length > 0)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];

  // With a real location, show the newest listings sorted nearest-first;
  // without one, fall back to plain recency (the API's default order) —
  // there's no hardcoded city to fall back to. Either way, a final stable
  // sort pulls Business/Pro sellers' listings to the front as a group
  // (real placement for the Store subscription "featured" benefit — see
  // sortFeaturedFirst in lib/repo.ts) without disturbing the near-you order
  // within each group, since Array.sort is stable.
  const trending = (
    myLocation
      ? [...products]
          .map((p) => ({ ...p, _km: p.lat != null && p.lng != null ? haversineKm(myLocation.lat, myLocation.lng, p.lat, p.lng) : Infinity }))
          .sort((a, b) => a._km - b._km)
      : [...products]
  )
    .sort((a, b) => Number(b.sellerFeatured) - Number(a.sellerFeatured))
    .slice(0, 8);

  // Same products+savedIds intersection Account.jsx's "Saved items" section
  // already uses — a buyer who hearts something otherwise has no reminder of
  // it anywhere until they happen to go looking in Account.
  const saved = products.filter((p) => savedIds.includes(p.id));

  return (
    <div className="px-5 pt-4 pb-10">
      {/* floating icon header */}
      <div className="flex items-center justify-between mb-5 relative">
        <motion.div initial={wiggleIn.initial} animate={wiggleIn.animate} transition={{ ...SPRING_BOUNCY, delay: 0 }}>
          <IconButton onClick={() => setMenuOpen((m) => !m)} aria-label={menuOpen ? "Close menu" : "Open menu"}>
            {menuOpen ? <X size={18} className="text-[#1E1B4B]" /> : <Menu size={18} className="text-[#1E1B4B]" />}
          </IconButton>
        </motion.div>
        <div className="flex items-center gap-1.5">
          <Logo size={22} />
          <span className="text-[11px] uppercase tracking-[0.15em] text-[#6B6483] font-medium">
            {myLocation ? "Near you" : "FindIt"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <motion.div initial={wiggleIn.initial} animate={wiggleIn.animate} transition={{ ...SPRING_BOUNCY, delay: 0.06 }}>
            <IconButton onClick={() => go("notifications")} badge={unreadCount > 0 ? String(unreadCount) : undefined} aria-label="Notifications"><Bell size={17} className="text-[#1E1B4B]" /></IconButton>
          </motion.div>
          <motion.div initial={wiggleIn.initial} animate={wiggleIn.animate} transition={{ ...SPRING_BOUNCY, delay: 0.12 }}>
            <CartIconButton count={cartCount} onClick={() => go("cart")} />
          </motion.div>
        </div>

        <AnimatePresence>
          {menuOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: DURATION.fast }}
                className="fixed inset-0 z-30"
                onClick={() => setMenuOpen(false)}
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.94, y: -8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: -8 }}
                transition={SPRING_SNAPPY}
                style={{ transformOrigin: "top left" }}
                className="absolute top-14 left-0 z-40 bg-white rounded-[20px] shadow-xl shadow-[#4C1D95]/15 border border-[#ECE9F7] p-2 w-56"
              >
                <motion.div initial="hidden" animate="visible" variants={STAGGER_CONTAINER}>
                  {MENU_LINKS.map((m) => (
                    <motion.button
                      key={m.screen}
                      variants={STAGGER_ITEM}
                      onClick={() => { setMenuOpen(false); go(m.screen); }}
                      whileTap={{ scale: 0.97 }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13px] text-[#1E1B4B] font-medium hover:bg-[#F5F2FC] text-left"
                    >
                      <m.icon size={15} className="text-[#7C3AED]" /> {m.label}
                    </motion.button>
                  ))}
                </motion.div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>

      {/* search */}
      <div className="flex items-center gap-2 bg-white rounded-full pl-4 pr-1.5 py-1.5 shadow-md shadow-[#4C1D95]/10 mb-5">
        <Search size={17} className="text-[#8A8372]" />
        <button onClick={() => go("browse")} className="flex-1 text-left text-[13px] text-[#8A8372] py-1.5">what are you looking for?</button>
        <button onClick={() => go("browse")} aria-label="Search and filter" className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}>
          <SlidersHorizontal size={14} className="text-white" />
        </button>
      </div>

      {!myLocation && !bannerDismissed && locationStatus !== "denied" && locationStatus !== "unsupported" && (
        <div className="flex items-center gap-3 bg-[#F5F2FC] border border-[#ECE9F7] rounded-[16px] px-4 py-3 mb-5">
          <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center shrink-0">
            <MapPin size={15} className="text-[#7C3AED]" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[12px] font-semibold text-[#1E1B4B]">See what's near you</p>
            <p className="text-[10.5px] text-[#6B6483]">Turn on location to sort listings and sellers by distance.</p>
          </div>
          <button
            onClick={onEnableLocation}
            disabled={locationStatus === "requesting"}
            className={`text-[11.5px] font-semibold text-white px-3 py-1.5 rounded-full shrink-0 ${locationStatus === "requesting" ? "opacity-60" : ""}`}
            style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
          >
            {locationStatus === "requesting" ? "…" : "Allow"}
          </button>
          <button onClick={() => setBannerDismissed(true)} aria-label="Dismiss" className="shrink-0">
            <X size={14} className="text-[#8A8372]" />
          </button>
        </div>
      )}

      {/* A guest never has to see this to use the app — browsing, search,
          product pages, and cart all work with no account (see App.jsx's
          requireAuth, which only ever opens on an actual gated action). This
          is purely a soft, dismissible nudge, not a second gate. */}
      {!role && !signinNudgeDismissed && (
        <div className="flex items-center gap-3 bg-[#F5F2FC] border border-[#ECE9F7] rounded-[16px] px-4 py-3 mb-5">
          <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center shrink-0">
            <UserRound size={15} className="text-[#7C3AED]" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[12px] font-semibold text-[#1E1B4B]">Sign in for the full experience</p>
            <p className="text-[10.5px] text-[#6B6483]">Save items, track orders, and message sellers faster.</p>
          </div>
          <button
            onClick={() => onRequireAuth?.()}
            className="text-[11.5px] font-semibold text-white px-3 py-1.5 rounded-full shrink-0"
            style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
          >
            Sign in
          </button>
          <button onClick={dismissSigninNudge} aria-label="Dismiss" className="shrink-0">
            <X size={14} className="text-[#8A8372]" />
          </button>
        </div>
      )}

      {(activeOrder || requestWithOffers) && (
        <div className="space-y-2 mb-6">
          {activeOrder && (
            <button
              onClick={() => go("account")}
              className="w-full flex items-center gap-3 bg-white border border-[#ECE9F7] rounded-[16px] px-4 py-3 text-left shadow-sm shadow-[#4C1D95]/5"
            >
              <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}>
                <Truck size={15} className="text-white" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[12px] font-semibold text-[#1E1B4B] truncate">Order from {activeOrder.seller}</p>
                <p className="text-[10.5px] text-[#6B6483]">{activeOrder.status}</p>
              </div>
              <ChevronRight size={16} className="text-[#7C3AED] shrink-0" />
            </button>
          )}
          {requestWithOffers && (
            <button
              onClick={() => go("myRequests")}
              className="w-full flex items-center gap-3 bg-white border border-[#ECE9F7] rounded-[16px] px-4 py-3 text-left shadow-sm shadow-[#4C1D95]/5"
            >
              <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 bg-[#F5F2FC]">
                <Tag size={15} className="text-[#7C3AED]" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[12px] font-semibold text-[#1E1B4B] truncate">{requestWithOffers.title}</p>
                <p className="text-[10.5px] text-[#6B6483]">
                  {requestWithOffers.offers.length} offer{requestWithOffers.offers.length === 1 ? "" : "s"} waiting for you
                </p>
              </div>
              <ChevronRight size={16} className="text-[#7C3AED] shrink-0" />
            </button>
          )}
        </div>
      )}

      {/* promo carousel — FindIt's own slides (BANNERS) always first, any
          paid campaigns appended after; see the `slides` note above. */}
      <div
        // A real <button> isn't possible here — the pagination dots below
        // are themselves real <button> elements, and a button can't nest
        // inside another button (invalid HTML, breaks their own click
        // handling). role="button" + tabIndex + onKeyDown gets this the
        // same keyboard/screen-reader reachability as every other tappable
        // card in this app (the product grid below is real <motion.button>
        // elements) without that conflict.
        role="button"
        tabIndex={0}
        aria-label={activeSlide.kind === "campaign" ? `${activeSlide.campaign.ctaLabel}: ${activeSlide.campaign.headline}` : activeSlide.cta}
        onKeyDown={(e) => {
          // Only when the card itself is focused — the pagination dots
          // below are real buttons too, and their own Enter/Space press
          // dispatches a "keydown" that bubbles up here regardless of the
          // stopPropagation their click handler already does (that stops
          // the separate click event, not this one). Without this guard,
          // activating a dot by keyboard would ALSO fire this card's own
          // tap action.
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleSlideTap(activeSlide);
          }
        }}
        className="rounded-[20px] relative overflow-hidden text-white mb-6 cursor-pointer"
        style={{
          // A campaign slide gets a solid fallback too (the same navy as
          // its text panel, so it blends in) — not left undefined like
          // before, which meant a photo that fails to load (a deleted
          // storage file, a network hiccup) left this card blank behind
          // the text instead of just quietly showing no photo.
          background: activeSlide.kind === "static" ? "linear-gradient(135deg,#7C3AED 0%,#5B21B6 60%,#3B1874 100%)" : "#1E1B4B",
          // A FIXED height, not minHeight — the card used to grow taller
          // for a campaign slide (longer seller-written headline/body)
          // than for FindIt's own short static banners, so the whole
          // carousel visibly resized every time it auto-advanced between
          // them. Every slide now renders at this exact size regardless of
          // its own content length; the content overlay below clips its
          // own text rather than ever pushing this box taller. 280, not
          // 210 — 210 wasn't tall enough to actually fit a real campaign's
          // badge row + a two-line headline + its body before the clamp
          // below cut it off, confirmed by a live screenshot where the
          // headline itself was already being clipped mid-word.
          height: 280,
        }}
        onClick={() => handleSlideTap(activeSlide)}
      >
        {activeSlide.kind === "campaign" && (
          // A real <Image>, not a CSS background: url() — every other photo
          // in this app (ArtBlock, product/seller images) already renders
          // this way, through next/image's own optimizer; a raw CSS
          // background-image on an inline style is the one place that
          // wasn't, and is also the one place a Sponsored slide's banner
          // silently failed to show in production. `fill` makes it cover
          // this card's own fixed height completely on its own — no scrim
          // sits over it; only the text block below sits on its own solid
          // panel, layered on top of the photo as an overlay rather than
          // pushing the card's size around.
          <NextImage
            src={activeCampaignProduct?.imageUrl || activeSlide.campaign.imageUrl}
            alt=""
            fill
            sizes="(max-width: 640px) 100vw, 400px"
            className="object-cover"
          />
        )}
        {activeSlide.kind === "static" && (
          <>
            <motion.div {...floatLoop(14, 4)} className="absolute -right-8 -bottom-10 w-40 h-40 rounded-full bg-white/10" />
            <motion.div {...floatLoop(10, 3)} className="absolute right-10 top-4 w-16 h-16 rounded-full bg-[#F59E0B]/25" />
          </>
        )}

        {/* Everything below is an overlay pinned to this card's fixed
            height (flex column, top text block + bottom CTA row) — never
            part of the document flow that could grow the card itself. */}
        <div className="absolute inset-0 p-6 flex flex-col">
          {/* justify-center — this area got taller (280px card) to fit a
              real campaign's badge/headline/body comfortably, but FindIt's
              own static banners (a short two-line title, nothing else)
              don't need that much room; without this their text sat
              pinned to the top with a large, unbalanced gap before the CTA
              row below. Centering keeps both short and long content
              looking intentional at this card's fixed height. */}
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col justify-center">
            <AnimatePresence mode="wait">
              <motion.div
                key={banner}
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -24 }}
                transition={SPRING_BOUNCY}
                // A campaign's text sits on its own solid panel, not a scrim
                // over the whole card — that's what guarantees the photo
                // itself stays fully visible everywhere outside this box,
                // instead of depending on tuning a gradient against a photo
                // whose brightness this code can't know ahead of time.
                // overflow-hidden here too: an unusually long seller-written
                // headline/body clips inside this panel's own rounded
                // corners rather than spilling past the fixed card height.
                className={activeSlide.kind === "campaign" ? "bg-[#1E1B4B]/85 backdrop-blur-sm rounded-2xl px-4 py-3.5 inline-block max-w-[78%] max-h-full overflow-hidden relative" : undefined}
              >
                {/* A campaign is always explicitly labeled "Sponsored" —
                    never the app's own purple pill BANNERS uses, so a buyer
                    can tell paid placement apart from FindIt's own features
                    at a glance. */}
                <div className="flex items-center gap-2 mb-3">
                  <span
                    className={`inline-block text-[10px] font-semibold px-3 py-1.5 rounded-full relative ${
                      activeSlide.kind === "campaign" ? "bg-[#F59E0B] text-[#1E1B4B]" : "bg-white/15 backdrop-blur"
                    }`}
                  >
                    {activeSlide.kind === "campaign" ? "Sponsored" : activeSlide.tag}
                  </span>
                  {activeSlide.kind === "campaign" && activeCampaignRating != null && (
                    <span
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-white/90 relative"
                      style={{ textShadow: "0 1px 4px rgba(0,0,0,0.5)" }}
                    >
                      <Star size={11} className="fill-[#F59E0B] text-[#F59E0B]" /> {activeCampaignRating}
                    </span>
                  )}
                </div>
                <h2
                  // break-words — a seller's headline is free-typed, up to
                  // 60 characters (see validateAdCampaignInput); one long
                  // unbroken word (no spaces) would otherwise overflow this
                  // panel sideways and get clipped mid-word instead of
                  // wrapping, since nothing forces a break by default.
                  className="text-[24px] font-bold leading-[1.15] mb-2 whitespace-pre-line break-words relative"
                  style={{
                    fontFamily: "var(--font-fraunces), Fraunces, serif",
                    textShadow: activeSlide.kind === "campaign" ? "0 1px 8px rgba(0,0,0,0.75), 0 1px 2px rgba(0,0,0,0.9)" : undefined,
                  }}
                >
                  {activeSlide.kind === "campaign" ? activeSlide.campaign.headline : activeSlide.title}
                </h2>
                {activeSlide.kind === "campaign" && (
                  <p
                    // No max-w here — the panel wrapping this text
                    // (max-w-[78%] of the card) already constrains it.
                    // break-words for the same reason as the headline above
                    // — up to 140 free-typed characters (validateAdCampaignInput).
                    className="text-[12.5px] text-white/85 leading-snug mb-4 relative break-words"
                    style={{ textShadow: "0 1px 6px rgba(0,0,0,0.75), 0 1px 2px rgba(0,0,0,0.9)" }}
                  >
                    {activeSlide.campaign.body}
                  </p>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="shrink-0 flex items-end justify-between mt-2">
            {/* max-w + min-w-0 + the inner truncate — a seller's own CTA
                label is free-typed up to 24 characters (validateAdCampaignInput);
                without a cap here, an unusually wide one could push the
                pagination dots off this row instead of just ellipsizing. */}
            <motion.span whileTap={{ scale: 0.94 }} transition={SPRING_BOUNCY} className="inline-flex items-center gap-2 bg-[#1E1B4B] text-white text-[12px] font-semibold pl-4 pr-1.5 py-1.5 rounded-full relative max-w-[70%] min-w-0">
              <span className="truncate">{activeSlide.kind === "campaign" ? activeSlide.campaign.ctaLabel : activeSlide.cta}</span>
              <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center shrink-0">
                <ArrowRight size={12} className="text-[#1E1B4B] -rotate-45" />
              </span>
            </motion.span>
            {slides.length > 1 && (
              <div className="flex gap-1.5">
                {slides.map((_, i) => (
                  <button
                    key={i}
                    onClick={(e) => { e.stopPropagation(); setBanner(i); }}
                    aria-label={`Show promo ${i + 1} of ${slides.length}`}
                    aria-current={i === banner}
                    className={`h-1.5 rounded-full transition-all ${i === banner ? "w-5 bg-white" : "w-1.5 bg-white/40"}`}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* categories */}
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[15px] font-bold text-[#1E1B4B]">Categories</h2>
        <button onClick={() => go("browse")} className="text-[12px] text-[#7C3AED] font-medium">See all</button>
      </div>
      <div className="flex gap-3 overflow-x-auto pb-1 mb-7 -mx-5 px-5" style={{ scrollbarWidth: "none" }}>
        {Object.entries(GROUPS).slice(0, 8).map(([k, g], i) => (
          <motion.button
            key={k}
            onClick={() => go("browse", k)}
            initial={{ opacity: 0, scale: 0.6, rotate: -10 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            transition={{ ...SPRING_BOUNCY, delay: i * 0.04 }}
            whileTap={{ scale: 0.88, rotate: -6 }}
            className="flex flex-col items-center gap-2 shrink-0 w-[76px]"
          >
            <div className="w-[68px] h-[68px] rounded-2xl flex items-center justify-center" style={{ background: "linear-gradient(135deg,#F0EAFC,#E4D9FA)" }}>
              <g.icon size={24} className="text-[#7C3AED]" strokeWidth={1.6} />
            </div>
            <span className="text-[10.5px] text-[#1E1B4B] font-medium text-center leading-tight line-clamp-2">{g.label}</span>
          </motion.button>
        ))}
      </div>

      {/* product grid */}
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[15px] font-bold text-[#1E1B4B]">{myLocation ? "Near you" : "New Listings"}</h2>
        <button onClick={() => go("browse")} className="text-[12px] text-[#7C3AED] font-medium">See all</button>
      </div>
      <motion.div
        className="grid grid-cols-2 gap-x-3 gap-y-5 mb-7"
        initial="hidden"
        animate="visible"
        variants={BOUNCE_CONTAINER}
      >
        {trending.map((p, i) => (
          <motion.div key={p.id} variants={BOUNCE_ITEM} className="relative text-left">
            <motion.button
              onClick={() => openProduct(p)}
              whileTap={{ scale: 0.94, rotate: i % 2 === 0 ? -2 : 2 }}
              transition={SPRING_BOUNCY}
              className="block w-full text-left"
              aria-label={`View ${p.name}`}
            >
              <div className="relative rounded-[20px] overflow-hidden mb-2">
                <ArtBlock icon={categoryGroup(p.category).icon} art={p.art} imageUrl={p.imageUrl} className="h-32 w-full" />
              </div>
              <p className="text-[12px] font-medium text-[#1E1B4B] leading-tight line-clamp-1 mb-0.5">{p.name}</p>
              <p className="text-[13px] font-bold text-[#1E1B4B]">{naira(p.price)}</p>
            </motion.button>
            <FavoriteButton
              saved={savedIds.includes(p.id)}
              onToggle={(e) => { e.stopPropagation(); onToggleSaved(p.id); }}
              className="absolute top-2 right-2 w-8 h-8 rounded-full bg-white/90 flex items-center justify-center"
            />
          </motion.div>
        ))}
        {trending.length === 0 && (
          <p className="col-span-2 text-center text-[13px] text-[#6B6483] py-8">
            No listings yet — be the first to sell on FindIt, or request an item to get the ball rolling.
          </p>
        )}
      </motion.div>

      {saved.length > 0 && (
        <motion.div {...revealOnView}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[15px] font-bold text-[#1E1B4B]">Saved for you</h2>
            <button onClick={() => go("account")} className="text-[12px] text-[#7C3AED] font-medium">See all</button>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1 mb-7 -mx-5 px-5" style={{ scrollbarWidth: "none" }}>
            {saved.map((p) => (
              <motion.button key={p.id} onClick={() => openProduct(p)} whileTap={{ scale: 0.96 }} transition={SPRING_SNAPPY} className="text-left shrink-0 w-[120px]" aria-label={`View ${p.name}`}>
                <div className="relative rounded-[16px] overflow-hidden mb-2">
                  <ArtBlock icon={categoryGroup(p.category).icon} art={p.art} imageUrl={p.imageUrl} className="h-24 w-full" />
                </div>
                <p className="text-[11.5px] font-medium text-[#1E1B4B] leading-tight line-clamp-1 mb-0.5">{p.name}</p>
                <p className="text-[12.5px] font-bold text-[#1E1B4B]">{naira(p.price)}</p>
              </motion.button>
            ))}
          </div>
        </motion.div>
      )}

      <motion.button {...revealOnView} onClick={() => go("browse")} className="w-full rounded-[20px] p-4 flex items-center justify-between text-left border border-[#ECE9F7] bg-white mb-3">
        <div>
          <p className="text-[13px] font-semibold text-[#1E1B4B]">See the full catalogue</p>
          <p className="text-[11px] text-[#6B6483]">All {products.length} products across {Object.keys(GROUPS).length} categories</p>
        </div>
        <ChevronRight size={18} className="text-[#7C3AED]" />
      </motion.button>

      {/* A buyer used to have to open "Browse sellers" first and search a
          second time inside it — go("sellers", query) below sends the term
          typed here straight into SellerDirectory's own results (see its
          initialQuery prop), so this one field actually finds a store. */}
      <motion.form
        {...revealOnView}
        onSubmit={(e) => {
          e.preventDefault();
          go("sellers", sellerSearch.trim());
        }}
        className="w-full rounded-[20px] p-4 border border-[#ECE9F7] bg-white mb-7"
      >
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="text-[13px] font-semibold text-[#1E1B4B]">Search stores</p>
            <p className="text-[11px] text-[#6B6483]">Every approved seller on FindIt, not just their listings</p>
          </div>
          <button type="button" onClick={() => go("sellers")} aria-label="Browse all sellers" className="shrink-0">
            <ChevronRight size={18} className="text-[#7C3AED]" />
          </button>
        </div>
        <div className="flex items-center gap-2 bg-[#F5F2FC] rounded-full px-3.5 py-2">
          <Store size={15} className="text-[#7C3AED] shrink-0" />
          <input
            value={sellerSearch}
            onChange={(e) => setSellerSearch(e.target.value)}
            placeholder="Search a seller's store…"
            className="flex-1 min-w-0 text-[13px] outline-none bg-transparent text-[#1E1B4B] placeholder:text-[#8A8372]"
          />
          <button
            type="submit"
            aria-label="Search sellers"
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
            style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
          >
            <Search size={13} className="text-white" />
          </button>
        </div>
      </motion.form>

      <h2 className="text-[15px] font-bold mb-4 text-[#1E1B4B]">How FindIt works</h2>
      <motion.div
        className="space-y-3"
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, margin: "-60px" }}
        variants={STAGGER_CONTAINER}
      >
        {[
          ["Tell FindIt what you need", MessageCircle],
          ["We search trusted sellers", Search],
          ["Compare offers & pay safely", ShieldCheck],
          ["Receive it, confirm delivery", Truck],
        ].map(([label, Icon], i) => (
          <motion.div key={i} variants={STAGGER_ITEM} className="flex items-center gap-3 bg-white border border-[#ECE9F7] rounded-[20px] p-3 shadow-sm shadow-[#4C1D95]/5">
            <motion.div
              animate={{ y: [0, -4, 0] }}
              transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut", delay: i * 0.25 }}
              className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
              style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
            >
              <Icon size={15} className="text-white" />
            </motion.div>
            <p className="text-[13px] text-[#1E1B4B]">{label}</p>
          </motion.div>
        ))}
      </motion.div>
    </div>
  );
}
