"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Home as HomeIcon, Store, PackageSearch, LayoutDashboard, ShieldCheck, User, ChevronLeft,
} from "lucide-react";
import { Logo, Wordmark, RoleGate } from "./shared";
import { IconButton } from "./sharedMotion";
import { api, setAdminLockedHandler } from "./api";
import { hideNativeSplash, onNativeBack, followOpenedLinks } from "./nativeApp";
import { readSnapshot, saveSnapshot } from "./snapshot";
import { RatePrompt, UpdateBanner, shouldAskForRating } from "./AppPrompts";
import { handleNotificationTaps } from "./push";
import { DURATION, EASE } from "./motion";
import { getStoredLocation, requestBrowserLocation } from "./location";
import { storePendingReferralCode } from "./referral";
import { getStoredCart, storeCart } from "./cart";
import { applyCategoryOverrides } from "./data";
import Home from "./Home";
import Browse from "./Browse";
import ProductDetail from "./ProductDetail";

// Screens most people don't open on a visit load only when they're opened (next/dynamic), so the
// first load is just Home, Browse and item pages. A short skeleton shows on the very first open of
// each; after that it's cached. Admin, the seller dashboard and checkout alone were most of the
// code every buyer used to download up front.
const ScreenLoading = () => (
  <div className="px-5 pt-6 space-y-3" aria-busy="true" aria-label="Loading">
    <div className="h-5 w-40 rounded-lg bg-[#ECE9F7] animate-pulse" />
    <div className="h-24 rounded-2xl bg-[#F1EEFA] animate-pulse" />
    <div className="h-24 rounded-2xl bg-[#F1EEFA] animate-pulse" />
  </div>
);
const lazyScreen = (load) => dynamic(load, { ssr: false, loading: ScreenLoading });
const RequestForm = lazyScreen(() => import("./RequestForm"));
const SellerDashboard = lazyScreen(() => import("./SellerDashboard"));
const StorePlans = lazyScreen(() => import("./StorePlans"));
const FindItPro = lazyScreen(() => import("./FindItPro"));
const SellerOnboarding = lazyScreen(() => import("./SellerOnboarding"));
const AdminQueue = lazyScreen(() => import("./AdminQueue"));
const AdminLogin = lazyScreen(() => import("./AdminLogin"));
const BecomeSeller = lazyScreen(() => import("./BecomeSeller"));
const Profile = lazyScreen(() => import("./Profile"));
const AccountDetails = lazyScreen(() => import("./AccountDetails"));
const NotificationPreferences = lazyScreen(() => import("./NotificationPreferences"));
const HelpSupport = lazyScreen(() => import("./HelpSupport"));
const About = lazyScreen(() => import("./About"));
const Account = lazyScreen(() => import("./Account"));
const Notifications = lazyScreen(() => import("./Notifications"));
const Checkout = lazyScreen(() => import("./Checkout"));
const Cart = lazyScreen(() => import("./Cart"));
const Messages = lazyScreen(() => import("./Messages"));
const Thread = lazyScreen(() => import("./Thread"));
const SellerProfile = lazyScreen(() => import("./SellerProfile"));
const SellerDirectory = lazyScreen(() => import("./SellerDirectory"));
const MyRequests = lazyScreen(() => import("./MyRequests"));
const Referrals = lazyScreen(() => import("./Referrals"));

function tabsFor(role) {
  const middle =
    role === "admin"
      ? { key: "admin", label: "Admin", icon: ShieldCheck }
      : { key: "seller", label: role === "seller" ? "Dashboard" : "Sell", icon: LayoutDashboard };
  return [
    { key: "home", label: "Home", icon: HomeIcon },
    { key: "sellers", label: "Stores", icon: Store },
    { key: "request", label: "Request", icon: PackageSearch },
    middle,
    { key: "profile", label: "Profile", icon: User },
  ];
}

export default function MainApp({ user, onLogout, onRequireAuth, showToast, onUserUpdate, preloadedMainData }) {
  const isSeller = user?.role === "seller";
  const isAdmin = user?.role === "admin";
  const TABS = tabsFor(user?.role);

  const [screen, setScreen] = useState("home");
  const [browseGroup, setBrowseGroup] = useState("all");
  const [sellerQuery, setSellerQuery] = useState("");
  const [product, setProduct] = useState(null);
  const [ratePromptOpen, setRatePromptOpen] = useState(false);
  // The seller storefront being viewed. `key` is what the profile was opened
  // by (a seller id where the listing has one, otherwise the business name);
  // `profile` is what the server returned for it. The screen renders from the
  // server's public DTO, never from the local products array — see
  // SellerProfile.jsx for why that mattered.
  const [viewedSeller, setViewedSeller] = useState(null);
  const [viewedSellerProfile, setViewedSellerProfile] = useState(null);
  const [viewedSellerLoading, setViewedSellerLoading] = useState(false);
  const [viewedSellerError, setViewedSellerError] = useState(null);
  const [checkoutOrder, setCheckoutOrder] = useState(null);
  // Lives on this device only (see cart.js) — loaded from localStorage once
  // the component has mounted (line below, not in this initializer, so the
  // very first render matches server output and there's no hydration
  // mismatch), then kept in sync with it on every change.
  const [cart, setCart] = useState([]);
  const [checkingOutCart, setCheckingOutCart] = useState(false);

  const [loaded, setLoaded] = useState(false);
  // In the Android app, the launch screen stays up until this first load is
  // done, so the app opens straight onto FindIt (see nativeApp.js).
  useEffect(() => {
    if (loaded) hideNativeSplash();
  }, [loaded]);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [sellers, setSellers] = useState([]);
  const [requests, setRequests] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [activeThread, setActiveThread] = useState(null);
  const [threadMessages, setThreadMessages] = useState([]);
  const [threadLoading, setThreadLoading] = useState(false);
  // Bumped on every open/back so a slow getMessages response from a thread
  // the buyer already left can't land late and overwrite whatever they
  // opened next (or resurrect the thread after they went back).
  const threadRequestRef = useRef(0);
  // Same race guard as threadRequestRef, for the ticket overlay below.
  const ticketRequestRef = useRef(0);
  // Real in-app support tickets (lib/support.ts) — see HelpSupport.jsx.
  // Reuses <Thread> for the ticket conversation itself: a ticket message's
  // `isAdmin` maps to the same `mine` field Thread already renders around.
  const [tickets, setTickets] = useState([]);
  const [activeTicket, setActiveTicket] = useState(null);
  const [ticketMessages, setTicketMessages] = useState([]);
  const [ticketLoading, setTicketLoading] = useState(false);
  const [savedIds, setSavedIds] = useState([]);
  const [myRequests, setMyRequests] = useState([]);
  const [adminActions, setAdminActions] = useState([]);
  const [otpStats, setOtpStats] = useState(null);
  const [adminOverview, setAdminOverview] = useState(null);
  const [reportedOrders, setReportedOrders] = useState([]);
  const [sellerVerifications, setSellerVerifications] = useState([]);
  // Distinct from "no submissions" on purpose — same reasoning as
  // AlertsAdmin's own `failed` state: a failed fetch used to be
  // indistinguishable from a genuinely empty queue, so a real backend
  // error read as "nothing waiting on review" instead of a problem an
  // admin needed to retry.
  const [sellerVerificationsFailed, setSellerVerificationsFailed] = useState(false);
  // How many items are in the admin Alert Center right now — shown as a nav
  // badge (see the bottom nav below) so an admin sees something needs
  // attention without having to open the Admin tab and click into Alerts.
  const [adminAlertCount, setAdminAlertCount] = useState(0);

  // Does this session currently hold a staff unlock? Being an admin is not
  // enough — the Admin Queue needs a second sign-in that ages out (see
  // AdminLogin.jsx and lib/adminRoles.ts#requireAdmin). This flag only
  // decides which screen to show; the server checks the real unlock on every
  // admin call, so a tampered client gains nothing here.
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [mySellerStatus, setMySellerStatus] = useState(null); // pending | approved | rejected | null
  // This account's own sellers.id | null — the unambiguous key SellerDashboard
  // needs to tell "my listings/orders" apart from a same-named seller's, since
  // business_name has no uniqueness constraint. See GET /api/sellers/me.
  const [mySellerId, setMySellerId] = useState(null);
  // { subscription, plan, usage: { activeProducts, label }, plans } | null —
  // see GET /api/sellers/me/subscription. null until the first fetch, or
  // permanently for any account that's never been a seller.
  const [storePlan, setStorePlan] = useState(null);
  const [changingPlan, setChangingPlan] = useState(false);
  // { subscription, plan, plans } | null — see GET /api/me/subscription.
  // Account-wide (buyer or seller), unlike storePlan above which only
  // exists for sellers.
  const [findItPro, setFindItPro] = useState(null);
  const [changingFindItPro, setChangingFindItPro] = useState(false);
  // Real, spendable FindIt referral credit (naira) — see lib/referrals.ts.
  // Refreshed below alongside the user's other account-scoped data.
  const [availableCredit, setAvailableCredit] = useState(0);
  // { logoUrl, bannerUrl } | null — real backing for the plan's
  // "customization" benefit; see PATCH /api/sellers/me/branding.
  const [storeBranding, setStoreBranding] = useState(null);
  const [savingBranding, setSavingBranding] = useState(false);
  // { status, rejectionReason, ... } | null — see GET /api/sellers/me/verification.
  // Drives the dashboard's "Complete verification" prompt; the wizard
  // itself (SellerOnboarding.jsx) fetches its own full copy when opened.
  const [verification, setVerification] = useState(null);
  const [savingDescription, setSavingDescription] = useState(false);
  // { hasAccount, bankAccountName, maskedAccountNumber } | null — real
  // payout destination; see GET /api/sellers/me/payout-account. Without
  // this on file, a delivered order's payout is recorded as
  // 'manual_required' rather than actually paid out.
  const [payoutAccount, setPayoutAccount] = useState(null);
  const [banks, setBanks] = useState([]);
  const [savingPayoutAccount, setSavingPayoutAccount] = useState(false);
  // Real, admin-editable boost pricing (lib/boosts.ts) — see
  // GET /api/boost-plans.
  const [boostPlans, setBoostPlans] = useState([]);
  // This load's one Sponsored slide for Home's promo carousel — the
  // rotation engine picks it server-side and counts a real impression on
  // each fetch, so it's deliberately a single value, not a list. Public,
  // loaded for every visitor the same way products is, not just sellers/
  // admins. See lib/adCampaigns.ts#pickAdCampaignForImpression.
  const [adCampaign, setAdCampaign] = useState(null);
  // Real, admin-editable ad campaign pricing — see GET /api/ad-campaign-plans.
  const [adCampaignPlans, setAdCampaignPlans] = useState([]);
  // This seller's own campaigns (live and past) — the Advertise card's
  // history list.
  const [myAdCampaigns, setMyAdCampaigns] = useState([]);
  const [creatingAdCampaign, setCreatingAdCampaign] = useState(false);
  // Admin moderation queue for ad campaigns + the plan-pricing editor data —
  // both only ever fetched for an admin session, same as sellers/adminActions.
  const [adminAdCampaigns, setAdminAdCampaigns] = useState([]);
  const [adminAdCampaignPlans, setAdminAdCampaignPlans] = useState([]);
  // The seller's own dedicated storefront: slug, public URL, and whether the
  // live plan publishes it. Server-decided (lib/store.ts) — this only holds
  // the answer.
  const [myStore, setMyStore] = useState(null);
  const [claimingStore, setClaimingStore] = useState(false);
  // Verified transaction records this person is a party to, as buyer or
  // seller. Created server-side at completion; the UI only reflects what
  // exists, never asserts a record from an order's status.
  const [transactionRecords, setTransactionRecords] = useState([]);

  // Real device/account location — set only once the user explicitly grants
  // browser geolocation permission (see ./location.js). Never defaulted to
  // any city. Used to sort listings/requests by real distance; the app
  // falls back to today's recency order whenever this is null.
  const [myLocation, setMyLocation] = useState(null); // { lat, lng } | null
  const [locationStatus, setLocationStatus] = useState("idle"); // idle | requesting | granted | denied | unavailable | unsupported

  useEffect(() => {
    if (user?.lat != null && user?.lng != null) {
      setMyLocation({ lat: user.lat, lng: user.lng });
      setLocationStatus("granted");
      return;
    }
    const stored = getStoredLocation(user?.id);
    if (stored) {
      setMyLocation({ lat: stored.lat, lng: stored.lng });
      setLocationStatus("granted");
    }
  }, [user?.id]);

  const handleEnableLocation = async () => {
    setLocationStatus("requesting");
    try {
      const loc = await requestBrowserLocation(user?.id);
      setMyLocation(loc);
      setLocationStatus("granted");
      if (user) {
        api.updateMyLocation(loc.lat, loc.lng).catch(() => {});
      }
    } catch (err) {
      const reason = ["denied", "unsupported"].includes(err.message) ? err.message : "unavailable";
      setLocationStatus(reason);
      showToast(
        reason === "denied"
          ? "Location access was denied — you can still browse everything, just not sorted by distance."
          : "Couldn't get your location right now — try again later.",
        "error"
      );
    }
  };

  // Loaded once, client-side only — the initializer above intentionally
  // doesn't read localStorage directly, so the very first render matches
  // what the server would have produced and there's no hydration mismatch.
  // Scoped to this user's id (see cart.js) — MainApp mounts fresh on every
  // login, so `[]` deps is fine here, but the cart itself must not be
  // whichever account was last signed in on this device.
  useEffect(() => {
    setCart(getStoredCart(user?.id));
  }, []);

  useEffect(() => {
    storeCart(user?.id, cart);
  }, [cart]);

  // Pulled out so the Verification tab's own "Try again" button can re-run
  // exactly this fetch, not just the bootstrap effect below that calls it
  // once on mount.
  const loadSellerVerifications = () => {
    setSellerVerificationsFailed(false);
    api.getSellerVerifications().then(setSellerVerifications).catch(() => setSellerVerificationsFailed(true));
  };

  useEffect(() => {
    // Real, admin-editable categories (lib/categoryCatalog.ts) — fetched
    // once here (works for a signed-out guest browsing Home too) and
    // applied on top of the static default GROUPS already has, so an
    // admin's rename/deactivate shows up without a deploy. See
    // applyCategoryOverrides in ./data for why this isn't setState.
    api.getCategories().then(applyCategoryOverrides).catch(() => {});

    // This load's Sponsored slide for Home's promo carousel — same "works
    // for a signed-out guest too" reasoning as getCategories above, kept
    // out of the preloadedMainData bundle so a slow or failed campaign
    // fetch can never hold up (or take down) products/orders. The pick
    // itself (and its impression count) happens server-side on this call.
    api.getActiveAdCampaign().then(setAdCampaign).catch(() => {});

    // App.jsx starts this same fetch as soon as the session check resolves
    // — overlapping it with the splash screen's own display time instead of
    // only starting once MainApp mounts (i.e. after the splash has already
    // finished). Without preloadedMainData, this "Loading FindIt…" screen
    // below was stacked sequentially after the splash on every refresh
    // instead of overlapping it, most noticeable on a slower connection.
    // Falls back to firing fresh requests when there's nothing preloaded —
    // a brand-new login doesn't go through that session-check path at all,
    // and neither does a guest (App.jsx never preloads for one — there's no
    // account yet to preload orders/notifications for). getOrders and
    // getNotifications both 401 for a guest; Promise.all rejects the WHOLE
    // bundle the instant any one of its promises does, which used to mean
    // a guest's listings silently failed to load too, discarding the
    // already-successful getProducts() result right along with them — the
    // one thing every guest actually needs on first paint. Each is now
    // caught independently and defaults to [] rather than ever taking
    // products down with it.
    // Open instantly: show what this phone saw last time (snapshot.js) while the fresh load runs.
    const snap = readSnapshot(user?.id);
    if (snap) {
      setProducts(snap.products);
      setOrders(snap.orders);
      setNotifications(snap.notifications);
      setLoaded(true);
    }

    const mainData =
      preloadedMainData ??
      Promise.all([
        api.getProducts(),
        user ? api.getOrders().catch(() => []) : Promise.resolve([]),
        user ? api.getNotifications().catch(() => []) : Promise.resolve([]),
      ]);
    mainData
      .then(([p, o, n]) => {
        setProducts(p);
        setOrders(o);
        setNotifications(n);
        saveSnapshot(user?.id, { products: p, orders: o, notifications: n });
      })
      .finally(() => setLoaded(true));

    // These two are role-gated server-side; only fetch them for roles that
    // can actually see the screens they back, so a buyer/guest doesn't spend
    // a request hitting a 403 it can't do anything with.
    if (isSeller || isAdmin) {
      api.getOpenRequests().then(setRequests).catch(() => {});
    }
    if (isSeller) {
      api.getMySellerStatus().then(setMySellerStatus).catch(() => {});
      api.getMySellerId().then(setMySellerId).catch(() => {});
      api.getMyStorePlan().then(setStorePlan).catch(() => {});
      api.getMyStoreBranding().then(setStoreBranding).catch(() => {});
      api.getMyVerification().then(setVerification).catch(() => {});
      api.getPayoutAccount().then(setPayoutAccount).catch(() => {});
      api.getBoostPlans().then(setBoostPlans).catch(() => {});
      api.getBanks().then((r) => setBanks(r.banks || [])).catch(() => {});
      api.getAdCampaignPlans().then(setAdCampaignPlans).catch(() => {});
      api.getMyAdCampaigns().then(setMyAdCampaigns).catch(() => {});
    }
    if (isAdmin) {
      api.getSellers().then(setSellers).catch(() => {});
      api.getAdminActions().then(setAdminActions).catch(() => {});
      api.getOtpStats().then(setOtpStats).catch(() => {});
      api.getReportedOrders().then(setReportedOrders).catch(() => {});
      loadSellerVerifications();
      api.getAdminOverview().then(setAdminOverview).catch(() => {});
      api.getAdminAlerts().then((alerts) => setAdminAlertCount(alerts.length)).catch(() => {});
      api.getAdminAdCampaigns().then(setAdminAdCampaigns).catch(() => {});
      api.getAdminAdCampaignPlans().then(setAdminAdCampaignPlans).catch(() => {});
    }
    if (user) {
      api.getFindItPro().then(setFindItPro).catch(() => {});
      api.getSavedIds().then(setSavedIds).catch(() => {});
      api.getReferralDashboard().then((d) => setAvailableCredit(d.availableCredit)).catch(() => {});
      // Fetched here too (not just on navigating to the Messages screen) so
      // Profile's "Messages" card can show an unread count up front, the
      // same way its "Notifications" card already does — otherwise you'd
      // have to open Messages blind to find out you have unread chats.
      api.getConversations().then(setConversations).catch(() => {});
      api.getMyTickets().then(setTickets).catch(() => {});
      // Same reasoning: fetched here (not just on navigating to My requests)
      // so Home's "your activity" card can surface a waiting offer up front —
      // a buyer would otherwise only find out by opening My requests blind.
      api.getMyRequests().then(setMyRequests).catch(() => {});
    } else {
      setSavedIds([]);
    }
  }, [user?.id]);

  // Notifications otherwise only ever loaded once, in the effect above —
  // someone sitting in the app never saw a new order/reply/resolution
  // arrive, no matter how long they stayed, since nothing refetched the
  // list or the bell badge. Same "no websocket, just poll" approach already
  // used for an open message thread/support ticket in this file, but slower
  // (60s, not 4s): a notification isn't as time-sensitive as a live chat,
  // and this one runs for the whole session rather than only while one
  // screen is open. Replacing state wholesale on every tick is safe because
  // handleMarkNotificationRead/handleMarkAllNotificationsRead below already
  // await the server call before touching local state — by the time a tick
  // fires, the server has long since caught up with anything the user did.
  useEffect(() => {
    if (!user) return;
    const interval = setInterval(() => {
      api.getNotifications().then(setNotifications).catch(() => {});
    }, 60000);
    return () => clearInterval(interval);
  }, [user?.id]);

  // Real back-navigation, not just "tap the logo to jump to Home": every
  // screen the user actually visited gets pushed here, so the header's back
  // arrow returns to wherever they came from — Profile -> Account details ->
  // back goes to Profile, not all the way to Home. Capped defensively so a
  // very long session doesn't grow this without bound.
  const historyRef = useRef([]);
  const MAX_HISTORY = 30;

  // The actual screen switch + its side effects — shared by both forward
  // navigation (go) and back navigation (goBack), but only `go` touches the
  // history stack. If goBack() called `go()` here instead, going back would
  // re-push the screen just left, and a second "back" tap would bounce you
  // right back to it instead of continuing further back.
  const navigateTo = (target, group) => {
    // The Admin Queue sits behind a second, explicit staff sign-in. Heading
    // there without a live unlock lands on that screen instead. This is
    // convenience, not access control — every admin route refuses a locked
    // session on its own.
    const s = target === "admin" && isAdmin && !adminUnlocked ? "adminLogin" : target;
    setScreen(s);
    if (s === "browse") setBrowseGroup(group || "all"); // always reset unless a category was explicitly passed
    if (s === "sellers") setSellerQuery(group || ""); // same convention: reset unless a search term was explicitly passed
    setProduct(null); // close any open product detail overlay when navigating
    // Clear the whole storefront overlay, not just its key — leaving the
    // fetched profile behind would flash the previous seller's store the
    // next time one is opened.
    setViewedSeller(null);
    setViewedSellerProfile(null);
    setViewedSellerError(null);
    setViewedSellerLoading(false);
    window.scrollTo?.(0, 0);
    if ((s === "seller" || s === "admin") && (isSeller || isAdmin)) {
      api.getOpenRequests().then(setRequests).catch(() => {});
    }
    if (s === "profile" && isSeller) {
      api.getMySellerStatus().then(setMySellerStatus).catch(() => {});
    }
    if ((s === "seller" || s === "storePlans") && isSeller) {
      api.getMyStorePlan().then(setStorePlan).catch(() => {});
    }
    if (s === "seller" && isSeller) {
      api.getMyStore().then(setMyStore).catch(() => {});
    }
    if (s === "account" || s === "seller") {
      api.getMyTransactionRecords().then(setTransactionRecords).catch(() => {});
    }
    if (s === "findItPro" && user) {
      api.getFindItPro().then(setFindItPro).catch(() => {});
    }
    if ((s === "seller" || s === "sellerOnboarding") && isSeller) {
      api.getMyVerification().then(setVerification).catch(() => {});
    }
    if (s === "messages" && user) {
      api.getConversations().then(setConversations).catch(() => {});
    }
    if (s === "myRequests" && user) {
      api.getMyRequests().then(setMyRequests).catch(() => {});
    }
    if (s === "notifications" && user) {
      api.getNotifications().then(setNotifications).catch(() => {});
    }
  };

  // Screens that are either meaningless with no account (nothing to show —
  // My orders, My requests, Messages, Notifications) or that unconditionally
  // read user.name/phone/role/etc with no null-guard and would throw for a
  // guest (Profile, AccountDetails, BecomeSeller, NotificationPreferences).
  // seller/sellerOnboarding/storePlans/findItPro/admin are deliberately NOT
  // here — those already render a RoleGate fallback instead of crashing,
  // so they don't need a second layer of protection.
  const AUTH_REQUIRED_SCREENS = new Set([
    "profile", "accountDetails", "becomeSeller", "notifPrefs",
    "account", "messages", "notifications", "myRequests", "request", "referrals",
  ]);

  const go = (s, group) => {
    if (!user && AUTH_REQUIRED_SCREENS.has(s)) {
      onRequireAuth?.();
      return;
    }
    if (s !== screen) {
      historyRef.current.push(screen);
      if (historyRef.current.length > MAX_HISTORY) historyRef.current.shift();
    }
    navigateTo(s, group);
  };

  const goBack = () => {
    const previous = historyRef.current.pop();
    navigateTo(previous || "home");
  };

  // The phone's back button in the Android app. FindIt switches screens without changing the page,
  // so without this Android's back would close the app. It closes an open item or shop first, then
  // walks back through the screens visited, and only leaves the app from Home. A ref keeps the
  // single listener reading the current screen.
  const nativeBackRef = useRef(null);
  nativeBackRef.current = () => {
    if (product) { setProduct(null); return true; }
    if (viewedSeller) { setViewedSeller(null); return true; }
    if (historyRef.current.length > 0 || screen !== "home") { goBack(); return true; }
    return false; // on Home with nothing to go back to: let the app close
  };
  useEffect(() => onNativeBack(() => nativeBackRef.current?.()), []);
  // FindIt links tapped elsewhere open the right page in the app.
  useEffect(() => followOpenedLinks(), []);
  // Tapping a FindIt notification in the app opens what it's about.
  useEffect(() => handleNotificationTaps(), []);

  // A ref, not state — this only needs to gate re-entrancy inside the
  // handler itself, never to trigger a render. Without it, a fast double-tap
  // on the same heart fires both toggles from the same pre-response
  // `savedIds`, so they read the same `wasSaved` and send save+unsave (or
  // unsave+save) concurrently; whichever response lands last silently wins,
  // leaving the UI out of sync with the server until the next full reload.
  const pendingSaveToggles = useRef(new Set()).current;

  const handleToggleSaved = async (productId) => {
    if (!user) {
      onRequireAuth?.();
      return;
    }
    if (pendingSaveToggles.has(productId)) return;
    pendingSaveToggles.add(productId);
    const wasSaved = savedIds.includes(productId);
    setSavedIds((ids) => (wasSaved ? ids.filter((id) => id !== productId) : [...ids, productId]));
    try {
      if (wasSaved) {
        await api.unsaveItem(productId);
      } else {
        await api.saveItem(productId);
      }
    } catch (err) {
      setSavedIds((ids) => (wasSaved ? [...ids, productId] : ids.filter((id) => id !== productId)));
      showToast(err.message || "Couldn't update your saved items — try again.", "error");
    } finally {
      pendingSaveToggles.delete(productId);
    }
  };

  // Opened with a seller id wherever the listing carries one; falls back to
  // the business name for listings created before migration 009's backfill.
  // The server refuses to guess when a name maps to two accounts, and that
  // 409 is surfaced here rather than silently showing the wrong store.
  const handleViewSeller = async (sellerKey) => {
    if (!sellerKey) return;
    setProduct(null);
    setViewedSeller(sellerKey);
    setViewedSellerProfile(null);
    setViewedSellerError(null);
    setViewedSellerLoading(true);
    try {
      setViewedSellerProfile(await api.getSellerProfile(sellerKey));
    } catch (err) {
      setViewedSellerError(err.message || "Couldn't load this store.");
    } finally {
      setViewedSellerLoading(false);
    }
  };

  const handleClaimStore = async () => {
    setClaimingStore(true);
    try {
      await api.claimMyStore();
      setMyStore(await api.getMyStore());
      showToast("Your store link is live.");
    } catch (err) {
      showToast(err.message || "Couldn't create your store link.", "error");
    } finally {
      setClaimingStore(false);
    }
  };

  const closeSellerProfile = () => {
    setViewedSeller(null);
    setViewedSellerProfile(null);
    setViewedSellerError(null);
    setViewedSellerLoading(false);
  };

  const handleOpenProductFromSeller = (p) => {
    closeSellerProfile();
    setProduct(p);
  };

  const buyNow = async (prod, qty) => {
    if (!user) {
      onRequireAuth?.();
      return;
    }
    try {
      // Only productId/qty go to the server — it looks up the real product
      // and computes price/seller itself, so nothing here is trusted as-is.
      const order = await api.createOrder({ productId: prod.id, qty });
      setOrders((os) => [order, ...os]);
      setCheckoutOrder({ order, product: prod, qty });
      go("checkout");
    } catch (err) {
      showToast(err.message || "Couldn't place that order — try again.", "error");
    }
  };

  // Thin wrapper around api.payForOrder. When credit fully covers an order
  // (result.applied === true), there's no Paystack redirect to come back
  // from — nothing else will ever refresh this order's paid status or the
  // spent balance, so this patches both directly, the same way a real
  // redirect-back would. The partial/no-credit paths are unaffected: they
  // redirect to Paystack, and the existing flow picks up from there.
  const handlePayOrder = async (orderId, applyCredit, delivery) => {
    let result;
    try {
      result = await api.payForOrder(orderId, applyCredit, delivery);
    } catch (err) {
      // The delivery choice may still have been saved (and the price
      // changed) before the payment step failed: show the order as it is now.
      refreshOrderInCheckout(orderId);
      throw err;
    }
    if (!result.applied && !result.checkoutUrl) refreshOrderInCheckout(orderId);
    if (result.applied) {
      api.getReferralDashboard().then((d) => setAvailableCredit(d.availableCredit)).catch(() => {});
      try {
        const freshOrders = await api.getOrders();
        setOrders(freshOrders);
        const freshOrder = freshOrders.find((o) => o.id === orderId);
        if (freshOrder) {
          setCheckoutOrder((co) => (co && co.order.id === orderId ? { ...co, order: freshOrder } : co));
        }
      } catch {
        // best-effort — the order IS paid server-side regardless; worst
        // case the buyer only sees the confirmation on their next visit.
      }
    }
    return result;
  };

  // Re-reads one order into My orders and the open checkout. Best-effort.
  const refreshOrderInCheckout = async (orderId) => {
    try {
      const freshOrders = await api.getOrders();
      setOrders(freshOrders);
      const freshOrder = freshOrders.find((o) => o.id === orderId);
      if (freshOrder) setCheckoutOrder((co) => (co && co.order.id === orderId ? { ...co, order: freshOrder } : co));
    } catch {
      // nothing to do: the next visit loads it fresh
    }
  };

  // Paying for an order that's already in My orders (a cart line, or an
  // accepted offer) goes through the same checkout screen as "Buy now", so
  // the buyer always chooses delivery or pickup, and gives an address,
  // before paying.
  const openCheckoutForOrder = (order) => {
    const line = order.lines?.length === 1 ? order.lines[0] : null;
    const prod = line ? products.find((p) => p.id === line.productId) || null : null;
    setCheckoutOrder({ order, product: prod, qty: line ? line.qty : null });
    go("checkout");
  };

  const handleCancelOrder = async (orderId) => {
    try {
      const order = await api.cancelOrder(orderId);
      setOrders((os) => os.map((o) => (o.id === orderId ? order : o)));
      showToast("Order cancelled.");
    } catch (err) {
      showToast(err.message || "Couldn't cancel that order — try again.", "error");
    }
  };

  const handleAddToCart = async (prod, qty) => {
    setCart((c) => {
      const existing = c.find((it) => it.productId === prod.id);
      if (existing) {
        return c.map((it) => (it.productId === prod.id ? { ...it, qty: it.qty + qty } : it));
      }
      return [...c, { productId: prod.id, qty, addedAt: Date.now() }];
    });
    showToast("Added to cart.");
  };

  const handleUpdateCartQty = (productId, qty) => {
    setCart((c) =>
      qty <= 0
        ? c.filter((it) => it.productId !== productId)
        : c.map((it) => (it.productId === productId ? { ...it, qty } : it))
    );
  };

  const handleRemoveFromCart = (productId) => {
    setCart((c) => c.filter((it) => it.productId !== productId));
  };

  // The whole cart in one call: the server makes ONE order per seller (one
  // checkout, one delivery fee each) and checks every line before creating
  // anything, so on an error the cart is left exactly as it was. One seller
  // goes straight to checkout; several are each paid from My orders.
  const handleCartCheckout = async () => {
    if (!user) {
      onRequireAuth?.();
      return;
    }
    setCheckingOutCart(true);
    try {
      const created = await api.createOrdersFromCart(cart.map((it) => ({ productId: it.productId, qty: it.qty })));
      setCart([]);
      setOrders((os) => [...created, ...os]);
      if (created.length === 1) {
        openCheckoutForOrder(created[0]);
      } else {
        showToast(`${created.length} orders placed, one per seller. Choose delivery and pay for each in My orders.`);
        go("account");
      }
    } catch (err) {
      showToast(err.message || "Couldn't complete checkout — try again.", "error");
    } finally {
      setCheckingOutCart(false);
    }
  };

  const handleReview = async (orderId, rating, comment) => {
    try {
      const order = await api.submitOrderReview(orderId, { rating, comment: comment || null });
      setOrders((os) => os.map((o) => (o.id === orderId ? order : o)));
      showToast("Review submitted — thanks for the feedback.");
    } catch (err) {
      showToast(err.message || "Couldn't submit that review — try again.", "error");
      throw err; // let Account.jsx know the submit failed so it keeps the form open
    }
  };

  const handleConfirmDelivery = async (orderId) => {
    try {
      const order = await api.confirmDelivery(orderId);
      setOrders((os) => os.map((o) => (o.id === orderId ? order : o)));
      showToast("Delivery confirmed — the payment has been released to the seller.");
      // A good moment to ask for a Play Store rating (app only, at most once a month).
      if (shouldAskForRating()) setTimeout(() => setRatePromptOpen(true), 1200);
    } catch (err) {
      showToast(err.message || "Couldn't confirm that order — try again.", "error");
      throw err;
    }
  };

  const handleReportIssue = async (orderId, note) => {
    try {
      const order = await api.reportOrderIssue(orderId, note);
      setOrders((os) => os.map((o) => (o.id === orderId ? order : o)));
      showToast("Reported — FindIt is holding your payment while we review it.");
    } catch (err) {
      showToast(err.message || "Couldn't report that problem — try again.", "error");
      throw err; // keep the form open so they can retry
    }
  };

  const handleCheckSellerIdentityStatus = () => api.getSellerIdentityReport();
  const handlePreviewSellerIdentityBackfill = () => api.runSellerIdentityBackfill(false);
  const handleApplySellerIdentityBackfill = () => api.runSellerIdentityBackfill(true);

  const handleResolveOrderIssue = async (orderId, outcome) => {
    try {
      await api.resolveOrderIssue(orderId, outcome);
      // Drop it from the queue — it's no longer an open problem.
      setReportedOrders((os) => os.filter((o) => o.id !== orderId));
      showToast(outcome === "refunded" ? "Buyer refunded." : "Payment released to the seller.");
      api.getAdminActions().then(setAdminActions).catch(() => {});
    } catch (err) {
      showToast(err.message || "Couldn't resolve that report — try again.", "error");
      throw err;
    }
  };

  const handleAdvanceOrderStatus = async (orderId, status, tracking) => {
    try {
      const order = await api.updateOrderStatus(orderId, status, tracking);
      setOrders((os) => os.map((o) => (o.id === orderId ? order : o)));
      // Reload so the new tracking shows on the card.
      api.getOrders().then(setOrders).catch(() => {});
      showToast(`Order marked "${status}".`);
    } catch (err) {
      showToast(err.message || "Couldn't update that order — try again.", "error");
    }
  };

  const handleSellerCancelOrder = async (orderId, reason) => {
    try {
      const { order, refunded } = await api.sellerCancelOrder(orderId, reason);
      setOrders((os) => os.map((o) => (o.id === orderId ? order : o)));
      showToast(
        refunded
          ? "Order cancelled. The buyer is being refunded."
          : "Order cancelled. FindIt will refund the buyer (the automatic refund didn't go through)."
      );
    } catch (err) {
      showToast(err.message || "Couldn't cancel that order — try again.", "error");
      throw err;
    }
  };

  const handleUploadImage = async (file) => {
    try {
      return await api.uploadImage(file);
    } catch (err) {
      showToast(err.message || "Couldn't upload that image — try again.", "error");
      throw err;
    }
  };

  const handleUploadAvatar = async (file) => {
    try {
      const url = await api.uploadImage(file);
      const updated = await api.updateAvatar(url);
      onUserUpdate(updated);
    } catch (err) {
      showToast(err.message || "Couldn't update your profile photo — try again.", "error");
      throw err;
    }
  };

  const handleUpdateName = async (name) => {
    const updated = await api.updateName(name);
    onUserUpdate(updated);
  };

  const handleUpdateEmail = async (email) => {
    const updated = await api.updateEmail(email);
    onUserUpdate(updated);
  };

  const handleUpdateBusinessName = async (businessName) => {
    const updated = await api.updateBusinessName(businessName);
    onUserUpdate(updated);
    // The rename is propagated server-side to every product/order/offer row
    // that carried the old name — refetch so this seller's own dashboard
    // doesn't keep filtering by the stale name still cached client-side.
    api.getProducts(true).then(setProducts).catch(() => {});
    api.getOrders().then(setOrders).catch(() => {});
  };

  const handleBecomeSeller = async (businessName) => {
    const updated = await api.becomeSeller(businessName);
    onUserUpdate(updated);
    // They're a pending seller now, so the dashboard should show that state
    // rather than whatever (nothing) was cached for a buyer.
    api.getMySellerStatus().then(setMySellerStatus).catch(() => {});
    showToast("Submitted — an admin will review your seller account shortly.");
  };

  // Three possible outcomes from the server — see POST
  // /api/sellers/me/subscription: applied immediately (Free or a trial),
  // a real Paystack checkout URL to send the seller to, or "not configured"
  // when this environment has no Paystack keys yet.
  const handleChangeStorePlan = async (planId, billingPeriod) => {
    setChangingPlan(true);
    try {
      const result = await api.changeStorePlan(planId, billingPeriod);
      if (result.applied) {
        setStorePlan(await api.getMyStorePlan());
        // A downgrade may have just deactivated some of this seller's own
        // listings to fit the new limit — refresh so the dashboard reflects it.
        api.getProducts(true).then(setProducts).catch(() => {});
        showToast(
          result.subscription.status === "trialing"
            ? "Your trial has started — enjoy the upgrade."
            : "Your store plan has been updated."
        );
      } else if (result.configured) {
        window.location.href = result.checkoutUrl;
      } else {
        showToast(result.message || "Payments aren't set up yet — contact an admin.", "error");
      }
    } catch (err) {
      showToast(err.message || "Couldn't change your store plan — try again.", "error");
    } finally {
      setChangingPlan(false);
    }
  };

  const handleUpdateStoreBranding = async (logoUrl, bannerUrl, storeTemplate, storeAccent) => {
    setSavingBranding(true);
    try {
      await api.updateStoreBranding(logoUrl, bannerUrl, storeTemplate, storeAccent);
      setStoreBranding((prev) => ({
        logoUrl,
        bannerUrl,
        storeTemplate: storeTemplate !== undefined ? storeTemplate : prev?.storeTemplate,
        storeAccent: storeAccent !== undefined ? storeAccent : prev?.storeAccent,
      }));
      // Every one of this seller's own listings carries these fields too
      // (see rowToProduct in lib/repo.ts) — refresh so their own storefront
      // preview and the public one both show the change immediately.
      api.getProducts(true).then(setProducts).catch(() => {});
      showToast(
        storeTemplate !== undefined ? "Storefront template updated." : storeAccent !== undefined ? "Storefront color updated." : "Store branding updated."
      );
    } catch (err) {
      showToast(err.message || "Couldn't update your store branding — try again.", "error");
      throw err;
    } finally {
      setSavingBranding(false);
    }
  };

  // Deliberately separate from the verification wizard's submit — that one
  // resets verification_status to 'pending' on every save, which is right
  // for the fields that actually describe the business but would cost a
  // seller their Verified/Trusted badge just for fixing a typo in their
  // bio. This updates the bio alone and merges it straight into the local
  // `verification` object so whatever already reads verification.description
  // reflects it immediately, without a full refetch.
  const handleUpdateSellerDescription = async (description) => {
    setSavingDescription(true);
    try {
      await api.updateSellerDescription(description);
      setVerification((v) => (v ? { ...v, description: description?.trim() || null } : v));
      showToast("Bio updated.");
    } catch (err) {
      showToast(err.message || "Couldn't update your bio — try again.", "error");
      throw err;
    } finally {
      setSavingDescription(false);
    }
  };

  const handleSavePayoutAccount = async (accountNumber, bankCode, password) => {
    setSavingPayoutAccount(true);
    try {
      const { accountName } = await api.setPayoutAccount(accountNumber, bankCode, password);
      setPayoutAccount(await api.getPayoutAccount());
      showToast(`Payout account saved — ${accountName}.`);
    } catch (err) {
      showToast(err.message || "Couldn't save your payout account — try again.", "error");
      throw err;
    } finally {
      setSavingPayoutAccount(false);
    }
  };

  // Same three-outcome response shape as handleChangeStorePlan — though a
  // boost never has a free/applied-immediately outcome, so in practice this
  // is always either a checkout redirect or a "not configured" message.
  const handleBoostProduct = async (productId, boostPlanId) => {
    try {
      const result = await api.boostProduct(productId, boostPlanId);
      if (result.configured) {
        window.location.href = result.checkoutUrl;
      } else {
        showToast(result.message || "Boosting isn't set up yet — contact an admin.", "error");
      }
    } catch (err) {
      showToast(err.message || "Couldn't start payment for that boost — try again.", "error");
    }
  };

  // Same three-outcome response shape as handleBoostProduct — a checkout
  // redirect, or a "not configured" message. The campaign itself doesn't
  // exist anywhere yet at this point; it's only created once the webhook
  // confirms payment (see lib/adCampaigns.ts#activateAdCampaign).
  const handleCreateAdCampaign = async (input) => {
    setCreatingAdCampaign(true);
    try {
      const result = await api.createAdCampaign(input);
      if (result.configured) {
        window.location.href = result.checkoutUrl;
      } else {
        showToast(result.message || "Advertising isn't set up yet — contact an admin.", "error");
      }
    } catch (err) {
      showToast(err.message || "Couldn't start payment for that ad campaign — try again.", "error");
    } finally {
      setCreatingAdCampaign(false);
    }
  };

  // Fire-and-forget — see the click route's own comment for why this is
  // never awaited before Home actually navigates the buyer away.
  const handleAdCampaignClick = (campaignId) => {
    api.recordAdCampaignClick(campaignId);
  };

  const handleCancelStorePlan = async () => {
    setChangingPlan(true);
    try {
      await api.cancelStorePlan();
      setStorePlan(await api.getMyStorePlan());
      showToast("Your store plan has been cancelled — you're back on Free.");
    } catch (err) {
      showToast(err.message || "Couldn't cancel your store plan — try again.", "error");
    } finally {
      setChangingPlan(false);
    }
  };

  // Same three outcomes as handleChangeStorePlan above — see
  // POST /api/me/subscription.
  const handleSubscribeFindItPro = async (planId, billingPeriod) => {
    setChangingFindItPro(true);
    try {
      const result = await api.subscribeFindItPro(planId, billingPeriod);
      if (result.applied) {
        setFindItPro(await api.getFindItPro());
        showToast("You're a FindIt Pro member now.");
      } else if (result.configured) {
        window.location.href = result.checkoutUrl;
      } else {
        showToast(result.message || "Payments aren't set up yet — contact an admin.", "error");
      }
    } catch (err) {
      showToast(err.message || "Couldn't start your FindIt Pro subscription — try again.", "error");
    } finally {
      setChangingFindItPro(false);
    }
  };

  const handleCancelFindItPro = async () => {
    setChangingFindItPro(true);
    try {
      await api.cancelFindItPro();
      setFindItPro(await api.getFindItPro());
      showToast("FindIt Pro has been cancelled.");
    } catch (err) {
      showToast(err.message || "Couldn't cancel FindIt Pro — try again.", "error");
    } finally {
      setChangingFindItPro(false);
    }
  };

  const handleUpdatePhone = async (newPhone, currentPassword) => {
    const updated = await api.updatePhone(newPhone, currentPassword);
    onUserUpdate(updated);
  };

  const handleUpdatePassword = async (currentPassword, newPassword) => {
    await api.updatePassword(currentPassword, newPassword);
  };

  // Deleted on the server (it also signs out every device), then the normal sign-out here so push
  // is turned off on this phone and the app returns to the signed-out home.
  const handleDeleteAccount = async (password, confirm) => {
    await api.deleteAccount(password, confirm);
    showToast("Your FindIt account has been deleted.");
    await onLogout();
  };

  const handleUpdateNotificationPref = async (enabled) => {
    const updated = await api.updateNotificationPref(enabled);
    onUserUpdate(updated);
  };

  const handleCreateProduct = async (input) => {
    try {
      const product = await api.createProduct({
        ...input,
        lat: myLocation?.lat ?? null,
        lng: myLocation?.lng ?? null,
      });
      setProducts((ps) => [product, ...ps]);
      showToast("Listing added.");
    } catch (err) {
      showToast(err.message || "Couldn't add that listing — try again.", "error");
      throw err;
    }
  };

  const handleUpdateProduct = async (id, patch) => {
    try {
      const product = await api.updateProduct(id, {
        ...patch,
        lat: myLocation?.lat ?? null,
        lng: myLocation?.lng ?? null,
      });
      setProducts((ps) => ps.map((p) => (p.id === id ? product : p)));
      showToast("Listing updated.");
    } catch (err) {
      showToast(err.message || "Couldn't update that listing — try again.", "error");
      throw err;
    }
  };

  const handleDeleteProduct = async (id) => {
    try {
      await api.deleteProduct(id);
      setProducts((ps) => ps.filter((p) => p.id !== id));
      showToast("Listing removed.");
    } catch (err) {
      showToast(err.message || "Couldn't remove that listing — try again.", "error");
    }
  };

  const handleMarkNotificationRead = async (id) => {
    setNotifications((ns) => ns.map((n) => (n.id === id ? { ...n, unread: false } : n)));
    try {
      await api.markNotificationRead(id);
    } catch {
      // best-effort: local state already reflects the read state
    }
  };

  const handleMarkAllRead = async () => {
    setNotifications((ns) => ns.map((n) => ({ ...n, unread: false })));
    try {
      await api.markAllNotificationsRead();
    } catch {
      // best-effort
    }
  };

  const handleReviewSellerVerification = async (sellerId, action, reason) => {
    try {
      await api.reviewSellerVerification(sellerId, action, reason);
      setSellerVerifications((subs) => subs.filter((s) => s.sellerId !== sellerId));
      showToast(
        action === "approved" ? "Seller verified." : action === "needs_info" ? "Asked the seller for more information." : "Verification rejected."
      );
      api.getAdminActions().then(setAdminActions).catch(() => {});
    } catch (err) {
      showToast(err.message || "Couldn't update that verification — try again.", "error");
      throw err;
    }
  };

  const handleSellerStatusChange = async (id, status, reason) => {
    const seller = sellers.find((s) => s.id === id);
    setSellers((ss) => ss.map((s) => (s.id === id ? { ...s, status } : s)));
    try {
      await api.setSellerStatus(id, status, reason);
      showToast(`${seller?.name || "Seller"} ${status}.`);
      api.getAdminActions().then(setAdminActions).catch(() => {});
    } catch (err) {
      setSellers((ss) => ss.map((s) => (s.id === id ? { ...s, status: seller.status } : s)));
      showToast(err.message || "Couldn't update that seller — try again.", "error");
      throw err;
    }
  };

  const handleLookupUser = (phone) => api.lookupUserByPhone(phone);

  const handleLoadUsers = (params) => api.getAdminUsers(params);

  const handleSetUserSuspended = async (id, suspended, reason) => {
    try {
      const updated = await api.setUserSuspended(id, suspended, reason);
      showToast(suspended ? `${updated.name} suspended.` : `${updated.name} reactivated.`);
      api.getAdminActions().then(setAdminActions).catch(() => {});
      return updated;
    } catch (err) {
      showToast(err.message || "Couldn't update that account — try again.", "error");
      throw err;
    }
  };

  const handleLoadFeeConfig = () => api.getFeeConfig();

  const handleSetFeeConfig = async (feeBps) => {
    const updated = await api.setFeeConfig(feeBps);
    api.getAdminActions().then(setAdminActions).catch(() => {});
    return updated;
  };

  const handleLoadPayouts = (status) => api.getPayouts(status);

  const handleMarkPayoutPaid = (id) => api.markPayoutPaid(id);

  const handleRetryPayout = (id) => api.retryPayout(id);

  const handleLoadPlans = () => api.getAdminSubscriptionPlans();

  const handleUpdatePlan = async (id, patch) => {
    const updated = await api.updateSubscriptionPlan(id, patch);
    api.getAdminActions().then(setAdminActions).catch(() => {});
    // MRR and the paid/free subscription counts on the Overview tab are
    // computed from live plan prices — refresh so a price edit shows up
    // there immediately.
    api.getAdminOverview().then(setAdminOverview).catch(() => {});
    return updated;
  };

  const handleLoadBoostPlans = () => api.getAdminBoostPlans();

  const handleUpdateBoostPlan = async (id, patch) => {
    const updated = await api.updateAdminBoostPlan(id, patch);
    api.getAdminActions().then(setAdminActions).catch(() => {});
    // The seller-facing boost picker (SellerDashboard) reads this same list
    // — refresh so a price/duration edit shows up there immediately.
    api.getBoostPlans().then(setBoostPlans).catch(() => {});
    return updated;
  };

  const handleLoadAdCampaignPlans = () => api.getAdminAdCampaignPlans();

  const handleUpdateAdCampaignPlan = async (id, patch) => {
    const updated = await api.updateAdminAdCampaignPlan(id, patch);
    api.getAdminActions().then(setAdminActions).catch(() => {});
    // The seller-facing Advertise card reads this same list — refresh so a
    // price/duration edit shows up there immediately, same reasoning as
    // handleUpdateBoostPlan above.
    api.getAdCampaignPlans().then(setAdCampaignPlans).catch(() => {});
    return updated;
  };

  const handleLoadAdCampaigns = () => api.getAdminAdCampaigns();

  const handleTakeDownAdCampaign = async (id, reason) => {
    const campaign = await api.takeDownAdCampaign(id, reason);
    api.getAdminActions().then(setAdminActions).catch(() => {});
    // Re-picks this admin's own Home carousel slide so a campaign they
    // just took down can't keep showing in their own session until their
    // next full page load. Another buyer's already-fetched session isn't
    // affected either way — the rotation re-picks fresh on every load.
    api.getActiveAdCampaign().then(setAdCampaign).catch(() => {});
    return campaign;
  };

  const handleLoadRiskSignals = () => api.getRiskSignals();

  // Admin-facing side of the same support tickets buyers/sellers open from
  // Help & support — see AdminQueue.jsx's SupportAdmin/AdminTicketThread,
  // which keep the ticket list + open conversation local to that tab rather
  // than a global overlay, since these are thin passthroughs to the API.
  const handleLoadAdminTickets = (status) => api.getAdminTickets(status);
  const handleLoadAdminTicket = (id) => api.getAdminTicket(id);
  const handleSendAdminTicketMessage = (id, body) => api.sendAdminTicketMessage(id, body);
  const handleResolveTicket = async (id) => {
    const updated = await api.resolveTicket(id);
    api.getAdminActions().then(setAdminActions).catch(() => {});
    return updated;
  };

  const handleLoadAnalytics = (days) => api.getAdminAnalytics(days);

  const handleLoadAlerts = () => api.getAdminAlerts();

  const handleSendBroadcast = (title, body, audience) => api.sendAdminBroadcast(title, body, audience);

  const handleLoadCategories = () => api.getAdminCategories();

  const handleCreateCategory = async (label, iconKey, sortOrder) => {
    const created = await api.createCategory(label, iconKey, sortOrder);
    applyCategoryOverrides([created]);
    api.getAdminActions().then(setAdminActions).catch(() => {});
    return created;
  };

  const handleUpdateCategory = async (id, patch) => {
    const updated = await api.updateCategory(id, patch);
    applyCategoryOverrides([updated]);
    api.getAdminActions().then(setAdminActions).catch(() => {});
    return updated;
  };

  const handleLoadModerationRules = () => api.getModerationRules();

  const handleCreateModerationRule = async (keyword, reason, severity) => {
    const created = await api.createModerationRule(keyword, reason, severity);
    api.getAdminActions().then(setAdminActions).catch(() => {});
    return created;
  };

  const handleUpdateModerationRule = async (id, patch) => {
    const updated = await api.updateModerationRule(id, patch);
    api.getAdminActions().then(setAdminActions).catch(() => {});
    return updated;
  };

  const handleLoadFlaggedProducts = () => api.getFlaggedProducts();

  // Patches the already-loaded product locally rather than refetching — the
  // moderate response only carries the moderation fields, not a full
  // Product, so replacing the whole row would drop everything else the
  // client already has (same idea as applyCategoryOverrides above).
  const handleModerateProduct = async (id, status, reason) => {
    const result = await api.moderateProduct(id, status, reason);
    setProducts((ps) =>
      ps.map((p) => (p.id === id ? { ...p, moderationStatus: result.moderationStatus, moderationReason: result.moderationReason } : p))
    );
    api.getAdminActions().then(setAdminActions).catch(() => {});
    return result;
  };

  const handleLoadProductReports = () => api.getProductReports();

  const handleResolveProductReport = async (reportId, outcome, productId, productName) => {
    const result = await api.resolveProductReport(reportId, outcome, null, productId, productName);
    if (result.removed && productId) {
      setProducts((ps) => ps.map((p) => (p.id === productId ? { ...p, moderationStatus: "removed" } : p)));
    }
    api.getAdminActions().then(setAdminActions).catch(() => {});
    return result;
  };

  const handlePromoteToAdmin = async (phone, adminRole) => {
    const promoted = await api.promoteToAdmin(phone, adminRole);
    api.getAdminActions().then(setAdminActions).catch(() => {});
    return promoted;
  };

  const handleDemoteFromAdmin = async (phone) => {
    const demoted = await api.demoteFromAdmin(phone);
    api.getAdminActions().then(setAdminActions).catch(() => {});
    return demoted;
  };

  const handleSendOffer = async (requestId, offerInput) => {
    try {
      await api.sendSellerOffer(requestId, offerInput);
      setRequests(await api.getOpenRequests());
      showToast("Offer sent to the customer.");
    } catch (err) {
      showToast(err.message || "Couldn't send that offer — try again.", "error");
      throw err;
    }
  };

  const handleAcceptOffer = async (requestId, offerId) => {
    try {
      const order = await api.acceptOffer(requestId, offerId);
      setOrders((os) => [order, ...os]);
      setMyRequests((rs) =>
        rs.map((r) =>
          r.id === requestId
            ? { ...r, status: "matched", offers: r.offers.map((o) => (o.id === offerId ? { ...o, accepted: true } : o)) }
            : r
        )
      );
      // Straight on to choosing delivery and paying, the same as "Buy now".
      openCheckoutForOrder(order);
    } catch (err) {
      showToast(err.message || "Couldn't accept that offer — try again.", "error");
    }
  };

  const handleCancelRequest = async (requestId) => {
    try {
      const updated = await api.cancelRequest(requestId);
      setMyRequests((rs) => rs.map((r) => (r.id === requestId ? { ...r, status: updated.status } : r)));
      showToast("Request cancelled.");
    } catch (err) {
      showToast(err.message || "Couldn't cancel that request — try again.", "error");
    }
  };

  const handleOpenThread = async (id, otherParty) => {
    const requestId = ++threadRequestRef.current;
    setActiveThread({ id, otherParty });
    setThreadLoading(true);
    try {
      const messages = await api.getMessages(id);
      if (threadRequestRef.current !== requestId) return; // superseded by a newer open/back
      setThreadMessages(messages);
      setConversations((cs) => cs.map((c) => (c.id === id ? { ...c, unreadCount: 0 } : c)));
    } catch (err) {
      if (threadRequestRef.current === requestId) {
        showToast(err.message || "Couldn't load that conversation — try again.", "error");
      }
    } finally {
      if (threadRequestRef.current === requestId) setThreadLoading(false);
    }
  };

  const handleSendMessage = async (conversationId, body) => {
    try {
      const message = await api.sendMessage(conversationId, body);
      setThreadMessages((ms) => [...ms, message]);
    } catch (err) {
      showToast(err.message || "Couldn't send that message — try again.", "error");
      throw err;
    }
  };

  // Real support tickets — reuses <Thread> for the conversation itself
  // (see the `mine` mapping below), the same overlay pattern as
  // activeThread/handleOpenThread above.
  const handleOpenTicket = async (id) => {
    const requestId = ++ticketRequestRef.current;
    setActiveTicket(tickets.find((t) => t.id === id) || { id, subject: "Support" });
    setTicketLoading(true);
    try {
      const { ticket, messages } = await api.getTicket(id);
      if (ticketRequestRef.current !== requestId) return; // superseded by a newer open/back
      setActiveTicket(ticket);
      setTicketMessages(messages.map((m) => ({ ...m, mine: !m.isAdmin })));
      setTickets((ts) => ts.map((t) => (t.id === id ? { ...t, userHasUnread: false } : t)));
    } catch (err) {
      if (ticketRequestRef.current === requestId) {
        showToast(err.message || "Couldn't load that ticket — try again.", "error");
      }
    } finally {
      if (ticketRequestRef.current === requestId) setTicketLoading(false);
    }
  };

  const handleCreateTicket = async (subject, body) => {
    try {
      const ticket = await api.createTicket(subject, body);
      setTickets((ts) => [ticket, ...ts]);
      showToast("Ticket sent — we'll reply here.");
      await handleOpenTicket(ticket.id);
    } catch (err) {
      showToast(err.message || "Couldn't send that ticket — try again.", "error");
      throw err;
    }
  };

  const handleSendTicketMessage = async (ticketId, body) => {
    try {
      const message = await api.sendTicketMessage(ticketId, body);
      setTicketMessages((ms) => [...ms, { ...message, mine: true }]);
    } catch (err) {
      showToast(err.message || "Couldn't send that message — try again.", "error");
    }
  };

  // Same "no websocket, just poll while open" approach as activeThread.
  useEffect(() => {
    if (!activeTicket) return;
    const interval = setInterval(() => {
      api.getTicket(activeTicket.id).then(({ messages }) => {
        setTicketMessages(messages.map((m) => ({ ...m, mine: !m.isAdmin })));
      }).catch(() => {});
    }, 4000);
    return () => clearInterval(interval);
  }, [activeTicket?.id]);

  // Refresh the Alert Center nav badge whenever an admin actually opens the
  // Admin tab — resolving an alert (marking a ticket resolved, paying out a
  // seller manually, etc.) happens inside that tab, so leaving and coming
  // back is the natural point to recheck rather than polling constantly.
  useEffect(() => {
    if (screen !== "admin" || !isAdmin) return;
    api.getAdminAlerts().then((alerts) => setAdminAlertCount(alerts.length)).catch(() => {});
  }, [screen, isAdmin]);

  // Leaving admin mode clears the unlock server-side but keeps the person
  // logged in as themselves — stepping out of the admin area, not out of the
  // app. The local flag drops either way: if the call failed, the next admin
  // request will be refused anyway, and showing the queue as open would be
  // the wrong lie to tell.
  const handleLeaveAdmin = async () => {
    try {
      await api.endAdminSession();
      showToast("Left admin mode.");
    } catch (err) {
      showToast(err.message || "Couldn't end your admin session cleanly.", "error");
    } finally {
      setAdminUnlocked(false);
      setScreen("profile");
    }
  };

  // A /ref/[code] link (see app/ref/[code]/page.tsx) hands off here as
  // /?ref=<code>. Stashed in localStorage rather than acted on directly —
  // there's no account yet to attribute to if this is a guest's first
  // visit, and even a signed-in visitor clicking someone else's link isn't
  // signing up right now. lib/auth.ts#createUser is where attribution
  // actually happens, reading this back via Login.jsx's signup call.
  // Runs unconditionally on mount, independent of products/user, unlike
  // the two deep links below.
  const refDeepLinkHandled = useRef(false);
  useEffect(() => {
    if (refDeepLinkHandled.current) return;
    refDeepLinkHandled.current = true;
    const params = new URLSearchParams(window.location.search);
    const ref = params.get("ref");
    if (!ref) return;
    storePendingReferralCode(ref);
    params.delete("ref");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }, []);

  // A shared store link points each listing at /?product=<id> (see
  // app/store/[slug]/page.tsx). Without this the buyer would land on Home
  // with no idea which item they clicked. Runs once products are loaded, and
  // clears the parameter afterwards so a refresh doesn't reopen it.
  const deepLinkHandled = useRef(false);
  useEffect(() => {
    if (deepLinkHandled.current || products.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const wanted = params.get("product");
    if (!wanted) {
      deepLinkHandled.current = true;
      return;
    }
    // Same buyer-visibility rule as buyerVisibleProducts below — a shared
    // link to a listing an admin has since removed (the exact case
    // moderation exists for, e.g. a reported scam) must not still open it.
    const match = products.find(
      (p) => p.id === wanted && p.active !== false && p.moderationStatus !== "removed"
    );
    deepLinkHandled.current = true;
    if (match) setProduct(match);
    params.delete("product");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }, [products]);

  // The store page's "Message seller" button points at
  // /?messageSeller=<name> (see app/store/[slug]/page.tsx). A guest with no
  // session lands here same as anyone else now (browsing needs no account —
  // see App.jsx's requireAuth), but this effect simply no-ops until `user`
  // is actually set: the `?messageSeller=` param just sits unconsumed in
  // the URL while they're a guest, and openConversationWithSeller's own
  // auth guard would also catch it even if that weren't true. Once they
  // authenticate (via the auth overlay a tap on the thread, or anything
  // else, would trigger), this effect's `[user]` dependency re-runs and the
  // deep link finally resolves. Cleared the same way the product deep link
  // is, so a refresh doesn't reopen the thread.
  const messageDeepLinkHandled = useRef(false);
  const messageDeepLinkAuthPrompted = useRef(false);
  useEffect(() => {
    if (messageDeepLinkHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const wantedSeller = params.get("messageSeller");
    if (!wantedSeller) {
      messageDeepLinkHandled.current = true;
      return;
    }
    if (!user) {
      // Don't strand a guest who followed this link with a param that
      // quietly does nothing — ask once, then wait for `user` to actually
      // show up (this effect re-runs on it) before consuming the link.
      if (!messageDeepLinkAuthPrompted.current) {
        messageDeepLinkAuthPrompted.current = true;
        onRequireAuth?.();
      }
      return;
    }
    messageDeepLinkHandled.current = true;
    const wantedSellerId = params.get("messageSellerId");
    openConversationWithSeller(wantedSeller, wantedSellerId || undefined);
    params.delete("messageSeller");
    params.delete("messageSellerId");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }, [user]);

  // Restores whichever screen (or open seller profile) the buyer was
  // actually on before a hard refresh — a plain in-app navigation, distinct
  // from the two one-shot shared-link deep links above (?product=,
  // ?messageSeller=), which this runs after and doesn't interfere with. See
  // the sync effect right below, which is what keeps the URL matching
  // real navigation state in the first place.
  const screenRestored = useRef(false);
  useEffect(() => {
    if (screenRestored.current) return;
    screenRestored.current = true;
    const params = new URLSearchParams(window.location.search);
    const wantedSeller = params.get("seller");
    const wantedScreen = params.get("screen");
    if (wantedSeller) {
      handleViewSeller(wantedSeller);
    } else if (wantedScreen && wantedScreen !== "home" && wantedScreen !== "checkout") {
      // Checkout is the one screen whose render is gated on more than just
      // `screen` — it also needs `checkoutOrder` (order/product/qty), which
      // only ever gets set in-memory by buyNow() and has nothing to
      // reconstruct it from here. Restoring straight to "checkout" with no
      // order left the buyer looking at a blank body (header/nav only, no
      // screen content, no error) on every hard refresh of that screen —
      // falling through to the home default instead is the safe landing.
      go(wantedScreen, params.get("q") || undefined);
    }
  }, []);

  // Keeps the URL matching in-app navigation (screen, open product, open
  // seller, and — for browse/sellers — the active category/search term) so
  // the restore effect above has something real to read on the NEXT hard
  // refresh. Declared after every restore effect on purpose: on first
  // mount all of these effects fire in one batch in declaration order, so
  // this one always runs last, after the URL's original params have
  // already been read by the effects that needed them.
  useEffect(() => {
    const params = new URLSearchParams();
    if (screen !== "home") {
      params.set("screen", screen);
      if (screen === "browse" && browseGroup !== "all") params.set("q", browseGroup);
      if (screen === "sellers" && sellerQuery) params.set("q", sellerQuery);
    }
    if (product) params.set("product", product.id);
    else if (viewedSeller) params.set("seller", viewedSeller);

    const nextSearch = params.toString() ? `?${params.toString()}` : "";
    if (nextSearch !== window.location.search) {
      window.history.replaceState(null, "", `${window.location.pathname}${nextSearch}`);
    }
  }, [screen, product, viewedSeller, browseGroup, sellerQuery]);

  // An unlock outlives a page reload (it lives on the session row, not in
  // memory), so ask once on load rather than making the admin sign in again
  // for nothing. A non-admin never calls this.
  useEffect(() => {
    if (!isAdmin) {
      setAdminUnlocked(false);
      return;
    }
    let cancelled = false;
    api
      .getAdminSession()
      .then(({ unlocked }) => {
        if (!cancelled) setAdminUnlocked(Boolean(unlocked));
      })
      .catch(() => {
        if (!cancelled) setAdminUnlocked(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, user?.id]);

  // The unlock can age out mid-session, so the first admin call to come back
  // locked drops the flag and bounces to the staff screen — wherever that
  // call was made from, without every caller handling it itself.
  useEffect(() => {
    setAdminLockedHandler(() => {
      setAdminUnlocked(false);
      setScreen((s) => (s === "admin" ? "adminLogin" : s));
    });
    return () => setAdminLockedHandler(null);
  }, []);

  // The seller side of contacting the other party — scoped to a real order
  // of theirs (enforced server-side too), not a free-form "message any
  // buyer" search.
  const handleMessageBuyer = async (order) => {
    try {
      const { conversationId, buyer } = await api.messageBuyerAboutOrder(order.id);
      setActiveThread({ id: conversationId, otherParty: buyer });
      setThreadLoading(true);
      const messages = await api.getMessages(conversationId);
      setThreadMessages(messages);
    } catch (err) {
      showToast(err.message || "Couldn't start that conversation — try again.", "error");
      throw err; // let the button know so it can stop its own loading state
    } finally {
      setThreadLoading(false);
    }
  };

  // A reply doesn't show up on its own otherwise — getMessages only ever
  // ran once, when the thread was first opened. Polling is a simple, safe
  // way to make an open conversation feel live without a websocket.
  useEffect(() => {
    if (!activeThread) return;
    let cancelled = false;
    const interval = setInterval(() => {
      api
        .getMessages(activeThread.id)
        .then((messages) => {
          if (!cancelled) setThreadMessages(messages);
        })
        .catch(() => {});
    }, 4000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [activeThread?.id]);

  // Split out from handleContactSeller below so the store page's "Message
  // seller" deep link (?messageSeller=<name>) can open the same thread
  // without needing a product object — /store/[slug] only has the seller's
  // public name, never a Product.
  const openConversationWithSeller = async (sellerName, sellerId) => {
    if (!user) {
      onRequireAuth?.();
      return;
    }
    try {
      const conversationId = await api.startConversation(sellerName, sellerId);
      setActiveThread({ id: conversationId, otherParty: { businessName: sellerName, name: sellerName } });
      // The name shows straight away; the seller's logo (or photo) follows from the
      // conversation list, which carries their full public details.
      api
        .getConversations()
        .then((list) => {
          const match = (list || []).find((c) => c.id === conversationId);
          if (match?.otherParty) setActiveThread((t) => (t?.id === conversationId ? { ...t, otherParty: match.otherParty } : t));
        })
        .catch(() => {});
      setThreadLoading(true);
      setProduct(null);
      const messages = await api.getMessages(conversationId);
      setThreadMessages(messages);
    } catch (err) {
      showToast(err.message || "Couldn't start that conversation — try again.", "error");
    } finally {
      setThreadLoading(false);
    }
  };

  const handleContactSeller = (product) => openConversationWithSeller(product.seller, product.sellerId);

  const handleReportProduct = async (productId, reason, details) => {
    if (!user) {
      throw new Error("Log in to report a listing.");
    }
    return api.reportProduct(productId, reason, details);
  };

  if (!loaded) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#FAFAFF]">
        <div className="relative w-12 h-12">
          <div className="absolute inset-0 rounded-full border-4 border-[#ECE9F7]" />
          <div className="absolute inset-0 rounded-full border-4 border-[#7C3AED] border-t-transparent animate-spin" />
        </div>
        <p className="text-[13px] text-[#6B6483]">Loading FindIt…</p>
      </div>
    );
  }

  // A listing a plan downgrade deactivated still exists (see
  // lib/subscriptions.ts) but shouldn't show up to buyers — only on the
  // owning seller's own dashboard, where it's marked as hidden. Same idea
  // for a listing an admin removed for a policy violation (migration 027,
  // moderationStatus) — 'under_review' still shows (it's only a soft flag
  // for a human to look at), 'removed' doesn't.
  const buyerVisibleProducts = products.filter((p) => p.active !== false && p.moderationStatus !== "removed");
  const cartCount = cart.reduce((sum, it) => sum + it.qty, 0);

  return (
    <div className="min-h-screen bg-[#FAFAFF]" style={{ fontFamily: "var(--font-work-sans), 'Work Sans', sans-serif" }}>
      <UpdateBanner />
      <RatePrompt open={ratePromptOpen} onClose={() => setRatePromptOpen(false)} />
      {screen !== "home" && (
        <header className="sticky top-0 z-30 bg-[#FAFAFF]/95 backdrop-blur border-b border-[#ECE9F7] px-5 py-3 flex items-center gap-2">
          <IconButton onClick={goBack} aria-label="Back">
            <ChevronLeft size={18} className="text-[#1E1B4B]" />
          </IconButton>
          <button onClick={() => go("home")} className="flex items-center gap-2">
            <Logo size={26} />
            <Wordmark />
          </button>
        </header>
      )}

      <main className="pb-24">
        {/* Cart renders as its own fixed-position overlay (see Cart.jsx),
            so it stays outside the screen-transition wrapper below: a
            `transform` on an ancestor would hijack its `position: fixed`
            containing block and break its full-viewport coverage mid-swap.
            Every other screen shares one fade/slide transition, keyed on
            `screen`, so navigating between them reads as one continuous
            motion instead of an instant cut. */}
        {screen === "cart" && (
          <Cart
            cart={cart}
            products={buyerVisibleProducts}
            onBack={() => go("home")}
            go={go}
            onUpdateQty={handleUpdateCartQty}
            onRemove={handleRemoveFromCart}
            onCheckout={handleCartCheckout}
            checkingOut={checkingOutCart}
          />
        )}
        <AnimatePresence mode="wait">
          <motion.div
            key={screen}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: DURATION.fast, ease: EASE }}
          >
        {screen === "home" && (
          <Home
            go={go}
            openProduct={setProduct}
            products={buyerVisibleProducts}
            unreadCount={notifications.filter((n) => n.unread).length}
            savedIds={savedIds}
            onToggleSaved={handleToggleSaved}
            myLocation={myLocation}
            locationStatus={locationStatus}
            onEnableLocation={handleEnableLocation}
            role={user?.role}
            orders={orders}
            myRequests={myRequests}
            cartCount={cartCount}
            onRequireAuth={onRequireAuth}
            adCampaign={adCampaign}
            onAdCampaignClick={handleAdCampaignClick}
            onViewSeller={handleViewSeller}
          />
        )}
        {screen === "browse" && (
          <Browse
            initialGroup={browseGroup}
            openProduct={setProduct}
            products={buyerVisibleProducts}
            savedIds={savedIds}
            onToggleSaved={handleToggleSaved}
            myLocation={myLocation}
            go={go}
            showToast={showToast}
          />
        )}
        {screen === "sellers" && (
          <SellerDirectory onViewSeller={handleViewSeller} initialQuery={sellerQuery} />
        )}
        {screen === "storePlans" && (
          isSeller ? (
            <StorePlans
              storePlan={storePlan}
              onChangePlan={handleChangeStorePlan}
              onCancelPlan={handleCancelStorePlan}
              changing={changingPlan}
              go={go}
            />
          ) : (
            <RoleGate
              title="Seller access needed"
              message="Store plans belong to seller accounts."
              onGoHome={() => go("home")}
              onLogin={!user ? onRequireAuth : undefined}
              onLogout={onLogout}
              logoutLabel="Log out"
            />
          )
        )}
        {screen === "findItPro" && (
          user ? (
            <FindItPro
              findItPro={findItPro}
              onSubscribe={handleSubscribeFindItPro}
              onCancel={handleCancelFindItPro}
              changing={changingFindItPro}
              go={go}
            />
          ) : (
            <RoleGate
              title="Sign in needed"
              message="FindIt Pro is a membership for signed-in accounts."
              onGoHome={() => go("home")}
              onLogin={!user ? onRequireAuth : undefined}
              onLogout={onLogout}
              logoutLabel="Log out"
            />
          )
        )}
        {screen === "sellerOnboarding" && (
          isSeller ? (
            <SellerOnboarding go={go} showToast={showToast} userId={user?.id} />
          ) : (
            <RoleGate
              title="Seller access needed"
              message="Seller verification belongs to seller accounts."
              onGoHome={() => go("home")}
              onLogin={!user ? onRequireAuth : undefined}
              onLogout={onLogout}
              logoutLabel="Log out"
            />
          )
        )}
        {screen === "request" && (
          <RequestForm go={go} showToast={showToast} myLocation={myLocation} />
        )}
        {screen === "myRequests" && (
          <MyRequests requests={myRequests} onAcceptOffer={handleAcceptOffer} onCancelRequest={handleCancelRequest} />
        )}
        {screen === "seller" && (
          isSeller ? (
            <SellerDashboard
              requests={requests}
              onSendOffer={handleSendOffer}
              user={user}
              isFindItPro={Boolean(findItPro?.subscription)}
              mySellerId={mySellerId}
              orders={orders}
              onAdvanceOrderStatus={handleAdvanceOrderStatus}
              onSellerCancelOrder={handleSellerCancelOrder}
              products={products}
              onCreateProduct={handleCreateProduct}
              onUpdateProduct={handleUpdateProduct}
              onDeleteProduct={handleDeleteProduct}
              onUploadImage={handleUploadImage}
              onMessageBuyer={handleMessageBuyer}
              myLocation={myLocation}
              showToast={showToast}
              storePlan={storePlan}
              storeBranding={storeBranding}
              onUpdateBranding={handleUpdateStoreBranding}
              savingBranding={savingBranding}
              verification={verification}
              payoutAccount={payoutAccount}
              banks={banks}
              onSavePayoutAccount={handleSavePayoutAccount}
              savingPayoutAccount={savingPayoutAccount}
              boostPlans={boostPlans}
              adCampaignPlans={adCampaignPlans}
              myAdCampaigns={myAdCampaigns}
              creatingAdCampaign={creatingAdCampaign}
              onCreateAdCampaign={handleCreateAdCampaign}
            transactionRecords={transactionRecords}
            myStore={myStore}
            onClaimStore={handleClaimStore}
            claimingStore={claimingStore}
              onBoostProduct={handleBoostProduct}
              go={go}
            />
          ) : (
            <RoleGate
              title="Seller access needed"
              message="This dashboard belongs to seller accounts. Sign up with a seller account (or log in with one) to respond to customer requests here."
              onGoHome={() => go("home")}
              onLogin={!user ? onRequireAuth : undefined}
              onLogout={onLogout}
              logoutLabel="Log out"
            />
          )
        )}
        {screen === "admin" && (
          isAdmin ? (
            <AdminQueue
              sellers={sellers}
              requests={requests}
              onSellerStatusChange={handleSellerStatusChange}
              adminActions={adminActions}
              otpStats={otpStats}
              overview={adminOverview}
              reportedOrders={reportedOrders}
              onResolveOrderIssue={handleResolveOrderIssue}
              onCheckSellerIdentityStatus={handleCheckSellerIdentityStatus}
              onPreviewSellerIdentityBackfill={handlePreviewSellerIdentityBackfill}
              onApplySellerIdentityBackfill={handleApplySellerIdentityBackfill}
              onLookupUser={handleLookupUser}
              onPromoteToAdmin={handlePromoteToAdmin}
              onDemoteFromAdmin={handleDemoteFromAdmin}
              currentAdminId={user.id}
              currentAdminRole={user.adminRole}
              showToast={showToast}
              sellerVerifications={sellerVerifications}
              sellerVerificationsFailed={sellerVerificationsFailed}
              onRetrySellerVerifications={loadSellerVerifications}
              onReviewSellerVerification={handleReviewSellerVerification}
              onLoadUsers={handleLoadUsers}
              onSetUserSuspended={handleSetUserSuspended}
              onLoadFeeConfig={handleLoadFeeConfig}
              onSetFeeConfig={handleSetFeeConfig}
              onLoadPayouts={handleLoadPayouts}
              onMarkPayoutPaid={handleMarkPayoutPaid}
              onRetryPayout={handleRetryPayout}
              onLoadPlans={handleLoadPlans}
              onUpdatePlan={handleUpdatePlan}
              onLoadBoostPlans={handleLoadBoostPlans}
              onUpdateBoostPlan={handleUpdateBoostPlan}
              onLoadAdCampaigns={handleLoadAdCampaigns}
              onTakeDownAdCampaign={handleTakeDownAdCampaign}
              onLoadAdCampaignPlans={handleLoadAdCampaignPlans}
              onUpdateAdCampaignPlan={handleUpdateAdCampaignPlan}
              onLoadCategories={handleLoadCategories}
              onCreateCategory={handleCreateCategory}
              onUpdateCategory={handleUpdateCategory}
              onLoadModerationRules={handleLoadModerationRules}
              onCreateModerationRule={handleCreateModerationRule}
              onUpdateModerationRule={handleUpdateModerationRule}
              onLoadFlaggedProducts={handleLoadFlaggedProducts}
              onModerateProduct={handleModerateProduct}
              onLoadProductReports={handleLoadProductReports}
              onResolveProductReport={handleResolveProductReport}
              onLoadRiskSignals={handleLoadRiskSignals}
              onLoadTickets={handleLoadAdminTickets}
              onLoadTicket={handleLoadAdminTicket}
              onSendTicketMessage={handleSendAdminTicketMessage}
              onResolveTicket={handleResolveTicket}
              onLoadAnalytics={handleLoadAnalytics}
              onLoadAlerts={handleLoadAlerts}
              onSendBroadcast={handleSendBroadcast}
              onLeaveAdmin={handleLeaveAdmin}
              onGrantSubscription={(payload) => api.grantSubscription(payload)}
              onLookupTransaction={(code) => api.lookupTransactionRecord(code)}
              onCorrectTransaction={(code, reason) => api.correctTransactionRecord(code, reason)}
            />
          ) : (
            <RoleGate
              title="Admin access needed"
              message="This queue is staff-only. Log in with an admin account to verify sellers and review unmatched requests."
              onGoHome={() => go("home")}
              onLogin={!user ? onRequireAuth : undefined}
              onLogout={onLogout}
              logoutLabel="Log out"
            />
          )
        )}
        {screen === "adminLogin" && (
          isAdmin ? (
            <AdminLogin
              user={user}
              showToast={showToast}
              onUnlocked={() => {
                setAdminUnlocked(true);
                setScreen("admin");
              }}
            />
          ) : (
            <RoleGate
              title="Admin access needed"
              message="This queue is staff-only. Log in with an admin account to verify sellers and review unmatched requests."
              onGoHome={() => go("home")}
              onLogin={!user ? onRequireAuth : undefined}
              onLogout={onLogout}
              logoutLabel="Log out"
            />
          )
        )}
        {screen === "profile" && (
          <Profile
            go={go}
            user={user}
            onLogout={onLogout}
            unreadCount={notifications.filter((n) => n.unread).length}
            messageUnreadCount={conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0)}
            onUploadAvatar={handleUploadAvatar}
            sellerStatus={mySellerStatus}
            findItPro={findItPro}
          />
        )}
        {screen === "accountDetails" && (
          <AccountDetails
            user={user}
            onUpdateName={handleUpdateName}
            onUpdateEmail={handleUpdateEmail}
            onUpdateBusinessName={handleUpdateBusinessName}
            onUpdatePhone={handleUpdatePhone}
            onUpdatePassword={handleUpdatePassword}
            onDeleteAccount={handleDeleteAccount}
            bio={verification?.description}
            onUpdateBio={handleUpdateSellerDescription}
            savingBio={savingDescription}
            showToast={showToast}
          />
        )}
        {screen === "becomeSeller" && (
          <BecomeSeller user={user} onBecomeSeller={handleBecomeSeller} go={go} />
        )}
        {screen === "notifPrefs" && (
          <NotificationPreferences user={user} onToggle={handleUpdateNotificationPref} showToast={showToast} />
        )}
        {screen === "help" && (
          <HelpSupport tickets={tickets} onOpenTicket={handleOpenTicket} onCreateTicket={handleCreateTicket} />
        )}
        {screen === "about" && <About />}
        {screen === "referrals" && <Referrals showToast={showToast} />}
        {screen === "messages" && (
          <Messages conversations={conversations} onOpenThread={handleOpenThread} />
        )}
        {screen === "account" && (
          <Account
            transactionRecords={transactionRecords}
            openProduct={setProduct}
            orders={orders}
            products={products}
            onReview={handleReview}
            onConfirmDelivery={handleConfirmDelivery}
            onReportIssue={handleReportIssue}
            onPayOrder={openCheckoutForOrder}
            onCancelOrder={handleCancelOrder}
            showToast={showToast}
            savedIds={savedIds}
          />
        )}
        {screen === "notifications" && (
          <Notifications
            showToast={showToast}
            notifications={notifications}
            onMarkRead={handleMarkNotificationRead}
            onMarkAllRead={handleMarkAllRead}
          />
        )}
        {screen === "checkout" && checkoutOrder && (
          <Checkout
            key={checkoutOrder.order.id}
            order={checkoutOrder.order}
            product={checkoutOrder.product}
            qty={checkoutOrder.qty}
            onPay={handlePayOrder}
            user={user}
            availableCredit={availableCredit}
            showToast={showToast}
            go={go}
          />
        )}
          </motion.div>
        </AnimatePresence>
      </main>

      <AnimatePresence>
        {product && (
          <ProductDetail
            key={product.id}
            product={product}
            onClose={() => setProduct(null)}
            go={go}
            onBuyNow={buyNow}
            onAddToCart={handleAddToCart}
            onContact={handleContactSeller}
            onViewSeller={handleViewSeller}
            savedIds={savedIds}
            onToggleSaved={handleToggleSaved}
            myLocation={myLocation}
            onReportProduct={handleReportProduct}
            showToast={showToast}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {viewedSeller && (
          <SellerProfile
            key={viewedSeller}
            profile={viewedSellerProfile}
            loading={viewedSellerLoading}
            error={viewedSellerError}
            onBack={closeSellerProfile}
            onOpenProduct={handleOpenProductFromSeller}
            onContact={handleContactSeller}
            myLocation={myLocation}
            viewerSellerId={mySellerId}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {activeThread && (
          <Thread
            key={activeThread.id}
            conversationId={activeThread.id}
            otherParty={activeThread.otherParty}
            messages={threadMessages}
            loading={threadLoading}
            onBack={() => {
              threadRequestRef.current++;
              setActiveThread(null);
              // Nothing else refreshes the Messages LIST while a thread is
              // open — a sent or newly-polled-in message only ever updates
              // threadMessages above, so without this the list kept
              // showing whatever lastMessage/lastMessageAt/unreadCount
              // snapshot it had from before this thread was opened, stale
              // until the user happened to leave Messages and come back
              // (see navigateTo's "messages" case, the only other place
              // this list refetches).
              api.getConversations().then(setConversations).catch(() => {});
            }}
            onSend={handleSendMessage}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {activeTicket && (
          <Thread
            key={activeTicket.id}
            conversationId={activeTicket.id}
            otherParty={{ name: activeTicket.subject || "Support" }}
            messages={ticketMessages}
            loading={ticketLoading}
            onBack={() => {
              ticketRequestRef.current++;
              setActiveTicket(null);
            }}
            onSend={handleSendTicketMessage}
          />
        )}
      </AnimatePresence>

      <nav className="fixed bottom-0 left-0 right-0 z-30 px-6 pb-6 pt-2 flex justify-center">
        <div
          className="flex items-center gap-1 rounded-full shadow-2xl px-3 py-2.5"
          style={{ background: "linear-gradient(135deg,#1E1B4B,#3B1874)" }}
        >
          {TABS.map((t) => {
            const activeKey = ["account", "notifications", "accountDetails", "notifPrefs", "help", "about", "becomeSeller"].includes(screen)
              ? "profile"
              : screen;
            const active = activeKey === t.key;
            return (
              <button
                key={t.key}
                onClick={() => go(t.key)}
                aria-label={t.label}
                className="relative w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-all"
                style={active ? { background: "linear-gradient(135deg,#FCD34D,#F59E0B)" } : {}}
              >
                <t.icon size={18} className={active ? "text-[#3B1874]" : "text-white/70"} strokeWidth={active ? 2.3 : 1.8} />
                {t.key === "admin" && adminAlertCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#E64980] text-white text-[9px] font-bold flex items-center justify-center">
                    {adminAlertCount > 9 ? "9+" : adminAlertCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
