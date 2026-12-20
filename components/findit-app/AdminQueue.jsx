"use client";

import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import { motion } from "motion/react";
import { ClipboardList, Clock, CheckCircle2, Check, X, AlertTriangle, ShieldCheck, MessageSquareText, UserPlus, PackageX, Link2, RefreshCw, BadgeCheck, HelpCircle, ExternalLink, LayoutGrid, Users, Store, CreditCard, ChevronRight, Search, ChevronLeft, Ban, Settings2, Tag, Plus, ShieldAlert, MessageCircle, BarChart3, Bell, LogOut, Zap, Gift, Megaphone } from "lucide-react";
import { Pill } from "./shared";
import { api } from "./api";
import { naira } from "./data";
import { SELLER_TYPES } from "@/lib/sellerVerificationLevels";
import { ADMIN_ROLES, hasAdminPermission } from "@/lib/adminRolesLevels";
import { normalizeE164 } from "@/lib/phone";
import { SPRING_BOUNCY, wiggleIn } from "./motion";

// AdminQueue is an admin tool (Group B) — entrances and icon pop get a
// livelier SPRING_BOUNCY curve for personality, but scale-only (no rotate),
// and every approve/reject/suspend/promote/demote action below keeps its
// plain press feedback untouched — this screen changes real account and
// moderation state.
const BOUNCE_CONTAINER = { hidden: {}, visible: { transition: { staggerChildren: 0.04 } } };
const BOUNCE_ITEM = {
  hidden: { opacity: 0, y: 14, scale: 0.9 },
  visible: { opacity: 1, y: 0, scale: 1, transition: SPRING_BOUNCY },
};
const bouncyPress = { whileTap: { scale: 0.95 }, transition: SPRING_BOUNCY };

function describeAction(a) {
  if (a.action === "seller.approved") return `Approved seller "${a.detail?.sellerName ?? a.targetId}"`;
  if (a.action === "seller.rejected") return `Rejected seller "${a.detail?.sellerName ?? a.targetId}"${a.detail?.reason ? `: ${a.detail.reason}` : ""}`;
  if (a.action === "seller.suspended") return `Suspended seller "${a.detail?.sellerName ?? a.targetId}"${a.detail?.reason ? `: ${a.detail.reason}` : ""}`;
  if (a.action === "user.promoted_admin") return `Made "${a.detail?.name ?? a.targetId}" an admin`;
  if (a.action === "user.demoted_admin") return `Removed "${a.detail?.name ?? a.targetId}"'s admin access`;
  if (a.action === "user.suspended") return `Suspended account "${a.detail?.name ?? a.targetId}"${a.detail?.reason ? `: ${a.detail.reason}` : ""}`;
  if (a.action === "user.reactivated") return `Reactivated account "${a.detail?.name ?? a.targetId}"`;
  if (a.action === "order.refunded") return `Refunded the buyer for "${a.detail?.item ?? a.targetId}"`;
  if (a.action === "order.payment_released") return `Released payment to ${a.detail?.seller ?? "the seller"} for "${a.detail?.item ?? a.targetId}"`;
  if (a.action === "admin_session_started") return a.detail?.issuedSession ? "Signed in on the staff screen" : "Opened an admin session";
  if (a.action === "admin_session_ended") return "Left admin mode";
  if (a.action === "moderation_rule.created") return `Added moderation rule "${a.detail?.keyword ?? a.targetId}"`;
  if (a.action === "moderation_rule.updated") return `Updated moderation rule "${a.detail?.keyword ?? a.targetId}"`;
  if (a.action === "product.moderated") {
    const name = a.detail?.name ?? a.targetId;
    if (a.detail?.status === "removed") return `Removed listing "${name}"${a.detail?.reason ? `: ${a.detail.reason}` : ""}`;
    if (a.detail?.status === "under_review") return `Flagged listing "${name}" for review${a.detail?.reason ? `: ${a.detail.reason}` : ""}`;
    return `Restored listing "${name}"`;
  }
  if (a.action === "product_report.resolved") return `${a.detail?.outcome === "dismissed" ? "Dismissed" : "Resolved"} a report on "${a.detail?.productName ?? a.targetId}"`;
  return `${a.action} (${a.targetType} ${a.targetId})`;
}

function TeamAccess({ onLookupUser, onPromoteToAdmin, onDemoteFromAdmin, currentAdminId, showToast }) {
  const [phone, setPhone] = useState("");
  const [result, setResult] = useState(undefined); // undefined = not searched, null = not found, user = found
  const [looking, setLooking] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState(null);
  const [newAdminRole, setNewAdminRole] = useState("super_admin");

  const findAccount = async () => {
    if (phone.trim().length < 8 || looking) return;
    setLooking(true);
    setError(null);
    setResult(undefined);
    try {
      setResult((await onLookupUser(phone.trim())) ?? null);
    } catch (err) {
      setError(err.message || "Couldn't look that up — try again.");
    } finally {
      setLooking(false);
    }
  };

  const promote = async () => {
    if (!result || acting) return;
    setActing(true);
    setError(null);
    try {
      const updated = await onPromoteToAdmin(phone.trim(), newAdminRole);
      setResult(updated);
      showToast?.(`${updated.name} is now an admin.`, "success");
    } catch (err) {
      setError(err.message || "Couldn't promote that account.");
    } finally {
      setActing(false);
    }
  };

  const demote = async () => {
    if (!result || acting) return;
    setActing(true);
    setError(null);
    try {
      const updated = await onDemoteFromAdmin(phone.trim());
      setResult(updated);
      showToast?.(`${updated.name}'s admin access was removed.`, "success");
    } catch (err) {
      setError(err.message || "Couldn't remove that account's admin access.");
    } finally {
      setActing(false);
    }
  };

  const isSelf = result && result.id === currentAdminId;

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4">
      <div className="flex gap-2">
        <input
          type="tel"
          value={phone}
          onChange={(e) => { setPhone(e.target.value); setResult(undefined); setError(null); }}
          placeholder="Teammate's phone number"
          className="flex-1 min-w-0 border border-[#ECE9F7] rounded-xl px-3 py-2.5 text-[13px] outline-none focus:border-[#7C3AED]"
        />
        <button
          onClick={findAccount}
          disabled={phone.trim().length < 8 || looking}
          className="text-[12.5px] font-semibold text-white px-4 rounded-xl disabled:opacity-40 shrink-0"
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          {looking ? "Searching…" : "Find account"}
        </button>
      </div>

      {error && <p className="text-[12px] text-[#E64980] mt-2">{error}</p>}

      {result === null && (
        <p className="text-[12px] text-[#6B6483] mt-2">
          No FindIt account with that phone number yet — they need to sign up first.
        </p>
      )}

      {result && result.role !== "admin" && (
        <div className="mt-3">
          <label className="block text-[10.5px] font-medium text-[#514B67] mb-1">Admin role to grant</label>
          <select
            value={newAdminRole}
            onChange={(e) => setNewAdminRole(e.target.value)}
            className="w-full border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12px] outline-none"
          >
            {ADMIN_ROLES.map((r) => (
              <option key={r.value} value={r.value}>{r.label} — {r.description}</option>
            ))}
          </select>
        </div>
      )}

      {result && (
        <div className="mt-3 bg-[#F5F2FC] rounded-xl px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[#1E1B4B]">{result.name}</p>
              <p className="text-[11px] text-[#6B6483]">
                {result.role === "admin"
                  ? `Admin · ${ADMIN_ROLES.find((r) => r.value === result.adminRole)?.label || result.adminRole}`
                  : result.role === "seller" ? "Seller account" : "Buyer account"}
              </p>
            </div>
            {result.role !== "admin" && (
              <button
                onClick={promote}
                disabled={acting}
                className="text-[12px] font-semibold text-white px-3.5 py-2 rounded-full disabled:opacity-40 shrink-0"
                style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
              >
                {acting ? "Promoting…" : "Promote to admin"}
              </button>
            )}
            {result.role === "admin" && !isSelf && (
              <button
                onClick={demote}
                disabled={acting}
                className="text-[12px] font-semibold text-[#E64980] bg-white border border-[#ECE9F7] px-3.5 py-2 rounded-full disabled:opacity-40 shrink-0"
              >
                {acting ? "Removing…" : "Remove admin access"}
              </button>
            )}
          </div>
          {result.role === "admin" && isSelf && (
            <p className="text-[11px] text-[#8A8372] mt-2">
              This is your own account — ask another admin to remove your access.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

const BROADCAST_AUDIENCES = [
  { value: "all", label: "All users" },
  { value: "buyers", label: "Buyers only" },
  { value: "sellers", label: "Sellers only" },
];

// Fans out a real notification via the exact same notifications
// table/preference every other notification in this app already writes to
// (see lib/broadcast.ts) — no new delivery mechanism, and a recipient who
// turned notifications off never gets one. Super-admin only, same as
// promoting/demoting an admin above: reaching every user at once is
// categorically more sensitive than any single permission domain.
function BroadcastForm({ onSendBroadcast, showToast }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState("all");
  const [sending, setSending] = useState(false);

  const send = async (e) => {
    e.preventDefault();
    if (!title.trim() || !body.trim() || sending) return;
    setSending(true);
    try {
      const result = await onSendBroadcast(title.trim(), body.trim(), audience);
      showToast?.(`Sent to ${result.recipientCount} recipient${result.recipientCount === 1 ? "" : "s"}.`);
      setTitle("");
      setBody("");
    } catch (err) {
      showToast?.(err.message || "Couldn't send that announcement.", "error");
    } finally {
      setSending(false);
    }
  };

  return (
    <form onSubmit={send} className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 space-y-2.5">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Announcement title"
        maxLength={200}
        className="w-full border border-[#ECE9F7] rounded-lg px-3 py-2 text-[13px] outline-none"
      />
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="What do you want to tell them?"
        rows={3}
        maxLength={2000}
        className="w-full border border-[#ECE9F7] rounded-lg px-3 py-2 text-[13px] outline-none resize-none"
      />
      <div className="flex items-center gap-2">
        <select
          value={audience}
          onChange={(e) => setAudience(e.target.value)}
          className="flex-1 border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12.5px] outline-none"
        >
          {BROADCAST_AUDIENCES.map((a) => (
            <option key={a.value} value={a.value}>{a.label}</option>
          ))}
        </select>
        <button
          type="submit"
          disabled={!title.trim() || !body.trim() || sending}
          className="text-white text-[12.5px] font-semibold px-4 py-2 rounded-xl disabled:opacity-40 shrink-0"
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          {sending ? "Sending…" : "Send"}
        </button>
      </div>
    </form>
  );
}

// Orders where a buyer said something went wrong. FindIt is holding their
// money until someone here decides, so this sits above everything else.
function ReportedProblems({ orders, onResolve }) {
  const [acting, setActing] = useState(null);

  const resolve = async (orderId, outcome) => {
    setActing(orderId);
    try {
      await onResolve(orderId, outcome);
    } catch {
      // MainApp surfaced a toast
    } finally {
      setActing(null);
    }
  };

  if (orders.length === 0) {
    return <p className="text-[12px] text-[#6B6483] mb-7">No reported problems — every payment is either held or settled.</p>;
  }

  return (
    <motion.div className="space-y-3 mb-7" initial="hidden" animate="visible" variants={BOUNCE_CONTAINER}>
      {orders.map((o) => (
        <motion.div key={o.id} variants={BOUNCE_ITEM} className="bg-white border border-[#F5D9A8] rounded-[20px] p-4 shadow-sm shadow-[#4C1D95]/5">
          <div className="flex items-start justify-between mb-1">
            <div>
              <p className="text-[13px] font-semibold text-[#1E1B4B]">{o.item}</p>
              <p className="text-[11px] text-[#6B6483]">{o.seller} · {naira(o.price)} · {o.id}</p>
            </div>
            <Pill tone="gold"><AlertTriangle size={11} /> Payment held</Pill>
          </div>
          <p className="text-[12px] text-[#514B67] bg-[#FDF6EC] rounded-xl px-3 py-2 my-2.5">“{o.issueNote}”</p>
          <p className="text-[11px] text-[#6B6483] mb-3">
            Reported {o.issueReportedAt ? new Date(o.issueReportedAt).toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : "recently"}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => resolve(o.id, "refunded")}
              disabled={acting !== null}
              className={`flex-1 text-white text-[12px] font-semibold py-2 rounded-xl ${acting !== null ? "opacity-60" : ""}`}
              style={{ background: "linear-gradient(135deg,#F59E0B,#D97706)" }}
            >
              {acting === o.id ? "Working…" : "Refund the buyer"}
            </button>
            <button
              onClick={() => resolve(o.id, "released")}
              disabled={acting !== null}
              className={`flex-1 bg-white border border-[#ECE9F7] text-[#6B6483] text-[12px] font-semibold py-2 rounded-xl ${acting !== null ? "opacity-60" : ""}`}
            >
              Pay the seller
            </button>
          </div>
        </motion.div>
      ))}
    </motion.div>
  );
}

// Step D (verification) + Step B (backfill) of the seller_id migration —
// see the migration strategy this was built against. "Check status" and
// "Preview" only ever read; "Apply" only ever writes matched rows, and only
// after a preview exists so nobody can apply blind.
function SellerIdentityMigration({ onCheckStatus, onPreview, onApply, showToast }) {
  const [status, setStatus] = useState(null);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(null); // "status" | "preview" | "apply" | null

  const TABLES = ["products", "orders", "offers"];

  const runStatus = async () => {
    setLoading("status");
    try {
      setStatus(await onCheckStatus());
    } catch (err) {
      showToast?.(err.message || "Couldn't load the status report.", "error");
    } finally {
      setLoading(null);
    }
  };

  const runPreview = async () => {
    setLoading("preview");
    try {
      setPreview(await onPreview());
    } catch (err) {
      showToast?.(err.message || "Couldn't preview the backfill.", "error");
    } finally {
      setLoading(null);
    }
  };

  const runApply = async () => {
    setLoading("apply");
    try {
      const result = await onApply();
      const total = TABLES.reduce((sum, t) => sum + (result[t]?.appliedCount ?? 0), 0);
      showToast?.(`Backfilled seller_id on ${total} row${total === 1 ? "" : "s"}.`);
      setPreview(null); // state changed — force a fresh preview before applying again
      setStatus(await onCheckStatus());
    } catch (err) {
      showToast?.(err.message || "Couldn't apply the backfill.", "error");
    } finally {
      setLoading(null);
    }
  };

  const totalMatched = preview ? TABLES.reduce((sum, t) => sum + (preview[t]?.matchedCount ?? 0), 0) : 0;

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-7">
      <div className="flex items-center justify-between mb-1">
        <p className="text-[12px] text-[#6B6483]">
          Reliable seller identity for listings, orders and offers — additive only, nothing existing changes until you review and apply.
        </p>
      </div>

      <div className="flex gap-2 mt-3 mb-3">
        <button
          onClick={runStatus}
          disabled={loading !== null}
          className={`flex items-center gap-1.5 text-[12px] font-semibold px-3.5 py-2 rounded-xl border border-[#ECE9F7] text-[#1E1B4B] ${loading !== null ? "opacity-60" : ""}`}
        >
          <RefreshCw size={12} className={loading === "status" ? "animate-spin" : ""} /> Check status
        </button>
        <button
          onClick={runPreview}
          disabled={loading !== null}
          className={`flex items-center gap-1.5 text-[12px] font-semibold px-3.5 py-2 rounded-xl border border-[#ECE9F7] text-[#1E1B4B] ${loading !== null ? "opacity-60" : ""}`}
        >
          {loading === "preview" ? "Previewing…" : "Preview backfill"}
        </button>
        {preview && (
          <button
            onClick={runApply}
            disabled={loading !== null || totalMatched === 0}
            className={`flex items-center gap-1.5 text-white text-[12px] font-semibold px-3.5 py-2 rounded-xl ${loading !== null || totalMatched === 0 ? "opacity-40" : ""}`}
            style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
          >
            {loading === "apply" ? "Applying…" : `Apply backfill (${totalMatched})`}
          </button>
        )}
      </div>

      {status && (
        <div className="space-y-1.5 mb-3">
          {TABLES.map((t) => {
            const r = status[t];
            if (!r) return null;
            return (
              <div key={t} className="flex items-center justify-between text-[11px] text-[#514B67] bg-[#F5F2FC] rounded-lg px-2.5 py-1.5">
                <span className="capitalize font-medium">{t}</span>
                <span>
                  {r.withSellerId}/{r.total} have seller_id
                  {r.mismatched.length > 0 && (
                    <span className="text-[#E64980] font-semibold"> · {r.mismatched.length} mismatched</span>
                  )}
                </span>
              </div>
            );
          })}
          <p className="text-[10px] text-[#8A8372]">Orphaned relationships: {status.orphanedRelationships}</p>
        </div>
      )}

      {preview && (
        <div className="space-y-2 pt-2 border-t border-[#ECE9F7]">
          {TABLES.map((t) => {
            const p = preview[t];
            if (!p) return null;
            return (
              <div key={t} className="text-[11px] text-[#514B67]">
                <p className="font-medium capitalize mb-1">{t}: {p.matchedCount} safe to backfill{p.appliedCount ? ` (${p.appliedCount} already applied)` : ""}</p>
                {p.ambiguous.length > 0 && (
                  <p className="text-[#D97706] pl-2">
                    Ambiguous — needs a rename to resolve: {p.ambiguous.map((a) => `"${a.sellerName}" (${a.candidateCount} accounts, ${a.rowCount} rows)`).join(", ")}
                  </p>
                )}
                {p.unmatched.length > 0 && (
                  <p className="text-[#6B6483] pl-2">
                    No matching account: {p.unmatched.map((u) => `"${u.sellerName}" (${u.rowCount} rows)`).join(", ")}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Link-evidence rows (kind "social_link"/"business_page") store whatever
// free text a seller typed — SellerOnboarding never required a real URL, so
// this is frequently a bare phone number ("07057179723") or an @handle
// ("@seph_sential") rather than something an <a href> can open. Used as-is,
// tapping it navigates within this same app to that nonsense relative path
// instead of opening WhatsApp/Instagram, which an admin sees as FindIt's
// own "you're offline" screen rather than the evidence they tapped for.
function evidenceHref(ev) {
  const value = (ev.textValue || "").trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;

  const label = `${ev.note || ""} ${ev.kind || ""}`.toLowerCase();
  if (label.includes("whatsapp")) return `https://wa.me/${normalizeE164(value).replace("+", "")}`;
  if (label.includes("instagram")) return `https://instagram.com/${value.replace(/^@/, "")}`;
  // Anything else missing a scheme is most likely a bare domain.
  return `https://${value}`;
}

// The richer trust-verification queue — separate from the basic pending/
// approved/rejected account gate above (that one controls whether a seller
// can transact at all; this one drives the public New/Verified/Trusted
// badge). Evidence images are short-lived signed URLs generated fresh on
// every load of this queue — never stored, never public.
function VerificationSubmissions({ submissions, failed, onRetry, onReview, showToast }) {
  const [reviewingId, setReviewingId] = useState(null);
  const [reasonPromptFor, setReasonPromptFor] = useState(null); // { sellerId, action } | null
  const [reason, setReason] = useState("");
  // sellerId -> Set of evidence indices actually opened. Approve stays
  // disabled until every evidence item for that submission has been
  // opened at least once — otherwise "the evidence is on the page" and
  // "an admin looked at it" are two different things, and only the first
  // one was previously enforced.
  const [viewedEvidence, setViewedEvidence] = useState({});

  const markEvidenceViewed = (sellerId, index) => {
    setViewedEvidence((prev) => {
      const next = new Set(prev[sellerId]);
      next.add(index);
      return { ...prev, [sellerId]: next };
    });
  };

  const act = async (sellerId, action, actionReason) => {
    setReviewingId(sellerId);
    try {
      await onReview(sellerId, action, actionReason);
      setReasonPromptFor(null);
      setReason("");
    } catch {
      // MainApp already surfaced a toast
    } finally {
      setReviewingId(null);
    }
  };

  // Distinct from "0 submissions" on purpose — same reasoning as
  // AlertsCenter's own failed state: a failed fetch used to read as "no
  // verification submissions waiting on review," which is worse than no
  // queue at all, since an admin trusting that false all-clear means a
  // real seller's verification just sits unreviewed with nothing telling
  // anyone a fetch actually failed.
  if (failed) {
    return (
      <div className="flex items-start gap-3 bg-[#FDF0F4] rounded-xl p-3 mb-7">
        <AlertTriangle size={15} className="text-[#E64980] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-[12px] text-[#514B67] mb-2">
            Couldn&rsquo;t load verification submissions — this isn&rsquo;t the same as &ldquo;none waiting.&rdquo;
          </p>
          <button onClick={onRetry} className="text-[11.5px] font-semibold text-[#E64980]">
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (submissions.length === 0) {
    return <p className="text-[12px] text-[#6B6483] mb-7">No verification submissions waiting on review.</p>;
  }

  return (
    <motion.div className="space-y-3 mb-7" initial="hidden" animate="visible" variants={BOUNCE_CONTAINER}>
      {submissions.map(({ sellerId, sellerName, phone, overview }) => {
        const viewedCount = viewedEvidence[sellerId]?.size || 0;
        const allEvidenceViewed = overview.evidence.length === 0 || viewedCount >= overview.evidence.length;
        return (
        <motion.div key={sellerId} variants={BOUNCE_ITEM} className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 shadow-sm shadow-[#4C1D95]/5">
          <div className="flex items-center justify-between mb-1">
            <p className="text-[13px] font-semibold text-[#1E1B4B]">{sellerName}</p>
            {overview.status === "needs_info" ? (
              <Pill tone="gold"><HelpCircle size={11} /> Needs info</Pill>
            ) : (
              <Pill tone="gold"><Clock size={11} /> Pending</Pill>
            )}
          </div>
          <p className="text-[11px] text-[#6B6483] mb-2">
            {phone || "No phone on file"} · {SELLER_TYPES.find((t) => t.value === overview.sellerType)?.label || "Seller type not set"} · {overview.category}
          </p>

          <div className="grid grid-cols-2 gap-2 text-[11px] text-[#514B67] bg-[#F5F2FC] rounded-xl p-3 mb-3">
            <div><span className="text-[#8A8372]">Location:</span> {[overview.publicArea, overview.publicCity, overview.publicState].filter(Boolean).join(", ") || "—"}</div>
            <div><span className="text-[#8A8372]">Physical store:</span> {overview.hasPhysicalStore ? "Yes" : "No"}</div>
            {overview.hasPhysicalStore && overview.shopAddress && (
              <div className="col-span-2"><span className="text-[#8A8372]">Shop address (private):</span> {overview.shopAddress}</div>
            )}
            {overview.description && <div className="col-span-2"><span className="text-[#8A8372]">Description:</span> {overview.description}</div>}
          </div>

          {overview.evidence.length > 0 && (
            <div className="mb-3">
              <p className="text-[10.5px] font-semibold text-[#8A8372] uppercase tracking-wide mb-1.5">
                Evidence{" "}
                {!allEvidenceViewed && (
                  <span className="text-[#B45309] font-semibold">
                    — open all {overview.evidence.length} to enable Approve ({viewedCount}/{overview.evidence.length} viewed)
                  </span>
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                {overview.evidence.map((ev, i) => {
                  const viewed = viewedEvidence[sellerId]?.has(i);
                  return ev.url ? (
                    <a
                      key={i}
                      href={ev.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => markEvidenceViewed(sellerId, i)}
                      className={`relative w-16 h-16 rounded-lg overflow-hidden border ${viewed ? "border-[#7C3AED]" : "border-[#ECE9F7]"}`}
                    >
                      <Image src={ev.url} alt={ev.kind} fill sizes="64px" className="object-cover" />
                      {viewed && (
                        <div className="absolute bottom-0.5 right-0.5 bg-[#7C3AED] rounded-full p-0.5">
                          <Check size={9} className="text-white" />
                        </div>
                      )}
                    </a>
                  ) : (
                    <a
                      key={i}
                      href={evidenceHref(ev)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => markEvidenceViewed(sellerId, i)}
                      className={`flex items-center gap-1 text-[11px] font-medium text-[#7C3AED] bg-white border rounded-lg px-2 py-1.5 ${viewed ? "border-[#7C3AED]" : "border-[#ECE9F7]"}`}
                    >
                      {viewed && <Check size={10} />}
                      {ev.note || ev.kind} <ExternalLink size={10} />
                    </a>
                  );
                })}
              </div>
            </div>
          )}

          {reasonPromptFor?.sellerId === sellerId ? (
            <div className="space-y-2">
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                placeholder={reasonPromptFor.action === "needs_info" ? "What's missing?" : "Why isn't this approved?"}
                className="w-full border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12px] outline-none resize-none"
              />
              <div className="flex gap-2">
                <button
                  onClick={() => act(sellerId, reasonPromptFor.action, reason)}
                  disabled={!reason.trim() || reviewingId !== null}
                  className="flex-1 text-white text-[12px] font-semibold py-2 rounded-xl disabled:opacity-40"
                  style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
                >
                  {reviewingId === sellerId ? "Sending…" : "Send"}
                </button>
                <button onClick={() => { setReasonPromptFor(null); setReason(""); }} className="px-3 text-[12px] font-semibold text-[#6B6483] border border-[#ECE9F7] rounded-xl">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <button
                onClick={() => act(sellerId, "approved", null)}
                disabled={reviewingId !== null || !allEvidenceViewed}
                title={!allEvidenceViewed ? "Open every piece of evidence before approving" : undefined}
                className="flex-1 flex items-center justify-center gap-1.5 text-white text-[12px] font-semibold py-2 rounded-xl disabled:opacity-60"
                style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
              >
                <BadgeCheck size={13} /> {reviewingId === sellerId ? "Working…" : "Approve"}
              </button>
              <button
                onClick={() => setReasonPromptFor({ sellerId, action: "needs_info" })}
                disabled={reviewingId !== null}
                className="flex-1 bg-white border border-[#ECE9F7] text-[#514B67] text-[12px] font-semibold py-2 rounded-xl disabled:opacity-60"
              >
                Need more info
              </button>
              <button
                onClick={() => setReasonPromptFor({ sellerId, action: "rejected" })}
                disabled={reviewingId !== null}
                className="flex-1 bg-white border border-[#ECE9F7] text-[#E64980] text-[12px] font-semibold py-2 rounded-xl disabled:opacity-60"
              >
                Reject
              </button>
            </div>
          )}
        </motion.div>
        );
      })}
    </motion.div>
  );
}

// The basic account lifecycle gate — separate from the richer trust
// verification queue below. This is what actually controls whether a
// seller can list/offer/upload (see assertSellerCanTransact in
// lib/repo.ts): pending and suspended both restrict it now, not just
// rejected, so these buttons have a real effect the moment they're clicked.
function SellerAccountList({ sellers, onStatusChange }) {
  const [actingId, setActingId] = useState(null);
  const [reasonPromptFor, setReasonPromptFor] = useState(null); // { id, status } | null
  const [reason, setReason] = useState("");

  const act = async (id, status, actionReason) => {
    setActingId(id);
    try {
      await onStatusChange(id, status, actionReason);
      setReasonPromptFor(null);
      setReason("");
    } catch {
      // MainApp already surfaced a toast
    } finally {
      setActingId(null);
    }
  };

  const STATUS_PILL = {
    pending: <Pill tone="gold"><Clock size={11} /> Pending</Pill>,
    approved: <Pill tone="green"><CheckCircle2 size={11} /> Approved</Pill>,
    rejected: <Pill tone="red"><X size={11} /> Rejected</Pill>,
    suspended: <Pill tone="red"><AlertTriangle size={11} /> Suspended</Pill>,
  };

  return (
    <motion.div className="space-y-3 mb-7" initial="hidden" animate="visible" variants={BOUNCE_CONTAINER}>
      {sellers.map((s) => (
        <motion.div key={s.id} variants={BOUNCE_ITEM} className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 shadow-sm shadow-[#4C1D95]/5">
          <div className="flex items-center justify-between mb-1">
            <p className="text-[13px] font-semibold text-[#1E1B4B]">{s.name}</p>
            {STATUS_PILL[s.status]}
          </div>
          <p className="text-[11px] text-[#6B6483] mb-1">{s.phone || "No phone on file"} · Applied {new Date(s.createdAt).toLocaleDateString("en-NG")}</p>
          {typeof s.activeProductCount === "number" && (
            <p className="text-[11px] text-[#8A8372] mb-2">
              {s.planName || "Free Seller"} · {s.activeProductCount} active listing{s.activeProductCount === 1 ? "" : "s"}
            </p>
          )}
          {/* The seller's dedicated storefront. Shown to admins whatever the
              plan says, because a suspended or downgraded store still needs
              to be findable here — the public page is gated separately. */}
          {s.storeSlug && (
            <p className="text-[11px] text-[#8A8372] mb-2">
              Store:{" "}
              <a href={`/store/${s.storeSlug}`} target="_blank" rel="noreferrer" className="text-[#7C3AED] font-medium">
                /store/{s.storeSlug}
              </a>
              {s.storeSlugClaimedAt && ` · since ${new Date(s.storeSlugClaimedAt).toLocaleDateString("en-NG")}`}
            </p>
          )}
          {s.statusReason && (s.status === "rejected" || s.status === "suspended") && (
            <p className="text-[11px] text-[#514B67] bg-[#FDF0F4] rounded-lg px-2.5 py-1.5 mb-2">Reason: {s.statusReason}</p>
          )}

          {reasonPromptFor?.id === s.id ? (
            <div className="space-y-2">
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                placeholder={reasonPromptFor.status === "suspended" ? "Why is this seller being suspended?" : "Why isn't this seller approved?"}
                className="w-full border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12px] outline-none resize-none"
              />
              <div className="flex gap-2">
                <button
                  onClick={() => act(s.id, reasonPromptFor.status, reason)}
                  disabled={!reason.trim() || actingId !== null}
                  className="flex-1 text-white text-[12px] font-semibold py-2 rounded-xl disabled:opacity-40"
                  style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
                >
                  {actingId === s.id ? "Sending…" : "Confirm"}
                </button>
                <button onClick={() => { setReasonPromptFor(null); setReason(""); }} className="px-3 text-[12px] font-semibold text-[#6B6483] border border-[#ECE9F7] rounded-xl">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              {s.status === "pending" && (
                <>
                  <button onClick={() => act(s.id, "approved")} disabled={actingId !== null} className="flex-1 text-white text-[12px] font-semibold py-2 rounded-xl disabled:opacity-60" style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}>Approve</button>
                  <button onClick={() => setReasonPromptFor({ id: s.id, status: "rejected" })} disabled={actingId !== null} className="flex-1 bg-white border border-[#ECE9F7] text-[#E64980] text-[12px] font-semibold py-2 rounded-xl disabled:opacity-60">Reject</button>
                </>
              )}
              {s.status === "approved" && (
                <button onClick={() => setReasonPromptFor({ id: s.id, status: "suspended" })} disabled={actingId !== null} className="flex-1 bg-white border border-[#ECE9F7] text-[#E64980] text-[12px] font-semibold py-2 rounded-xl disabled:opacity-60">Suspend</button>
              )}
              {(s.status === "suspended" || s.status === "rejected") && (
                <button onClick={() => act(s.id, "approved")} disabled={actingId !== null} className="flex-1 text-white text-[12px] font-semibold py-2 rounded-xl disabled:opacity-60" style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}>
                  {actingId === s.id ? "Working…" : "Reactivate"}
                </button>
              )}
            </div>
          )}
        </motion.div>
      ))}
    </motion.div>
  );
}

// Every number here comes straight from /api/admin/overview, which only
// computes (and only returns) a section when the requesting admin's role
// actually grants that permission domain — a scoped admin never even
// receives counts outside their own domains, let alone sees them rendered.
// A card only navigates to another tab when a real, working screen exists
// there; a stat with nowhere real to send an admin (like the 30-day churn
// counts below) renders as a plain number instead of a dead link.
function StatCard({ label, value, onClick }) {
  const MotionTag = onClick ? motion.button : motion.div;
  return (
    <MotionTag
      onClick={onClick}
      variants={BOUNCE_ITEM}
      {...(onClick ? bouncyPress : {})}
      className={`bg-white border border-[#ECE9F7] rounded-xl px-3.5 py-3 text-left ${onClick ? "hover:border-[#D8CFF5] cursor-pointer" : ""}`}
    >
      <div className="flex items-center justify-between gap-1">
        <p className="text-[19px] font-bold text-[#1E1B4B]" style={{ fontFamily: "var(--font-fraunces), Fraunces, serif" }}>{value}</p>
        {onClick && <ChevronRight size={14} className="text-[#A79FC7]" />}
      </div>
      <p className="text-[10.5px] text-[#6B6483] mt-0.5">{label}</p>
    </MotionTag>
  );
}

function OverviewSection({ icon: Icon, title, children }) {
  return (
    <div className="mb-6">
      <p className="text-[11px] font-semibold text-[#8A8372] uppercase tracking-wide mb-2 flex items-center gap-1.5">
        <Icon size={12} /> {title}
      </p>
      <motion.div className="grid grid-cols-2 gap-2.5" initial="hidden" animate="visible" variants={BOUNCE_CONTAINER}>
        {children}
      </motion.div>
    </div>
  );
}

function AdminOverview({ overview, onNavigate }) {
  if (!overview) {
    return <p className="text-[12px] text-[#6B6483]">Loading overview…</p>;
  }
  const hasAnySection = overview.users || overview.sellers || overview.verification || overview.moderation || overview.finance;
  if (!hasAnySection) {
    return <p className="text-[12px] text-[#6B6483]">Your admin role doesn't have any dashboard stats yet.</p>;
  }
  return (
    <div>
      {overview.sellers && (
        <OverviewSection icon={Store} title="Sellers">
          <StatCard label="Pending review" value={overview.sellers.pending} onClick={() => onNavigate("sellers")} />
          <StatCard label="Approved" value={overview.sellers.approved} onClick={() => onNavigate("sellers")} />
          <StatCard label="Suspended" value={overview.sellers.suspended} onClick={() => onNavigate("sellers")} />
          <StatCard label="Rejected" value={overview.sellers.rejected} onClick={() => onNavigate("sellers")} />
        </OverviewSection>
      )}

      {overview.verification && (
        <OverviewSection icon={BadgeCheck} title="Trust verification">
          <StatCard label="Pending" value={overview.verification.pending} onClick={() => onNavigate("verification")} />
          <StatCard label="Needs info" value={overview.verification.needsInfo} onClick={() => onNavigate("verification")} />
        </OverviewSection>
      )}

      {overview.moderation && (
        <OverviewSection icon={PackageX} title="Disputes & moderation">
          <StatCard label="Payments held on a reported problem" value={overview.moderation.openDisputes} onClick={() => onNavigate("sellers")} />
          <StatCard label="Flagged products" value={overview.moderation.flaggedProducts} onClick={() => onNavigate("moderation")} />
          <StatCard label="Reported products" value={overview.moderation.reportedProducts} onClick={() => onNavigate("moderation")} />
        </OverviewSection>
      )}

      {overview.users && (
        <OverviewSection icon={Users} title="Users">
          <StatCard label="Total accounts" value={overview.users.total} onClick={() => onNavigate("users")} />
          <StatCard label="Buyers" value={overview.users.buyers} onClick={() => onNavigate("users")} />
          <StatCard label="Seller accounts" value={overview.users.sellers} onClick={() => onNavigate("users")} />
          <StatCard label="Suspended" value={overview.users.suspended} onClick={() => onNavigate("users")} />
        </OverviewSection>
      )}

      {overview.finance && (
        <OverviewSection icon={CreditCard} title="Subscriptions">
          <StatCard label="Paid store plans" value={overview.finance.paidStoreSubscriptions} onClick={() => onNavigate("plans")} />
          <StatCard label="Free store plans" value={overview.finance.freeStoreSubscriptions} onClick={() => onNavigate("plans")} />
          <StatCard label="FindIt Pro (buyers)" value={overview.finance.activePlatformSubscriptions} onClick={() => onNavigate("plans")} />
          <StatCard label="MRR" value={naira(overview.finance.mrr)} onClick={() => onNavigate("plans")} />
          <StatCard label="Cancelled (30d)" value={overview.finance.cancellations30d} />
          <StatCard label="Expired (30d)" value={overview.finance.expirations30d} />
        </OverviewSection>
      )}
    </div>
  );
}

const QUALIFYING_ACTION_OPTIONS = [
  { value: "registration", label: "Account registration" },
  { value: "first_purchase", label: "First completed purchase" },
  { value: "seller_verification", label: "Seller verification approved" },
  { value: "first_product", label: "First published product" },
];

// Self-contained — fetches and mutates via `api` directly (like
// Referrals.jsx, the buyer-facing version of this screen) rather than
// through MainApp-owned handler props, since nothing else on this tab
// needs MainApp's own state. Every number here is the real
// referrals/referral_rewards data from lib/referrals.ts — nothing mocked.
function AdminReferrals({ showToast }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [savingAction, setSavingAction] = useState(false);
  const [savingReward, setSavingReward] = useState(false);
  const [milestoneInput, setMilestoneInput] = useState("");
  const [amountInput, setAmountInput] = useState("");

  const load = () => {
    setLoading(true);
    api
      .getAdminReferrals()
      .then((d) => {
        setData(d);
        setMilestoneInput(String(d.rewardConfig.milestoneSize));
        setAmountInput(String(d.rewardConfig.rewardAmount));
      })
      .catch((err) => setError(err.message || "Couldn't load referral data."))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const changeQualifyingAction = async (value) => {
    if (!data || value === data.activeQualifyingAction) return;
    setSavingAction(true);
    try {
      await api.setReferralQualifyingAction(value);
      showToast?.("Referral qualifying action updated.", "success");
      load();
    } catch (err) {
      showToast?.(err.message || "Couldn't update the qualifying action.", "error");
    } finally {
      setSavingAction(false);
    }
  };

  const saveRewardConfig = async (e) => {
    e.preventDefault();
    const milestoneSize = Number(milestoneInput);
    const rewardAmount = Number(amountInput);
    if (!Number.isInteger(milestoneSize) || milestoneSize < 1) {
      showToast?.("Milestone size must be a whole number of at least 1.", "error");
      return;
    }
    if (!Number.isInteger(rewardAmount) || rewardAmount < 0) {
      showToast?.("Reward amount must be a whole, non-negative number.", "error");
      return;
    }
    setSavingReward(true);
    try {
      await api.setReferralRewardConfig(milestoneSize, rewardAmount);
      showToast?.("Referral reward updated.", "success");
      load();
    } catch (err) {
      showToast?.(err.message || "Couldn't update the referral reward.", "error");
    } finally {
      setSavingReward(false);
    }
  };

  if (loading && !data) return <p className="text-[12px] text-[#6B6483]">Loading referral data…</p>;
  if (error) return <p className="text-[12px] text-[#B91C1C]">{error}</p>;
  if (!data) return null;

  const { overview, referrals, suspicious, rewardConfig } = data;
  const rewardConfigDirty = milestoneInput !== String(rewardConfig.milestoneSize) || amountInput !== String(rewardConfig.rewardAmount);

  return (
    <div>
      <motion.div className="grid grid-cols-2 gap-2.5 mb-5" initial="hidden" animate="visible" variants={BOUNCE_CONTAINER}>
        <StatCard label="Users with a referral code" value={overview.totalUsersWithCode} />
        <StatCard label="Total referrals" value={overview.totalReferrals} />
        <StatCard label="Successful" value={overview.successfulReferrals} />
        <StatCard label="Pending" value={overview.pendingReferrals} />
        <StatCard label="Rewards issued" value={overview.rewardsIssued} />
      </motion.div>

      <div className="bg-white border border-[#ECE9F7] rounded-2xl p-4 mb-5">
        <p className="text-[12px] font-semibold text-[#1E1B4B] mb-1">Qualifying action</p>
        <p className="text-[11px] text-[#6B6483] mb-3">
          What a referred account must do for the referral to count as successful. Changing this never affects a
          referral that already qualified under the old setting.
        </p>
        <select
          value={data.activeQualifyingAction}
          onChange={(e) => changeQualifyingAction(e.target.value)}
          disabled={savingAction}
          className="w-full text-[13px] border border-[#ECE9F7] rounded-xl px-3 py-2.5 text-[#1E1B4B] bg-white disabled:opacity-60"
        >
          {QUALIFYING_ACTION_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>

      <form onSubmit={saveRewardConfig} className="bg-white border border-[#ECE9F7] rounded-2xl p-4 mb-5">
        <p className="text-[12px] font-semibold text-[#1E1B4B] mb-1">Referral reward</p>
        <p className="text-[11px] text-[#6B6483] mb-3">
          A referrer earns this much FindIt credit every time they rack up this many successful referrals — a batch,
          not a per-referral payout. Changing it never rewrites a reward already issued under the old setting.
        </p>
        <div className="flex gap-2 mb-3">
          <label className="flex-1">
            <span className="text-[10.5px] uppercase tracking-wide text-[#8A8372] mb-1 block">Referrals per batch</span>
            <input
              type="number"
              min={1}
              step={1}
              value={milestoneInput}
              onChange={(e) => setMilestoneInput(e.target.value)}
              disabled={savingReward}
              className="w-full text-[13px] border border-[#ECE9F7] rounded-xl px-3 py-2.5 text-[#1E1B4B] bg-white disabled:opacity-60"
            />
          </label>
          <label className="flex-1">
            <span className="text-[10.5px] uppercase tracking-wide text-[#8A8372] mb-1 block">Credit (₦)</span>
            <input
              type="number"
              min={0}
              step={1}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              disabled={savingReward}
              className="w-full text-[13px] border border-[#ECE9F7] rounded-xl px-3 py-2.5 text-[#1E1B4B] bg-white disabled:opacity-60"
            />
          </label>
        </div>
        <motion.button
          type="submit"
          disabled={savingReward || !rewardConfigDirty}
          {...bouncyPress}
          className="w-full text-white text-[13px] font-semibold py-2.5 rounded-xl disabled:opacity-40"
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          {savingReward ? "Saving…" : "Save reward"}
        </motion.button>
      </form>

      {suspicious.length > 0 && (
        <div className="mb-5">
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-2 flex items-center gap-1.5">
            <ShieldAlert size={13} className="text-[#B91C1C]" /> Suspicious activity
          </p>
          <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-2xl divide-y divide-[#FECACA]">
            {suspicious.map((s) => (
              <div key={s.referrerUserId} className="px-4 py-2.5">
                <p className="text-[12.5px] font-medium text-[#1E1B4B]">{s.referrerName || s.referrerUserId}</p>
                <p className="text-[11px] text-[#8A3A3A]">
                  {s.referralCount} referrals total — a cluster landed within 24 hours of each other.
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-2">Recent referrals</p>
      {referrals.length === 0 ? (
        <p className="text-[12px] text-[#6B6483]">No referrals yet.</p>
      ) : (
        <div className="bg-white border border-[#ECE9F7] rounded-2xl divide-y divide-[#ECE9F7]">
          {referrals.map((r) => (
            <div key={r.id} className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium text-[#1E1B4B] truncate">
                  {r.referrerName || r.referrerUserId} → {r.referredName || r.referredUserId}
                </p>
                <p className="text-[11px] text-[#8A8372]">
                  {new Date(r.createdAt).toLocaleDateString()} · {r.qualifyingAction ? QUALIFYING_ACTION_OPTIONS.find((o) => o.value === r.qualifyingAction)?.label ?? r.qualifyingAction : "Not yet qualified"}
                </p>
              </div>
              <Pill tone={r.status === "qualified" || r.status === "rewarded" ? "green" : "gold"}>
                {r.status}
              </Pill>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const ROLE_FILTERS = [
  { value: "", label: "All" },
  { value: "buyer", label: "Buyers" },
  { value: "seller", label: "Sellers" },
  { value: "admin", label: "Admins" },
];

const ROLE_LABEL = { buyer: "Buyer", seller: "Seller", admin: "Admin" };

// The real "browse every account" screen — separate from TeamAccess's
// exact-phone lookup (which only ever exists to find one account before
// promoting it). Suspension here is platform-wide and independent of a
// seller's own approve/reject/suspend status: this can restrict a buyer
// who has never touched the seller flow at all.
// "Delete on request" for someone who asked by email (see /delete-account). A code goes to the
// account's own phone; the account is deleted only once the owner reads that code back.
function DeleteOnRequest({ user, onDone }) {
  const [open, setOpen] = useState(false);
  const [sentTo, setSentTo] = useState(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [blocked, setBlocked] = useState([]);

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    setBlocked([]);
    try {
      await fn();
    } catch (err) {
      setError(err.message || "Something went wrong.");
      if (Array.isArray(err.blocked)) setBlocked(err.blocked);
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="mt-2 text-[11.5px] font-semibold text-[#E64980]">
        Delete on request…
      </button>
    );
  }
  return (
    <div className="mt-3 border-t border-[#F6D3E0] pt-3 space-y-2">
      <p className="text-[11.5px] text-[#514B67] leading-relaxed">
        Only when the owner asked for their account to be deleted. A code is texted to their phone; enter the code
        they read back to you. Paid orders and payouts must be finished first.
      </p>
      {!sentTo ? (
        <button
          onClick={() => run(async () => setSentTo((await api.adminDeleteUserSendCode(user.id)).to))}
          disabled={busy}
          className="w-full text-[12px] font-semibold py-2 rounded-xl border border-[#F6D3E0] text-[#E64980] disabled:opacity-50"
        >
          {busy ? "Sending…" : "Text a code to the owner"}
        </button>
      ) : (
        <>
          <p className="text-[11.5px] text-[#1E1B4B]">Code sent to the number ending {sentTo}.</p>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
            inputMode="numeric"
            placeholder="Code from the owner"
            className="w-full border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[13px] outline-none"
          />
          <button
            onClick={() =>
              run(async () => {
                await api.adminDeleteUserConfirm(user.id, code);
                onDone?.();
              })
            }
            disabled={busy || code.length < 4}
            className="w-full text-[12px] font-semibold py-2 rounded-xl text-white bg-[#E64980] disabled:opacity-40"
          >
            {busy ? "Deleting…" : "Delete this account"}
          </button>
        </>
      )}
      {error && <p className="text-[11.5px] text-[#E64980]">{error}</p>}
      {blocked.length > 0 && (
        <ul className="list-disc pl-5 text-[11px] text-[#E64980]">
          {blocked.map((b) => <li key={b}>{b}</li>)}
        </ul>
      )}
      <button onClick={() => { setOpen(false); setSentTo(null); setCode(""); setError(null); setBlocked([]); }} className="text-[11.5px] font-semibold text-[#6B6483]">
        Cancel
      </button>
    </div>
  );
}

function UsersManagement({ onLoadUsers, onSetSuspended, currentAdminId }) {
  const [role, setRole] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [actingId, setActingId] = useState(null);
  const [reasonPromptFor, setReasonPromptFor] = useState(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    onLoadUsers({ role: role || undefined, search: search || undefined, page })
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [role, search, page]);

  const submitSearch = (e) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const act = async (id, suspended, actionReason) => {
    setActingId(id);
    try {
      await onSetSuspended(id, suspended, actionReason);
      setReasonPromptFor(null);
      setReason("");
      const result = await onLoadUsers({ role: role || undefined, search: search || undefined, page });
      setData(result);
    } catch {
      // MainApp already surfaced a toast
    } finally {
      setActingId(null);
    }
  };

  return (
    <div>
      <form onSubmit={submitSearch} className="flex gap-2 mb-3">
        <div className="flex-1 flex items-center gap-2 border border-[#ECE9F7] rounded-xl px-3 bg-white min-w-0">
          <Search size={13} className="text-[#A79FC7] shrink-0" />
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name or phone"
            className="flex-1 min-w-0 py-2.5 text-[13px] outline-none"
          />
        </div>
        <button
          type="submit"
          className="text-[12.5px] font-semibold text-white px-4 rounded-xl shrink-0"
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          Search
        </button>
      </form>

      <div className="flex gap-1.5 mb-4 overflow-x-auto">
        {ROLE_FILTERS.map((r) => (
          <button
            key={r.value}
            onClick={() => {
              setRole(r.value);
              setPage(1);
            }}
            className={`text-[12px] font-semibold px-3 py-1.5 rounded-full whitespace-nowrap shrink-0 ${
              role === r.value ? "text-white" : "text-[#514B67] bg-white border border-[#ECE9F7]"
            }`}
            style={role === r.value ? { background: "linear-gradient(135deg,#A855F7,#7C3AED)" } : undefined}
          >
            {r.label}
          </button>
        ))}
      </div>

      {loading && <p className="text-[12px] text-[#6B6483]">Loading…</p>}
      {!loading && data && data.users.length === 0 && (
        <p className="text-[12px] text-[#6B6483]">No accounts match.</p>
      )}

      <motion.div className="space-y-3 mb-4" initial="hidden" animate="visible" variants={BOUNCE_CONTAINER}>
        {!loading &&
          data?.users.map((u) => (
            <motion.div key={u.id} variants={BOUNCE_ITEM} className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 shadow-sm shadow-[#4C1D95]/5">
              <div className="flex items-center justify-between mb-1">
                <p className="text-[13px] font-semibold text-[#1E1B4B]">{u.name}</p>
                {u.suspended ? (
                  <Pill tone="red">
                    <Ban size={11} /> Suspended
                  </Pill>
                ) : (
                  <Pill tone="stone">{ROLE_LABEL[u.role] || u.role}</Pill>
                )}
              </div>
              <p className="text-[11px] text-[#6B6483] mb-2">
                {u.phone}
                {u.businessName ? ` · ${u.businessName}` : ""} · Joined {new Date(u.createdAt).toLocaleDateString("en-NG")}
              </p>
              {u.suspended && u.suspendedReason && (
                <p className="text-[11px] text-[#514B67] bg-[#FDF0F4] rounded-lg px-2.5 py-1.5 mb-2">Reason: {u.suspendedReason}</p>
              )}

              {reasonPromptFor === u.id ? (
                <div className="space-y-2">
                  <textarea
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    rows={2}
                    placeholder="Why is this account being suspended?"
                    className="w-full border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12px] outline-none resize-none"
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={() => act(u.id, true, reason)}
                      disabled={!reason.trim() || actingId !== null}
                      className="flex-1 text-white text-[12px] font-semibold py-2 rounded-xl disabled:opacity-40"
                      style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
                    >
                      {actingId === u.id ? "Suspending…" : "Confirm"}
                    </button>
                    <button
                      onClick={() => {
                        setReasonPromptFor(null);
                        setReason("");
                      }}
                      className="px-3 text-[12px] font-semibold text-[#6B6483] border border-[#ECE9F7] rounded-xl"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2">
                  {u.suspended ? (
                    <button
                      onClick={() => act(u.id, false)}
                      disabled={actingId !== null}
                      className="flex-1 text-white text-[12px] font-semibold py-2 rounded-xl disabled:opacity-60"
                      style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
                    >
                      {actingId === u.id ? "Working…" : "Reactivate"}
                    </button>
                  ) : u.id !== currentAdminId ? (
                    <button
                      onClick={() => setReasonPromptFor(u.id)}
                      disabled={actingId !== null}
                      className="flex-1 bg-white border border-[#ECE9F7] text-[#E64980] text-[12px] font-semibold py-2 rounded-xl disabled:opacity-60"
                    >
                      Suspend
                    </button>
                  ) : (
                    <p className="text-[11px] text-[#8A8372]">This is your own account.</p>
                  )}
                </div>
              )}
              {u.id !== currentAdminId && u.role !== "admin" && u.suspendedReason !== "Account deleted" && (
                <DeleteOnRequest
                  user={u}
                  onDone={async () => {
                    setData(await onLoadUsers({ role: role || undefined, search: search || undefined, page }));
                  }}
                />
              )}
            </motion.div>
          ))}
      </motion.div>

      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            className="flex items-center gap-1 text-[12px] font-semibold text-[#514B67] disabled:opacity-30"
          >
            <ChevronLeft size={14} /> Prev
          </button>
          <p className="text-[11px] text-[#8A8372]">
            Page {data.page} of {data.totalPages} · {data.total} accounts
          </p>
          <button
            onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
            disabled={page >= data.totalPages}
            className="flex items-center gap-1 text-[12px] font-semibold text-[#514B67] disabled:opacity-30"
          >
            Next <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

const PAYOUT_STATUS_PILL = {
  pending: <Pill tone="gold">Pending</Pill>,
  processing: <Pill tone="gold">Processing</Pill>,
  paid: <Pill tone="green">Paid</Pill>,
  failed: <Pill tone="red">Failed</Pill>,
  manual_required: <Pill tone="red">Needs manual payout</Pill>,
};

// Real platform commission + seller payout ledger — see lib/payments.ts.
// The fee editor writes an append-only history row (never an update), and
// "Mark paid" is only ever an admin recording a real off-platform transfer
// they already made, never a claim this app made one itself.

// Look up a verified transaction by its public code. Read-only by design:
// the only write here appends an explaining correction, which is why there
// is no form that edits the record's own fields.
function TransactionLookup({ onLookup, onCorrect, showToast }) {
  const [code, setCode] = useState("");
  const [record, setRecord] = useState(undefined); // undefined = not searched, null = not found
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [correcting, setCorrecting] = useState(false);

  const search = async () => {
    if (!code.trim() || busy) return;
    setBusy(true);
    setRecord(undefined);
    try {
      setRecord((await onLookup(code.trim())) ?? null);
    } catch {
      setRecord(null);
    } finally {
      setBusy(false);
    }
  };

  const correct = async () => {
    if (reason.trim().length < 5 || correcting) return;
    setCorrecting(true);
    try {
      await onCorrect(record.code, reason.trim());
      showToast?.("Correction recorded.");
      setReason("");
      setRecord(await onLookup(record.code));
    } catch (err) {
      showToast?.(err.message || "Couldn't record that correction.", "error");
    } finally {
      setCorrecting(false);
    }
  };

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-7">
      <div className="flex gap-2 mb-3">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && search()}
          placeholder="FI-XXXXXXXX"
          className="input flex-1 font-mono"
        />
        <button
          onClick={search}
          disabled={busy}
          className="text-[12px] font-semibold text-white px-4 rounded-xl disabled:opacity-60"
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          {busy ? "\u2026" : "Find"}
        </button>
      </div>

      {record === null && <p className="text-[12px] text-[#6B6483]">No transaction record with that code.</p>}

      {record && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2 text-[11.5px]">
            {[
              ["Code", record.code],
              ["Status", record.status],
              ["Item", record.itemName],
              ["Seller", record.sellerName],
              ["Amount", naira(record.amount)],
              ["Order", record.orderId],
              ["Completed", new Date(record.completedAt).toLocaleString("en-NG")],
              ["Seller level at the time", record.sellerVerificationLevel],
            ].map(([label, value]) => (
              <div key={label}>
                <p className="text-[10px] uppercase tracking-wide text-[#8A8372]">{label}</p>
                <p className="text-[#1E1B4B] break-words">{value}</p>
              </div>
            ))}
          </div>

          <div>
            <p className="text-[10px] uppercase tracking-wide text-[#8A8372] mb-1 mt-2">History</p>
            <div className="space-y-1">
              {record.events.map((e, i) => (
                <p key={i} className="text-[11px] text-[#514B67]">
                  {e.eventType} \u00b7 {e.actorType} \u00b7 {new Date(e.createdAt).toLocaleString("en-NG")}
                  {e.reason ? ` \u2014 ${e.reason}` : ""}
                </p>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-[#ECE9F7]">
            <p className="text-[11px] text-[#6B6483] mb-1.5">
              A correction is appended to the history. It never alters what the record says happened.
            </p>
            <div className="flex gap-2">
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason for the correction"
                className="input flex-1"
              />
              <button
                onClick={correct}
                disabled={correcting || reason.trim().length < 5}
                className="text-[12px] font-semibold text-[#7C3AED] px-3 disabled:opacity-40"
              >
                {correcting ? "\u2026" : "Add"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


// Activate a paid plan without Paystack. The endpoint behind this existed
// from the start (for a seller who paid by bank transfer, and for testing an
// upgrade with no payment keys configured) but had no button, so reaching it
// meant hand-crafting an API call. It is audit-logged server-side exactly
// like seller approval or an admin promotion.
function GrantPlan({ onLoadPlans, onGrant, showToast }) {
  const [plans, setPlans] = useState([]);
  const [phone, setPhone] = useState("");
  const [planId, setPlanId] = useState("");
  const [billingPeriod, setBillingPeriod] = useState("monthly");
  const [granting, setGranting] = useState(false);

  useEffect(() => {
    onLoadPlans()
      .then((all) => {
        // Free is not something anyone needs granting — it is the default.
        const paid = all.filter((p) => p.priceMonthly > 0 && p.active);
        setPlans(paid);
        if (paid.length) setPlanId(paid[0].id);
      })
      .catch(() => {});
  }, []);

  const grant = async () => {
    if (!phone.trim() || !planId || granting) return;
    setGranting(true);
    try {
      await onGrant({ phone: phone.trim(), planId, billingPeriod });
      const plan = plans.find((p) => p.id === planId);
      showToast?.(`${plan?.name ?? "Plan"} activated for ${phone.trim()}.`);
      setPhone("");
    } catch (err) {
      showToast?.(err.message || "Couldn't activate that plan.", "error");
    } finally {
      setGranting(false);
    }
  };

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-7">
      <p className="text-[11px] text-[#6B6483] mb-3 leading-relaxed">
        Activates a paid plan with no payment taken. Use it for a seller who paid you directly, or to test an
        upgrade before Paystack is configured. Every grant is recorded in the activity log.
      </p>

      <div className="space-y-2.5">
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="Account phone number"
          className="input w-full"
        />
        <select value={planId} onChange={(e) => setPlanId(e.target.value)} className="input w-full">
          {plans.length === 0 && <option value="">No paid plans available</option>}
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} \u00b7 {naira(p.priceMonthly)}/mo {p.kind === "platform" ? "(FindIt Pro)" : "(Store)"}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          {["monthly", "yearly"].map((period) => (
            <button
              key={period}
              onClick={() => setBillingPeriod(period)}
              className={`flex-1 text-[12px] font-semibold py-2 rounded-xl border ${
                billingPeriod === period
                  ? "text-white border-transparent"
                  : "text-[#514B67] bg-white border-[#ECE9F7]"
              }`}
              style={billingPeriod === period ? { background: "linear-gradient(135deg,#A855F7,#7C3AED)" } : undefined}
            >
              {period === "monthly" ? "Monthly" : "Yearly"}
            </button>
          ))}
        </div>
        <button
          onClick={grant}
          disabled={granting || !phone.trim() || !planId}
          className="w-full text-[12.5px] font-semibold text-white py-2.5 rounded-xl disabled:opacity-50"
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          {granting ? "Activating\u2026" : "Activate plan"}
        </button>
      </div>
    </div>
  );
}

function PaymentsAdmin({ onLoadFeeConfig, onSetFeeConfig, onLoadPayouts, onMarkPayoutPaid, onRetryPayout, showToast }) {
  const [feeConfig, setFeeConfig] = useState(null);
  const [feeInput, setFeeInput] = useState("");
  const [savingFee, setSavingFee] = useState(false);
  const [payouts, setPayouts] = useState(null);
  const [payoutsFailed, setPayoutsFailed] = useState(false);
  const [statusFilter, setStatusFilter] = useState("");
  const [actingId, setActingId] = useState(null);

  useEffect(() => {
    onLoadFeeConfig().then((c) => {
      setFeeConfig(c);
      setFeeInput((c.currentBps / 100).toString());
    }).catch(() => {});
  }, []);

  const loadPayouts = () => {
    setPayoutsFailed(false);
    onLoadPayouts(statusFilter || undefined)
      .then(setPayouts)
      .catch(() => setPayoutsFailed(true));
  };

  useEffect(loadPayouts, [statusFilter]);

  const saveFee = async (e) => {
    e.preventDefault();
    const pct = Number(feeInput);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      showToast?.("Enter a fee between 0 and 100%.", "error");
      return;
    }
    setSavingFee(true);
    try {
      await onSetFeeConfig(Math.round(pct * 100));
      const updated = await onLoadFeeConfig();
      setFeeConfig(updated);
      showToast?.(`Platform fee set to ${pct}%.`);
    } catch (err) {
      showToast?.(err.message || "Couldn't update the fee.", "error");
    } finally {
      setSavingFee(false);
    }
  };

  const markPaid = async (id) => {
    setActingId(id);
    try {
      await onMarkPayoutPaid(id);
      setPayouts(await onLoadPayouts(statusFilter || undefined));
      showToast?.("Payout marked paid.");
    } catch (err) {
      showToast?.(err.message || "Couldn't mark that payout paid.", "error");
    } finally {
      setActingId(null);
    }
  };

  const retryPayout = async (id) => {
    setActingId(id);
    try {
      await onRetryPayout(id);
      setPayouts(await onLoadPayouts(statusFilter || undefined));
      showToast?.("Payout retried.");
    } catch (err) {
      showToast?.(err.message || "Couldn't retry that payout.", "error");
    } finally {
      setActingId(null);
    }
  };

  return (
    <div>
      <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-7">
        <p className="text-[12px] font-semibold text-[#1E1B4B] mb-1">Platform commission</p>
        <p className="text-[11px] text-[#6B6483] mb-3">
          Never less than Paystack's charge on the payment (so a small item with a big delivery fee can't cost FindIt money). Applies to every order paid from now on — an already-paid order keeps whatever fee it was actually charged (see order.platformFeeBps), never recalculated.
        </p>
        {feeConfig && (
          <>
            <p className="text-[20px] font-bold text-[#1E1B4B] mb-3" style={{ fontFamily: "var(--font-fraunces), Fraunces, serif" }}>
              {(feeConfig.currentBps / 100).toFixed(2)}%
            </p>
            <form onSubmit={saveFee} className="flex gap-2">
              <input
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={feeInput}
                onChange={(e) => setFeeInput(e.target.value)}
                className="flex-1 border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[13px] outline-none"
              />
              <button
                type="submit"
                disabled={savingFee}
                className="text-[12.5px] font-semibold text-white px-4 rounded-xl disabled:opacity-40"
                style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
              >
                {savingFee ? "Saving…" : "Save"}
              </button>
            </form>
          </>
        )}
      </div>

      <div className="flex items-center justify-between mb-3">
        <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide">Seller payouts</p>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="text-[11.5px] border border-[#ECE9F7] rounded-lg px-2 py-1.5 outline-none"
        >
          <option value="">All</option>
          <option value="manual_required">Needs manual payout</option>
          <option value="failed">Failed</option>
          <option value="processing">Processing</option>
          <option value="paid">Paid</option>
        </select>
      </div>

      <div className="space-y-2.5">
        {payoutsFailed && (
          <div className="flex items-start gap-3 bg-[#FDF0F4] rounded-xl p-3">
            <AlertTriangle size={15} className="text-[#E64980] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-[12px] text-[#514B67] mb-2">Couldn&rsquo;t load payouts — this isn&rsquo;t the same as &ldquo;none match.&rdquo;</p>
              <button onClick={loadPayouts} className="text-[11.5px] font-semibold text-[#E64980]">
                Try again
              </button>
            </div>
          </div>
        )}
        {!payoutsFailed && payouts?.length === 0 && <p className="text-[12px] text-[#6B6483]">No payouts match.</p>}
        {payouts?.map((p) => (
          <div key={p.id} className="bg-white border border-[#ECE9F7] rounded-xl p-3.5">
            <div className="flex items-center justify-between mb-1">
              <p className="text-[12.5px] font-semibold text-[#1E1B4B]">{p.sellerName || p.sellerId}</p>
              {PAYOUT_STATUS_PILL[p.status]}
            </div>
            <p className="text-[11px] text-[#6B6483] mb-1.5">Order {p.orderId} · {naira(p.amount)}</p>
            {p.failureReason && (
              <p className="text-[11px] text-[#514B67] bg-[#FDF0F4] rounded-lg px-2 py-1.5 mb-1.5">{p.failureReason}</p>
            )}
            {p.transferUnconfirmed && (
              <p className="text-[11px] font-semibold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-2 py-1.5 mb-1.5">
                This one's outcome with Paystack is unconfirmed — check Paystack's own transfer history for this
                order before doing anything, then use Mark paid (never Retry, which could send it twice).
              </p>
            )}
            {(p.status === "manual_required" || p.status === "failed") && (
              <div className="flex gap-2">
                {!p.transferUnconfirmed && (
                  <button
                    onClick={() => retryPayout(p.id)}
                    disabled={actingId !== null}
                    className="text-[11.5px] font-semibold text-[#7C3AED] bg-white border border-[#ECE9F7] px-3 py-1.5 rounded-lg disabled:opacity-60"
                  >
                    {actingId === p.id ? "Retrying…" : "Retry"}
                  </button>
                )}
                <button
                  onClick={() => markPaid(p.id)}
                  disabled={actingId !== null}
                  className="text-[11.5px] font-semibold text-white px-3 py-1.5 rounded-lg disabled:opacity-60"
                  style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
                >
                  {actingId === p.id ? "Saving…" : "Mark paid"}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

const LEVEL_OPTIONS = ["none", "basic", "advanced", "full"];

// One plan's editable fields — the whole point of storing prices/limits as
// DATA (see lib/subscriptions.ts#updatePlan): a price or limit change is a
// PATCH here, never a code change or a deploy. Existing subscriptions keep
// whatever plan_id they already reference, so editing a plan never silently
// changes what an already-subscribed seller/buyer is currently paying for.
function PlanEditorCard({ plan, onSave }) {
  const [form, setForm] = useState({
    name: plan.name,
    priceMonthly: String(plan.priceMonthly),
    priceYearly: plan.priceYearly === null ? "" : String(plan.priceYearly),
    productLimit: plan.productLimit === null ? "" : String(plan.productLimit),
    storageLimitMb: plan.storageLimitMb === null ? "" : String(plan.storageLimitMb),
    analyticsLevel: plan.analyticsLevel,
    customizationLevel: plan.customizationLevel,
    featuredListingAccess: plan.featuredListingAccess,
    prioritySupport: plan.prioritySupport,
    proBadge: plan.proBadge,
    trialDays: String(plan.trialDays),
    sortOrder: String(plan.sortOrder),
    active: plan.active,
  });
  const [saving, setSaving] = useState(false);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const inputCls = "mt-1 w-full border border-[#ECE9F7] rounded-lg px-2.5 py-1.5 text-[12.5px] outline-none";
  const field = (label, input) => (
    <label className="block">
      <span className="text-[10.5px] font-semibold text-[#8A8372] uppercase tracking-wide">{label}</span>
      {input}
    </label>
  );

  const save = async () => {
    setSaving(true);
    try {
      await onSave(plan.id, {
        name: form.name,
        priceMonthly: Number(form.priceMonthly) || 0,
        priceYearly: form.priceYearly === "" ? null : Number(form.priceYearly),
        productLimit: form.productLimit === "" ? null : Number(form.productLimit),
        storageLimitMb: form.storageLimitMb === "" ? null : Number(form.storageLimitMb),
        analyticsLevel: form.analyticsLevel,
        customizationLevel: form.customizationLevel,
        featuredListingAccess: form.featuredListingAccess,
        prioritySupport: form.prioritySupport,
        proBadge: form.proBadge,
        trialDays: Number(form.trialDays) || 0,
        sortOrder: Number(form.sortOrder) || 0,
        active: form.active,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-3">
      <div className="flex items-center justify-between mb-3">
        <input
          value={form.name}
          onChange={(e) => set("name", e.target.value)}
          className="text-[14px] font-bold text-[#1E1B4B] outline-none border-b border-transparent focus:border-[#ECE9F7] min-w-0"
        />
        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#514B67] shrink-0 ml-2">
          <input type="checkbox" checked={form.active} onChange={(e) => set("active", e.target.checked)} />
          Active
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2.5 mb-3">
        {field("Price / month (₦)", <input type="number" min="0" value={form.priceMonthly} onChange={(e) => set("priceMonthly", e.target.value)} className={inputCls} />)}
        {field("Price / year (₦, blank = none)", <input type="number" min="0" value={form.priceYearly} onChange={(e) => set("priceYearly", e.target.value)} className={inputCls} />)}
        {plan.kind === "store" && field("Product limit (blank = unlimited)", <input type="number" min="0" value={form.productLimit} onChange={(e) => set("productLimit", e.target.value)} className={inputCls} />)}
        {plan.kind === "store" && field("Storage limit MB (blank = unlimited)", <input type="number" min="0" value={form.storageLimitMb} onChange={(e) => set("storageLimitMb", e.target.value)} className={inputCls} />)}
        {field("Trial days", <input type="number" min="0" value={form.trialDays} onChange={(e) => set("trialDays", e.target.value)} className={inputCls} />)}
        {field("Sort order", <input type="number" value={form.sortOrder} onChange={(e) => set("sortOrder", e.target.value)} className={inputCls} />)}
        {field("Analytics level", (
          <select value={form.analyticsLevel} onChange={(e) => set("analyticsLevel", e.target.value)} className={inputCls}>
            {LEVEL_OPTIONS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        ))}
        {field("Customization level", (
          <select value={form.customizationLevel} onChange={(e) => set("customizationLevel", e.target.value)} className={inputCls}>
            {LEVEL_OPTIONS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        ))}
      </div>

      <div className="flex flex-wrap gap-3 mb-3">
        <label className="flex items-center gap-1.5 text-[11.5px] text-[#514B67]">
          <input type="checkbox" checked={form.featuredListingAccess} onChange={(e) => set("featuredListingAccess", e.target.checked)} /> Featured placement
        </label>
        <label className="flex items-center gap-1.5 text-[11.5px] text-[#514B67]">
          <input type="checkbox" checked={form.prioritySupport} onChange={(e) => set("prioritySupport", e.target.checked)} /> Priority support
        </label>
        <label className="flex items-center gap-1.5 text-[11.5px] text-[#514B67]">
          <input type="checkbox" checked={form.proBadge} onChange={(e) => set("proBadge", e.target.checked)} /> Pro badge
        </label>
      </div>

      <button
        onClick={save}
        disabled={saving}
        className="text-[12px] font-semibold text-white px-4 py-2 rounded-xl disabled:opacity-60"
        style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
      >
        {saving ? "Saving…" : "Save"}
      </button>
    </div>
  );
}

// A boost plan's editable fields — simpler than PlanEditorCard since a
// boost is just "how long, for how much," not a full feature tier.
function BoostPlanEditorCard({ plan, onSave }) {
  const [form, setForm] = useState({
    name: plan.name,
    durationDays: String(plan.durationDays),
    price: String(plan.price),
    sortOrder: String(plan.sortOrder),
    active: plan.active,
  });
  const [saving, setSaving] = useState(false);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    setSaving(true);
    try {
      await onSave(plan.id, {
        name: form.name,
        durationDays: Number(form.durationDays) || 1,
        price: Number(form.price) || 0,
        sortOrder: Number(form.sortOrder) || 0,
        active: form.active,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-xl p-3.5 mb-2.5 flex items-center gap-2.5 flex-wrap">
      <input
        value={form.name}
        onChange={(e) => set("name", e.target.value)}
        className="flex-1 min-w-[110px] text-[13px] font-semibold text-[#1E1B4B] border border-[#ECE9F7] rounded-lg px-2.5 py-1.5 outline-none"
      />
      <input
        type="number"
        min="1"
        value={form.durationDays}
        onChange={(e) => set("durationDays", e.target.value)}
        title="Duration (days)"
        className="w-16 text-[11.5px] border border-[#ECE9F7] rounded-lg px-2 py-1.5 outline-none"
      />
      <span className="text-[11px] text-[#8A8372]">days ·</span>
      <input
        type="number"
        min="0"
        value={form.price}
        onChange={(e) => set("price", e.target.value)}
        title="Price (₦)"
        className="w-20 text-[11.5px] border border-[#ECE9F7] rounded-lg px-2 py-1.5 outline-none"
      />
      <label className="flex items-center gap-1.5 text-[10.5px] font-semibold text-[#514B67]">
        <input type="checkbox" checked={form.active} onChange={(e) => set("active", e.target.checked)} />
        Active
      </label>
      <button
        onClick={save}
        disabled={saving}
        className="text-[11.5px] font-semibold text-white px-3 py-1.5 rounded-lg disabled:opacity-60"
        style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
      >
        {saving ? "…" : "Save"}
      </button>
    </div>
  );
}

function PlansAdmin({ onLoadPlans, onUpdatePlan, onLoadBoostPlans, onUpdateBoostPlan, onLoadAdCampaignPlans, onUpdateAdCampaignPlan, showToast }) {
  const [plans, setPlans] = useState(null);
  const [boostPlans, setBoostPlans] = useState(null);
  const [adCampaignPlans, setAdCampaignPlans] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = () => {
    setFailed(false);
    Promise.all([onLoadPlans(), onLoadBoostPlans(), onLoadAdCampaignPlans()])
      .then(([p, bp, acp]) => {
        setPlans(p);
        setBoostPlans(bp);
        setAdCampaignPlans(acp);
      })
      .catch(() => setFailed(true));
  };

  useEffect(load, []);

  const save = async (id, patch) => {
    try {
      const updated = await onUpdatePlan(id, patch);
      setPlans((ps) => ps.map((p) => (p.id === id ? updated : p)));
      showToast?.(`${updated.name} updated.`);
    } catch (err) {
      showToast?.(err.message || "Couldn't update that plan.", "error");
    }
  };

  const saveBoostPlan = async (id, patch) => {
    try {
      const updated = await onUpdateBoostPlan(id, patch);
      setBoostPlans((ps) => ps.map((p) => (p.id === id ? updated : p)));
      showToast?.(`${updated.name} updated.`);
    } catch (err) {
      showToast?.(err.message || "Couldn't update that boost plan.", "error");
    }
  };

  const saveAdCampaignPlan = async (id, patch) => {
    try {
      const updated = await onUpdateAdCampaignPlan(id, patch);
      setAdCampaignPlans((ps) => ps.map((p) => (p.id === id ? updated : p)));
      showToast?.(`${updated.name} updated.`);
    } catch (err) {
      showToast?.(err.message || "Couldn't update that ad campaign plan.", "error");
    }
  };

  if (failed) {
    return (
      <div className="flex items-start gap-3 bg-[#FDF0F4] rounded-xl p-3">
        <AlertTriangle size={15} className="text-[#E64980] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-[12px] text-[#514B67] mb-2">Couldn&rsquo;t load plans.</p>
          <button onClick={load} className="text-[11.5px] font-semibold text-[#E64980]">
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!plans || !boostPlans || !adCampaignPlans) return <p className="text-[12px] text-[#6B6483]">Loading plans…</p>;

  const storePlans = plans.filter((p) => p.kind === "store");
  const platformPlans = plans.filter((p) => p.kind === "platform");

  return (
    <div>
      <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-2">Store plans</p>
      {storePlans.map((p) => <PlanEditorCard key={p.id} plan={p} onSave={save} />)}
      <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-2 mt-5">FindIt Pro</p>
      {platformPlans.map((p) => <PlanEditorCard key={p.id} plan={p} onSave={save} />)}
      <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-2 mt-5">Listing boosts</p>
      {boostPlans.map((p) => <BoostPlanEditorCard key={p.id} plan={p} onSave={saveBoostPlan} />)}
      <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-2 mt-5">Ad campaigns</p>
      {adCampaignPlans.map((p) => <BoostPlanEditorCard key={p.id} plan={p} onSave={saveAdCampaignPlan} />)}
    </div>
  );
}

// The fixed set of lucide icon names a category's iconKey can name — kept in
// sync with CATEGORY_ICON_COMPONENTS in ./data. Not exhaustive of every
// lucide icon, just a curated set that reads well as a small category tile.
const ICON_KEY_OPTIONS = [
  "BookOpen", "Wrench", "Package", "Lightbulb", "Droplet", "Utensils", "Droplets",
  "GraduationCap", "Briefcase", "Smartphone", "Car", "BatteryCharging", "Sparkles", "Leaf", "Monitor",
  "Shirt", "Footprints", "Gem", "Scissors", "Brush", "Palette", "Baby", "Dumbbell", "Gamepad2", "Sofa", "ShoppingBasket", "PawPrint", "Gift",
];

// One category's editable fields — the same "price/limits as data, not
// code" pattern as PlanEditorCard above. Never edits `id`: every existing
// product/request row referencing this category stores the id, not the
// label (see lib/categoryCatalog.ts#updateCategory).
function CategoryEditorCard({ category, onSave }) {
  const [form, setForm] = useState({
    label: category.label,
    iconKey: category.iconKey,
    sortOrder: String(category.sortOrder),
    active: category.active,
    requiresSize: Boolean(category.requiresSize),
  });
  const [saving, setSaving] = useState(false);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    setSaving(true);
    try {
      await onSave(category.id, {
        label: form.label,
        iconKey: form.iconKey,
        sortOrder: Number(form.sortOrder) || 0,
        active: form.active,
        requiresSize: form.requiresSize,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-xl p-3.5 mb-2.5 flex items-center gap-2.5">
      <input
        value={form.label}
        onChange={(e) => set("label", e.target.value)}
        className="flex-1 min-w-0 text-[13px] font-semibold text-[#1E1B4B] border border-[#ECE9F7] rounded-lg px-2.5 py-1.5 outline-none"
      />
      <select
        value={form.iconKey}
        onChange={(e) => set("iconKey", e.target.value)}
        className="text-[11.5px] border border-[#ECE9F7] rounded-lg px-2 py-1.5 outline-none shrink-0"
      >
        {ICON_KEY_OPTIONS.map((k) => <option key={k} value={k}>{k}</option>)}
      </select>
      <input
        type="number"
        value={form.sortOrder}
        onChange={(e) => set("sortOrder", e.target.value)}
        title="Sort order"
        className="w-14 text-[11.5px] border border-[#ECE9F7] rounded-lg px-2 py-1.5 outline-none shrink-0"
      />
      <label className="flex items-center gap-1.5 text-[10.5px] font-semibold text-[#514B67] shrink-0">
        <input type="checkbox" checked={form.active} onChange={(e) => set("active", e.target.checked)} />
        Active
      </label>
      <label className="flex items-center gap-1.5 text-[10.5px] font-semibold text-[#514B67] shrink-0" title="Listings in this category must say their size">
        <input type="checkbox" checked={form.requiresSize} onChange={(e) => set("requiresSize", e.target.checked)} />
        Needs size
      </label>
      <button
        onClick={save}
        disabled={saving}
        className="text-[11.5px] font-semibold text-white px-3 py-1.5 rounded-lg disabled:opacity-60 shrink-0"
        style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
      >
        {saving ? "…" : "Save"}
      </button>
    </div>
  );
}

function CategoriesAdmin({ onLoadCategories, onCreateCategory, onUpdateCategory, showToast }) {
  const [categories, setCategories] = useState(null);
  const [failed, setFailed] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newIconKey, setNewIconKey] = useState(ICON_KEY_OPTIONS[0]);
  const [creating, setCreating] = useState(false);

  const load = () => {
    setFailed(false);
    onLoadCategories().then(setCategories).catch(() => setFailed(true));
  };

  useEffect(load, []);

  const save = async (id, patch) => {
    try {
      const updated = await onUpdateCategory(id, patch);
      setCategories((cs) => cs.map((c) => (c.id === id ? updated : c)));
      showToast?.(`${updated.label} updated.`);
    } catch (err) {
      showToast?.(err.message || "Couldn't update that category.", "error");
    }
  };

  const create = async (e) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    setCreating(true);
    try {
      const created = await onCreateCategory(newLabel, newIconKey, categories?.length ?? 0);
      setCategories((cs) => [...(cs || []), created]);
      setNewLabel("");
      showToast?.(`${created.label} added.`);
    } catch (err) {
      showToast?.(err.message || "Couldn't add that category.", "error");
    } finally {
      setCreating(false);
    }
  };

  if (failed) {
    return (
      <div className="flex items-start gap-3 bg-[#FDF0F4] rounded-xl p-3">
        <AlertTriangle size={15} className="text-[#E64980] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-[12px] text-[#514B67] mb-2">Couldn&rsquo;t load categories.</p>
          <button onClick={load} className="text-[11.5px] font-semibold text-[#E64980]">
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!categories) return <p className="text-[12px] text-[#6B6483]">Loading categories…</p>;

  return (
    <div>
      <form onSubmit={create} className="flex gap-2 mb-4">
        <input
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder="New category name"
          className="flex-1 border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12.5px] outline-none"
        />
        <select
          value={newIconKey}
          onChange={(e) => setNewIconKey(e.target.value)}
          className="text-[11.5px] border border-[#ECE9F7] rounded-lg px-2 py-2 outline-none"
        >
          {ICON_KEY_OPTIONS.map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        <button
          type="submit"
          disabled={creating || !newLabel.trim()}
          className="flex items-center gap-1 text-[12px] font-semibold text-white px-3.5 rounded-xl disabled:opacity-40"
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          <Plus size={13} /> {creating ? "Adding…" : "Add"}
        </button>
      </form>

      {categories.map((c) => <CategoryEditorCard key={c.id} category={c} onSave={save} />)}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Product moderation — migration 027                                 */
/* ------------------------------------------------------------------ */

const REPORT_REASON_LABELS = {
  prohibited_item: "Prohibited item",
  counterfeit: "Possible counterfeit",
  scam: "Possible scam",
  spam: "Spam",
  inappropriate: "Inappropriate content",
  other: "Other",
};

// One prohibited-item keyword rule's editable fields — same shape as
// CategoryEditorCard above. Never edits `id`.
function RuleEditorCard({ rule, onSave }) {
  const [form, setForm] = useState({ keyword: rule.keyword, reason: rule.reason, severity: rule.severity, active: rule.active });
  const [saving, setSaving] = useState(false);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    setSaving(true);
    try {
      await onSave(rule.id, form);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-xl p-3.5 mb-2.5 flex items-center gap-2.5 flex-wrap">
      <input
        value={form.keyword}
        onChange={(e) => set("keyword", e.target.value)}
        placeholder="Keyword"
        className="flex-1 min-w-[100px] text-[13px] font-semibold text-[#1E1B4B] border border-[#ECE9F7] rounded-lg px-2.5 py-1.5 outline-none"
      />
      <input
        value={form.reason}
        onChange={(e) => set("reason", e.target.value)}
        placeholder="Reason shown to the seller"
        className="flex-[2] min-w-[160px] text-[12px] text-[#514B67] border border-[#ECE9F7] rounded-lg px-2.5 py-1.5 outline-none"
      />
      <select
        value={form.severity}
        onChange={(e) => set("severity", e.target.value)}
        className="text-[11.5px] border border-[#ECE9F7] rounded-lg px-2 py-1.5 outline-none shrink-0"
      >
        <option value="flag">Flag for review</option>
        <option value="block">Block outright</option>
      </select>
      <label className="flex items-center gap-1.5 text-[10.5px] font-semibold text-[#514B67] shrink-0">
        <input type="checkbox" checked={form.active} onChange={(e) => set("active", e.target.checked)} />
        Active
      </label>
      <button
        onClick={save}
        disabled={saving}
        className="text-[11.5px] font-semibold text-white px-3 py-1.5 rounded-lg disabled:opacity-60 shrink-0"
        style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
      >
        {saving ? "…" : "Save"}
      </button>
    </div>
  );
}

function ModerationRulesAdmin({ onLoadRules, onCreateRule, onUpdateRule, showToast }) {
  const [rules, setRules] = useState(null);
  const [newKeyword, setNewKeyword] = useState("");
  const [newReason, setNewReason] = useState("");
  const [newSeverity, setNewSeverity] = useState("flag");
  const [creating, setCreating] = useState(false);

  const [failed, setFailed] = useState(false);

  const load = () => {
    setFailed(false);
    onLoadRules().then(setRules).catch(() => setFailed(true));
  };

  useEffect(load, []);

  const save = async (id, patch) => {
    try {
      const updated = await onUpdateRule(id, patch);
      setRules((rs) => rs.map((r) => (r.id === id ? updated : r)));
      showToast?.(`"${updated.keyword}" updated.`);
    } catch (err) {
      showToast?.(err.message || "Couldn't update that rule.", "error");
    }
  };

  const create = async (e) => {
    e.preventDefault();
    if (!newKeyword.trim() || !newReason.trim()) return;
    setCreating(true);
    try {
      const created = await onCreateRule(newKeyword, newReason, newSeverity);
      setRules((rs) => [created, ...(rs || [])]);
      setNewKeyword("");
      setNewReason("");
      showToast?.(`"${created.keyword}" added.`);
    } catch (err) {
      showToast?.(err.message || "Couldn't add that rule.", "error");
    } finally {
      setCreating(false);
    }
  };

  if (failed) {
    return (
      <div className="flex items-start gap-3 bg-[#FDF0F4] rounded-xl p-3">
        <AlertTriangle size={15} className="text-[#E64980] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-[12px] text-[#514B67] mb-2">Couldn&rsquo;t load moderation rules.</p>
          <button onClick={load} className="text-[11.5px] font-semibold text-[#E64980]">
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!rules) return <p className="text-[12px] text-[#6B6483]">Loading moderation rules…</p>;

  return (
    <div>
      <form onSubmit={create} className="flex gap-2 mb-4 flex-wrap">
        <input
          value={newKeyword}
          onChange={(e) => setNewKeyword(e.target.value)}
          placeholder="Keyword"
          className="flex-1 min-w-[100px] border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12.5px] outline-none"
        />
        <input
          value={newReason}
          onChange={(e) => setNewReason(e.target.value)}
          placeholder="Reason shown to the seller"
          className="flex-[2] min-w-[160px] border border-[#ECE9F7] rounded-lg px-2.5 py-2 text-[12.5px] outline-none"
        />
        <select
          value={newSeverity}
          onChange={(e) => setNewSeverity(e.target.value)}
          className="text-[11.5px] border border-[#ECE9F7] rounded-lg px-2 py-2 outline-none"
        >
          <option value="flag">Flag for review</option>
          <option value="block">Block outright</option>
        </select>
        <button
          type="submit"
          disabled={creating || !newKeyword.trim() || !newReason.trim()}
          className="flex items-center gap-1 text-[12px] font-semibold text-white px-3.5 rounded-xl disabled:opacity-40"
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          <Plus size={13} /> {creating ? "Adding…" : "Add"}
        </button>
      </form>

      {rules.length === 0 && <p className="text-[12px] text-[#6B6483] mb-4">No rules yet — every listing is only checked by a human.</p>}
      {rules.map((r) => <RuleEditorCard key={r.id} rule={r} onSave={save} />)}
    </div>
  );
}

// Every listing currently under_review — a moderation rule match or a buyer
// report, see lib/productReports.ts#listFlaggedProductsForAdmin. Self-loading,
// same useState(null)-sentinel idiom as CategoriesAdmin/RiskSignals.
function FlaggedProducts({ onLoadFlaggedProducts, onModerateProduct, showToast }) {
  const [products, setProducts] = useState(null);
  const [failed, setFailed] = useState(false);
  const [acting, setActing] = useState(null);

  const load = () => {
    setFailed(false);
    onLoadFlaggedProducts().then(setProducts).catch(() => setFailed(true));
  };

  useEffect(load, []);

  const act = async (id, status, reason) => {
    setActing(id);
    try {
      await onModerateProduct(id, status, reason);
      setProducts((ps) => ps.filter((p) => p.id !== id));
      showToast?.(status === "removed" ? "Listing removed." : "Flag cleared.");
    } catch (err) {
      showToast?.(err.message || "Couldn't update that listing.", "error");
    } finally {
      setActing(null);
    }
  };

  if (failed) {
    return (
      <div className="flex items-start gap-3 bg-[#FDF0F4] rounded-xl p-3 mb-7">
        <AlertTriangle size={15} className="text-[#E64980] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-[12px] text-[#514B67] mb-2">Couldn&rsquo;t load flagged listings — this isn&rsquo;t the same as &ldquo;nothing flagged.&rdquo;</p>
          <button onClick={load} className="text-[11.5px] font-semibold text-[#E64980]">
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!products) return <p className="text-[12px] text-[#6B6483]">Loading flagged listings…</p>;
  if (products.length === 0) {
    return <p className="text-[12px] text-[#6B6483] mb-7">Nothing flagged right now.</p>;
  }
  return (
    <div className="space-y-3 mb-7">
      {products.map((p) => (
        <div key={p.id} className="bg-white border border-[#F5D9A8] rounded-[20px] p-4 shadow-sm shadow-[#4C1D95]/5">
          <div className="flex items-start justify-between mb-1">
            <div>
              <p className="text-[13px] font-semibold text-[#1E1B4B]">{p.name}</p>
              <p className="text-[11px] text-[#6B6483]">{p.seller}</p>
            </div>
            <Pill tone="gold"><ShieldAlert size={11} /> Needs review</Pill>
          </div>
          {p.moderationReason && (
            <p className="text-[12px] text-[#514B67] bg-[#FDF6EC] rounded-xl px-3 py-2 my-2.5">{p.moderationReason}</p>
          )}
          {p.openReportCount > 0 && (
            <p className="text-[11px] text-[#6B6483] mb-3">{p.openReportCount} open report{p.openReportCount === 1 ? "" : "s"}</p>
          )}
          <div className="flex gap-2">
            <button
              onClick={() => act(p.id, "removed", p.moderationReason || "Removed by an admin.")}
              disabled={acting !== null}
              className={`flex-1 text-white text-[12px] font-semibold py-2 rounded-xl ${acting !== null ? "opacity-60" : ""}`}
              style={{ background: "linear-gradient(135deg,#E64980,#C22468)" }}
            >
              {acting === p.id ? "Working…" : "Remove listing"}
            </button>
            <button
              onClick={() => act(p.id, "active", null)}
              disabled={acting !== null}
              className={`flex-1 bg-white border border-[#ECE9F7] text-[#6B6483] text-[12px] font-semibold py-2 rounded-xl ${acting !== null ? "opacity-60" : ""}`}
            >
              Clear flag
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

// The buyer "report this listing" queue — same shape as ReportedProblems
// below. Resolving as "resolved" removes the listing in the same call (see
// app/api/admin/product-reports/route.ts); "dismissed" only closes the report.
// Self-loading, same idiom as FlaggedProducts above.
function ProductReportsQueue({ onLoadProductReports, onResolveProductReport, showToast }) {
  const [reports, setReports] = useState(null);
  const [failed, setFailed] = useState(false);
  const [acting, setActing] = useState(null);

  const load = () => {
    setFailed(false);
    onLoadProductReports().then(setReports).catch(() => setFailed(true));
  };

  useEffect(load, []);

  const resolve = async (report, outcome) => {
    setActing(report.id);
    try {
      await onResolveProductReport(report.id, outcome, report.productId, report.productName);
      setReports((rs) => rs.filter((r) => r.id !== report.id));
      showToast?.(outcome === "resolved" ? "Listing removed." : "Report dismissed.");
    } catch (err) {
      showToast?.(err.message || "Couldn't resolve that report.", "error");
    } finally {
      setActing(null);
    }
  };

  if (failed) {
    return (
      <div className="flex items-start gap-3 bg-[#FDF0F4] rounded-xl p-3 mb-7">
        <AlertTriangle size={15} className="text-[#E64980] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-[12px] text-[#514B67] mb-2">Couldn&rsquo;t load reports — this isn&rsquo;t the same as &ldquo;none open.&rdquo;</p>
          <button onClick={load} className="text-[11.5px] font-semibold text-[#E64980]">
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!reports) return <p className="text-[12px] text-[#6B6483]">Loading reports…</p>;
  if (reports.length === 0) {
    return <p className="text-[12px] text-[#6B6483] mb-7">No open reports — every reported listing has been reviewed.</p>;
  }
  return (
    <div className="space-y-3 mb-7">
      {reports.map((r) => (
        <div key={r.id} className="bg-white border border-[#F5D9A8] rounded-[20px] p-4 shadow-sm shadow-[#4C1D95]/5">
          <div className="flex items-start justify-between mb-1">
            <div>
              <p className="text-[13px] font-semibold text-[#1E1B4B]">{r.productName ?? r.productId}</p>
              <p className="text-[11px] text-[#6B6483]">{r.productSeller} · reported by {r.reporterName ?? "a buyer"}</p>
            </div>
            <Pill tone="gold"><AlertTriangle size={11} /> {REPORT_REASON_LABELS[r.reason] ?? r.reason}</Pill>
          </div>
          {r.details && <p className="text-[12px] text-[#514B67] bg-[#FDF6EC] rounded-xl px-3 py-2 my-2.5">"{r.details}"</p>}
          <p className="text-[11px] text-[#6B6483] mb-3">Reported {new Date(r.createdAt).toLocaleDateString("en-NG", { day: "numeric", month: "short" })}</p>
          <div className="flex gap-2">
            <button
              onClick={() => resolve(r, "resolved")}
              disabled={acting !== null}
              className={`flex-1 text-white text-[12px] font-semibold py-2 rounded-xl ${acting !== null ? "opacity-60" : ""}`}
              style={{ background: "linear-gradient(135deg,#E64980,#C22468)" }}
            >
              {acting === r.id ? "Working…" : "Remove listing"}
            </button>
            <button
              onClick={() => resolve(r, "dismissed")}
              disabled={acting !== null}
              className={`flex-1 bg-white border border-[#ECE9F7] text-[#6B6483] text-[12px] font-semibold py-2 rounded-xl ${acting !== null ? "opacity-60" : ""}`}
            >
              Dismiss
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

// A paid Sponsored slide, reactively moderated the same way a listing is —
// it goes live the moment it's paid for (see lib/adCampaigns.ts), and this
// is the only place an admin can pull one down afterward. No separate
// approve-before-going-live step exists (see migration 040's note), so
// this list is the one real check on what's currently showing in every
// buyer's home carousel.
function AdCampaignCard({ campaign, onTakeDown }) {
  const [reasoning, setReasoning] = useState(false);
  const [reason, setReason] = useState("");
  const [acting, setActing] = useState(false);
  const isLive = new Date(campaign.endsAt).getTime() > Date.now();

  const confirmTakeDown = async () => {
    setActing(true);
    try {
      await onTakeDown(campaign.id, reason.trim() || null);
      setReasoning(false);
      setReason("");
    } finally {
      setActing(false);
    }
  };

  return (
    <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 shadow-sm shadow-[#4C1D95]/5 flex gap-3">
      <div className="relative w-20 h-20 rounded-xl overflow-hidden shrink-0 bg-[#F5F2FC]">
        <Image src={campaign.imageUrl} alt="" fill sizes="80px" className="object-cover" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2 mb-1">
          <p className="text-[13px] font-semibold text-[#1E1B4B] truncate">{campaign.headline}</p>
          {isLive ? (
            <Pill tone="green">Live</Pill>
          ) : campaign.takenDownAt ? (
            <Pill tone="gold">Taken down</Pill>
          ) : (
            <Pill>Ended</Pill>
          )}
        </div>
        <p className="text-[11.5px] text-[#6B6483] mb-1.5 line-clamp-2">{campaign.body}</p>
        <p className="text-[10px] text-[#8A8372]">
          {naira(campaign.amount)} · {isLive ? "until" : campaign.takenDownAt ? "taken down" : "ended"}{" "}
          {new Date(campaign.takenDownAt ?? campaign.endsAt).toLocaleDateString("en-NG", { day: "numeric", month: "short" })}
          {" · "}
          {campaign.impressions.toLocaleString("en-NG")} impressions · {campaign.clicks.toLocaleString("en-NG")} clicks
        </p>

        {isLive && !reasoning && (
          <button onClick={() => setReasoning(true)} className="text-[11px] font-semibold text-[#E64980] mt-2">
            Take down
          </button>
        )}
        {isLive && reasoning && (
          <div className="mt-2">
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason (shown to the seller, optional)"
              className="w-full text-[11.5px] border border-[#ECE9F7] rounded-lg px-2.5 py-1.5 outline-none mb-1.5"
            />
            <div className="flex gap-2">
              <button
                onClick={confirmTakeDown}
                disabled={acting}
                className="text-[11px] font-semibold text-white px-3 py-1.5 rounded-lg disabled:opacity-60"
                style={{ background: "linear-gradient(135deg,#E64980,#C22468)" }}
              >
                {acting ? "…" : "Confirm take down"}
              </button>
              <button onClick={() => { setReasoning(false); setReason(""); }} className="text-[11px] font-semibold text-[#6B6483]">
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function AdCampaignsAdmin({ onLoadAdCampaigns, onTakeDownAdCampaign, showToast }) {
  const [campaigns, setCampaigns] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = () => {
    setFailed(false);
    onLoadAdCampaigns().then(setCampaigns).catch(() => setFailed(true));
  };

  useEffect(load, []);

  const takeDown = async (id, reason) => {
    try {
      const updated = await onTakeDownAdCampaign(id, reason);
      setCampaigns((cs) => cs.map((c) => (c.id === id ? updated : c)));
      showToast?.("Campaign taken down.");
    } catch (err) {
      showToast?.(err.message || "Couldn't take down that campaign.", "error");
    }
  };

  if (failed) {
    return (
      <div className="flex items-start gap-3 bg-[#FDF0F4] rounded-xl p-3 mb-7">
        <AlertTriangle size={15} className="text-[#E64980] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-[12px] text-[#514B67] mb-2">Couldn&rsquo;t load ad campaigns.</p>
          <button onClick={load} className="text-[11.5px] font-semibold text-[#E64980]">
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!campaigns) return <p className="text-[12px] text-[#6B6483] mb-7">Loading ad campaigns…</p>;
  if (campaigns.length === 0) {
    return <p className="text-[12px] text-[#6B6483] mb-7">No ad campaigns have been purchased yet.</p>;
  }
  return (
    <div className="space-y-3 mb-7">
      {campaigns.map((c) => <AdCampaignCard key={c.id} campaign={c} onTakeDown={takeDown} />)}
    </div>
  );
}

// Real, computed-from-actual-orders signals — never a fabricated "fraud
// score." See lib/risk.ts for exactly what "risk" means here (a seller's
// real dispute rate, gated on a minimum order count so one bad order out
// of one doesn't read as "100% risk").
function RiskSignals({ onLoadRiskSignals }) {
  const [signals, setSignals] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = () => {
    setFailed(false);
    onLoadRiskSignals().then(setSignals).catch(() => setFailed(true));
  };

  useEffect(load, []);

  if (failed) {
    return (
      <div className="flex items-start gap-3 bg-[#FDF0F4] rounded-xl p-3">
        <AlertTriangle size={15} className="text-[#E64980] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-[12px] text-[#514B67] mb-2">Couldn&rsquo;t load risk signals.</p>
          <button onClick={load} className="text-[11.5px] font-semibold text-[#E64980]">
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!signals) return <p className="text-[12px] text-[#6B6483]">Loading risk signals…</p>;
  if (signals.length === 0) {
    return <p className="text-[12px] text-[#6B6483]">No seller currently has a statistically meaningful dispute pattern.</p>;
  }

  return (
    <div className="space-y-2.5">
      {signals.map((s) => (
        <div key={s.sellerId ?? s.sellerName} className="bg-white border border-[#ECE9F7] rounded-xl p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-[#1E1B4B] truncate">{s.sellerName}</p>
            <p className="text-[11px] text-[#6B6483]">{s.disputedOrders} disputed of {s.totalOrders} orders</p>
          </div>
          <Pill tone={s.disputeRate >= 0.3 ? "red" : "gold"}>{Math.round(s.disputeRate * 100)}% disputed</Pill>
        </div>
      ))}
    </div>
  );
}

const ANALYTICS_WINDOWS = [
  { value: 7, label: "7d" },
  { value: 30, label: "30d" },
  { value: 90, label: "90d" },
];

// A row of proportional-height divs — the same zero-dependency, plain-div
// approach as StatCard above, deliberately not a charting library for one
// bar chart. Height is relative to the window's own max, not a fixed scale,
// so a quiet week and a busy one both render legibly.
function Sparkbars({ points, valueKey, color }) {
  const max = Math.max(1, ...points.map((p) => p[valueKey]));
  return (
    <div className="flex items-end gap-[3px] h-16">
      {points.map((p) => (
        <div
          key={p.date}
          title={`${p.date}: ${p[valueKey]}`}
          className="flex-1 min-w-[2px] rounded-t-sm"
          style={{ height: `${Math.max(2, (p[valueKey] / max) * 100)}%`, background: color }}
        />
      ))}
    </div>
  );
}

function AnalyticsSection({ title, points, valueKey, color, formatValue }) {
  const total = points.reduce((sum, p) => sum + p[valueKey], 0);
  return (
    <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-3">
      <div className="flex items-center justify-between mb-3">
        <p className="text-[12px] font-semibold text-[#1E1B4B]">{title}</p>
        <p className="text-[15px] font-bold text-[#1E1B4B]" style={{ fontFamily: "var(--font-fraunces), Fraunces, serif" }}>
          {formatValue ? formatValue(total) : total}
        </p>
      </div>
      <Sparkbars points={points} valueKey={valueKey} color={color} />
      <div className="flex justify-between text-[9.5px] text-[#8A8372] mt-1.5">
        <span>{points[0]?.date}</span>
        <span>{points[points.length - 1]?.date}</span>
      </div>
    </div>
  );
}

// Every series here is a live GROUP BY over real orders/users/sellers rows
// (see lib/analytics.ts#getPlatformAnalytics) — never a projected trend.
// Same self-loading convention as RiskSignals/CategoriesAdmin above.
function AnalyticsAdmin({ onLoadAnalytics, showToast }) {
  const [days, setDays] = useState(30);
  const [analytics, setAnalytics] = useState(null);

  useEffect(() => {
    onLoadAnalytics(days)
      .then(setAnalytics)
      .catch((err) => {
        setAnalytics(null);
        showToast?.(err.message || "Couldn't load analytics.", "error");
      });
  }, [days]);

  return (
    <div>
      <div className="flex gap-1.5 mb-4">
        {ANALYTICS_WINDOWS.map((w) => (
          <button
            key={w.value}
            onClick={() => setDays(w.value)}
            className={`text-[12px] font-semibold px-3 py-1.5 rounded-full ${
              days === w.value ? "text-white" : "text-[#514B67] bg-white border border-[#ECE9F7]"
            }`}
            style={days === w.value ? { background: "linear-gradient(135deg,#A855F7,#7C3AED)" } : undefined}
          >
            {w.label}
          </button>
        ))}
      </div>

      {!analytics && <p className="text-[12px] text-[#6B6483]">Loading analytics…</p>}

      {analytics && (
        <>
          <AnalyticsSection title={`Orders placed (last ${analytics.windowDays}d)`} points={analytics.orderVolume} valueKey="count" color="#7C3AED" />
          <AnalyticsSection title="Platform revenue from orders (commission earned)" points={analytics.revenue} valueKey="amount" color="#F59E0B" formatValue={naira} />
          <AnalyticsSection title="New signups" points={analytics.newUsers} valueKey="count" color="#22C55E" />
          <AnalyticsSection title="New sellers" points={analytics.newSellers} valueKey="count" color="#3B82F6" />
        </>
      )}
    </div>
  );
}

// The alert center — deliberately NOT a new signal (see lib/alerts.ts).
// Every item is a count this dashboard already computes for its own tab;
// this just surfaces whichever are currently non-zero in one feed, and
// tapping one jumps straight to that tab via the same onNavigate the
// Overview tab's StatCards already use.
function AlertsCenter({ alerts, failed, onRetry, onNavigate }) {
  // Distinct from "Nothing needs attention" on purpose — a failed fetch
  // used to be swallowed into the same empty-array state as a genuine
  // all-clear, so a real backend error read as reassurance instead of a
  // problem. An admin trusting that false all-clear is worse than no
  // alert center at all.
  if (failed) {
    return (
      <div className="flex items-start gap-3 bg-[#FDF0F4] rounded-xl p-3">
        <AlertTriangle size={15} className="text-[#E64980] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-[12px] text-[#514B67] mb-2">Couldn&rsquo;t load alerts — this isn&rsquo;t the same as &ldquo;nothing needs attention.&rdquo;</p>
          <button onClick={onRetry} className="text-[11.5px] font-semibold text-[#E64980]">
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!alerts) return <p className="text-[12px] text-[#6B6483]">Loading alerts…</p>;
  if (alerts.length === 0) {
    return <p className="text-[12px] text-[#6B6483]">Nothing needs attention right now.</p>;
  }
  return (
    <div className="space-y-2.5">
      {alerts.map((a) => (
        <button
          key={a.id}
          onClick={() => onNavigate(a.tab)}
          className="w-full text-left bg-white border border-[#ECE9F7] rounded-[20px] p-4 flex items-start gap-3"
        >
          <div
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
              a.severity === "critical" ? "bg-[#FDF0F4]" : "bg-[#FDF6EC]"
            }`}
          >
            <AlertTriangle size={14} className={a.severity === "critical" ? "text-[#E64980]" : "text-[#D97706]"} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-[#1E1B4B]">{a.title}</p>
              <Pill tone={a.severity === "critical" ? "red" : "gold"}>{a.count}</Pill>
            </div>
            <p className="text-[11px] text-[#6B6483] mt-0.5">{a.description}</p>
          </div>
          <ChevronRight size={14} className="text-[#B7AFD6] mt-1 shrink-0" />
        </button>
      ))}
    </div>
  );
}

function AlertsAdmin({ onLoadAlerts, onNavigate }) {
  const [alerts, setAlerts] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = () => {
    setFailed(false);
    onLoadAlerts()
      .then(setAlerts)
      .catch(() => setFailed(true));
  };

  useEffect(load, []);

  return <AlertsCenter alerts={alerts} failed={failed} onRetry={load} onNavigate={onNavigate} />;
}

const TICKET_STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "open", label: "Open" },
  { value: "resolved", label: "Resolved" },
];

// The ticket conversation itself, shown in place of the list once an admin
// opens one — mirrors Thread.jsx's message-bubble layout but stays local to
// this tab (no full-screen overlay) since "Mark resolved" needs to live in
// the same header as the back button.
function AdminTicketThread({ ticket, messages, loading, onBack, onSend, onResolve, showToast }) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [resolving, setResolving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await onSend(ticket.id, body);
      setDraft("");
    } catch (err) {
      // Keep the draft on failure — same reasoning as Thread.jsx's submit —
      // so a network blip doesn't make the admin retype a long reply.
      showToast?.(err.message || "Couldn't send that reply.", "error");
    } finally {
      setSending(false);
    }
  };

  const resolve = async () => {
    setResolving(true);
    try {
      await onResolve(ticket.id);
      showToast?.("Ticket marked resolved.");
    } catch (err) {
      showToast?.(err.message || "Couldn't resolve that ticket.", "error");
    } finally {
      setResolving(false);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <button onClick={onBack} className="flex items-center gap-1 text-[12px] font-semibold text-[#514B67]">
          <ChevronLeft size={14} /> Back to tickets
        </button>
        {ticket.status !== "resolved" && (
          <button
            onClick={resolve}
            disabled={resolving}
            className="text-[11.5px] font-semibold text-[#7C3AED] bg-[#F5F2FC] px-3 py-1.5 rounded-full disabled:opacity-60"
          >
            {resolving ? "Resolving…" : "Mark resolved"}
          </button>
        )}
      </div>

      <div className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 mb-3">
        <div className="flex items-center justify-between mb-1 gap-2">
          <p className="text-[13px] font-semibold text-[#1E1B4B] flex items-center gap-1.5 min-w-0">
            {ticket.priority && <Zap size={13} className="text-[#F59E0B] shrink-0" fill="#F59E0B" />}
            <span className="truncate">{ticket.subject}</span>
          </p>
          <div className="flex items-center gap-1.5 shrink-0">
            {ticket.priority && <Pill tone="gold">Priority</Pill>}
            {ticket.status === "resolved" ? <Pill tone="green">Resolved</Pill> : <Pill tone="gold">Open</Pill>}
          </div>
        </div>
        <p className="text-[11px] text-[#6B6483]">{ticket.userName || ticket.userPhone || "User"}</p>
      </div>

      <div className="space-y-2.5 mb-4">
        {loading && <p className="text-[12px] text-[#6B6483]">Loading…</p>}
        {!loading &&
          messages.map((m) => (
            <div key={m.id} className={`flex ${m.isAdmin ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 ${m.isAdmin ? "text-white" : "bg-white border border-[#ECE9F7] text-[#1E1B4B]"}`}
                style={m.isAdmin ? { background: "linear-gradient(135deg,#A855F7,#7C3AED)" } : {}}
              >
                <p className="text-[13px] leading-relaxed">{m.body}</p>
                <p className={`text-[10px] mt-1 ${m.isAdmin ? "text-white/70" : "text-[#8A8372]"}`}>
                  {new Date(m.createdAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}
                </p>
              </div>
            </div>
          ))}
      </div>

      <form onSubmit={submit} className="flex items-center gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Reply…"
          className="flex-1 border border-[#ECE9F7] rounded-full px-4 py-2.5 text-[13px] outline-none"
        />
        <button
          type="submit"
          disabled={!draft.trim() || sending}
          className="text-white text-[12.5px] font-semibold px-4 py-2.5 rounded-full disabled:opacity-40"
          style={{ background: "linear-gradient(135deg,#A855F7,#7C3AED)" }}
        >
          {sending ? "Sending…" : "Send"}
        </button>
      </form>
    </div>
  );
}

// Any admin with the "support" domain can answer any ticket — see
// lib/support.ts. The list is self-loading (same convention as
// RiskSignals/CategoriesAdmin above); opening a ticket swaps this tab's
// content for AdminTicketThread rather than a separate overlay.
function SupportAdmin({ onLoadTickets, onLoadTicket, onSendTicketMessage, onResolveTicket, showToast }) {
  const [statusFilter, setStatusFilter] = useState("");
  const [tickets, setTickets] = useState(null);
  const [openTicket, setOpenTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingThread, setLoadingThread] = useState(false);

  const [ticketsFailed, setTicketsFailed] = useState(false);
  // Bumped on every open/back so a slow onLoadTicket response for a ticket
  // the admin already left can't land late and silently swap the screen
  // back to it — same guard as MainApp.jsx's threadRequestRef/ticketRequestRef.
  const openRequestRef = useRef(0);

  const loadTickets = () => {
    setTicketsFailed(false);
    onLoadTickets(statusFilter || undefined)
      .then(setTickets)
      .catch(() => setTicketsFailed(true));
  };

  useEffect(loadTickets, [statusFilter]);

  const open = async (t) => {
    const requestId = ++openRequestRef.current;
    setOpenTicket(t);
    setLoadingThread(true);
    try {
      const { ticket, messages: msgs } = await onLoadTicket(t.id);
      if (openRequestRef.current !== requestId) return;
      setOpenTicket(ticket);
      setMessages(msgs);
      setTickets((ts) => ts?.map((x) => (x.id === t.id ? { ...x, adminHasUnread: false } : x)) ?? ts);
    } catch (err) {
      if (openRequestRef.current === requestId) {
        showToast?.(err.message || "Couldn't load that ticket.", "error");
      }
    } finally {
      if (openRequestRef.current === requestId) setLoadingThread(false);
    }
  };

  const send = async (id, body) => {
    const message = await onSendTicketMessage(id, body);
    setMessages((ms) => [...ms, message]);
  };

  const resolve = async (id) => {
    const updated = await onResolveTicket(id);
    setOpenTicket(updated);
    setTickets((ts) => ts?.map((x) => (x.id === id ? { ...x, ...updated } : x)) ?? ts);
  };

  if (openTicket) {
    return (
      <AdminTicketThread
        ticket={openTicket}
        messages={messages}
        loading={loadingThread}
        onBack={() => {
          openRequestRef.current++;
          setOpenTicket(null);
        }}
        onSend={send}
        onResolve={resolve}
        showToast={showToast}
      />
    );
  }

  return (
    <div>
      <div className="flex gap-1.5 mb-4">
        {TICKET_STATUS_FILTERS.map((f) => (
          <button
            key={f.value}
            onClick={() => setStatusFilter(f.value)}
            className={`text-[12px] font-semibold px-3 py-1.5 rounded-full ${
              statusFilter === f.value ? "text-white" : "text-[#514B67] bg-white border border-[#ECE9F7]"
            }`}
            style={statusFilter === f.value ? { background: "linear-gradient(135deg,#A855F7,#7C3AED)" } : undefined}
          >
            {f.label}
          </button>
        ))}
      </div>

      {ticketsFailed && (
        <div className="flex items-start gap-3 bg-[#FDF0F4] rounded-xl p-3">
          <AlertTriangle size={15} className="text-[#E64980] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-[12px] text-[#514B67] mb-2">Couldn&rsquo;t load tickets — this isn&rsquo;t the same as &ldquo;none match.&rdquo;</p>
            <button onClick={loadTickets} className="text-[11.5px] font-semibold text-[#E64980]">
              Try again
            </button>
          </div>
        </div>
      )}
      {!ticketsFailed && !tickets && <p className="text-[12px] text-[#6B6483]">Loading tickets…</p>}
      {!ticketsFailed && tickets && tickets.length === 0 && <p className="text-[12px] text-[#6B6483]">No support tickets match.</p>}

      <motion.div className="space-y-2.5" initial="hidden" animate="visible" variants={BOUNCE_CONTAINER}>
        {tickets?.map((t) => (
          <motion.button
            key={t.id}
            variants={BOUNCE_ITEM}
            onClick={() => open(t)}
            {...bouncyPress}
            className={`w-full text-left bg-white border rounded-[20px] p-4 flex items-center justify-between gap-3 ${
              t.priority ? "border-l-4 border-l-[#F59E0B]" : ""
            } ${t.adminHasUnread ? "border-[#E4D9FA] bg-[#F5F2FC]" : "border-[#ECE9F7]"}`}
          >
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[#1E1B4B] truncate flex items-center gap-1.5">
                {t.priority && <Zap size={12} className="text-[#F59E0B] shrink-0" fill="#F59E0B" />}
                <span className="truncate">{t.subject}</span>
              </p>
              <p className="text-[11px] text-[#6B6483]">{t.userName || t.userPhone || "User"}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {t.priority && <Pill tone="gold">Priority</Pill>}
              {t.status === "resolved" ? <Pill tone="green">Resolved</Pill> : <Pill tone="gold">Open</Pill>}
              <ChevronRight size={14} className="text-[#B7AFD6]" />
            </div>
          </motion.button>
        ))}
      </motion.div>
    </div>
  );
}

export default function AdminQueue({
  sellers,
  requests,
  onSellerStatusChange,
  adminActions = [],
  otpStats = null,
  overview = null,
  onLookupUser,
  onPromoteToAdmin,
  onDemoteFromAdmin,
  reportedOrders = [],
  onResolveOrderIssue,
  onCheckSellerIdentityStatus,
  onPreviewSellerIdentityBackfill,
  onApplySellerIdentityBackfill,
  currentAdminId,
  currentAdminRole,
  showToast,
  sellerVerifications = [],
  sellerVerificationsFailed = false,
  onRetrySellerVerifications,
  onReviewSellerVerification,
  onLoadUsers,
  onSetUserSuspended,
  onLoadFeeConfig,
  onSetFeeConfig,
  onLoadPayouts,
  onMarkPayoutPaid,
  onRetryPayout,
  onLoadPlans,
  onUpdatePlan,
  onLoadBoostPlans,
  onUpdateBoostPlan,
  onLoadAdCampaignPlans,
  onUpdateAdCampaignPlan,
  onLoadAdCampaigns,
  onTakeDownAdCampaign,
  onLoadCategories,
  onCreateCategory,
  onUpdateCategory,
  onLoadModerationRules,
  onCreateModerationRule,
  onUpdateModerationRule,
  onLoadFlaggedProducts,
  onModerateProduct,
  onLoadProductReports,
  onResolveProductReport,
  onLoadRiskSignals,
  onLoadTickets,
  onLoadTicket,
  onSendTicketMessage,
  onResolveTicket,
  onLoadAnalytics,
  onLoadAlerts,
  onSendBroadcast,
  onLeaveAdmin,
  onLookupTransaction,
  onCorrectTransaction,
  onGrantSubscription,
}) {
  const unmatched = requests.filter((r) => r.offerCount === 0);
  const can = (permission) => hasAdminPermission(currentAdminRole, permission);
  const isSuperAdmin = currentAdminRole === "super_admin";

  // Every tab here backs a real, already-working screen — there's
  // deliberately no dedicated Transactions tab yet (the ledger itself is
  // real, see GET /api/admin/transactions, just with no screen); boost
  // pricing lives inside the Plans tab rather than getting its own, since
  // it's the same "editable priced plan" concept as Store/FindIt Pro.
  // Adding a tab for a system that isn't built would be exactly the "looks
  // complete but isn't" problem this dashboard exists to avoid.
  const TABS = [
    { key: "overview", label: "Overview", icon: LayoutGrid },
    { key: "alerts", label: "Alerts", icon: Bell },
    can("moderation") && { key: "sellers", label: "Sellers", icon: Store },
    can("verification") && { key: "verification", label: "Verification", icon: BadgeCheck },
    can("users") && { key: "users", label: "Users", icon: Users },
    can("users") && { key: "referrals", label: "Referrals", icon: Gift },
    can("finance") && { key: "payments", label: "Payments", icon: CreditCard },
    can("finance") && { key: "plans", label: "Plans", icon: Settings2 },
    can("finance") && { key: "analytics", label: "Analytics", icon: BarChart3 },
    can("moderation") && { key: "categories", label: "Categories", icon: Tag },
    can("moderation") && { key: "moderation", label: "Moderation", icon: Ban },
    can("moderation") && { key: "risk", label: "Risk", icon: ShieldAlert },
    can("support") && { key: "support", label: "Support", icon: MessageCircle },
    { key: "requests", label: "Requests", icon: AlertTriangle },
    isSuperAdmin && { key: "admin", label: "Admin tools", icon: UserPlus },
    // Cross-domain audit trail (every admin's actions, not just this
    // admin's own domain) — same super_admin-only visibility as Admin
    // tools above, and matching GET /api/admin/actions server-side.
    isSuperAdmin && { key: "activity", label: "Activity", icon: ShieldCheck },
  ].filter(Boolean);

  const [tab, setTab] = useState("overview");
  const activeTab = TABS.some((t) => t.key === tab) ? tab : TABS[0].key;

  return (
    <div className="px-5 pt-6 pb-10">
      <div className="flex items-center gap-2 mb-4">
        <motion.span initial={wiggleIn.initial} animate={wiggleIn.animate} transition={SPRING_BOUNCY} className="flex">
          <ClipboardList size={17} className="text-[#7C3AED]" />
        </motion.span>
        <h1 className="text-[19px] font-bold text-[#1E1B4B]" style={{ fontFamily: "var(--font-fraunces), Fraunces, serif" }}>Admin dashboard</h1>
        {currentAdminRole && !isSuperAdmin && (
          <span className="text-[10px] font-semibold text-[#7C3AED] bg-[#F5F2FC] px-2 py-1 rounded-full">
            {ADMIN_ROLES.find((r) => r.value === currentAdminRole)?.label}
          </span>
        )}
        {onLeaveAdmin && (
          <motion.button
            onClick={onLeaveAdmin}
            {...bouncyPress}
            className="ml-auto flex items-center gap-1.5 text-[11px] font-semibold text-[#7C3AED] px-2.5 py-1.5 rounded-full border border-[#ECE9F7] bg-white shrink-0"
          >
            <LogOut size={11} /> Leave admin
          </motion.button>
        )}
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-4 mb-1 -mx-5 px-5">
        {TABS.map((t) => (
          <motion.button
            key={t.key}
            onClick={() => setTab(t.key)}
            whileTap={{ scale: 0.95 }}
            transition={SPRING_BOUNCY}
            className={`flex items-center gap-1.5 text-[12.5px] font-semibold px-3.5 py-2 rounded-full whitespace-nowrap shrink-0 transition-colors duration-150 ${
              activeTab === t.key ? "text-white" : "text-[#514B67] bg-white border border-[#ECE9F7]"
            }`}
            style={activeTab === t.key ? { background: "linear-gradient(135deg,#A855F7,#7C3AED)" } : undefined}
          >
            <t.icon size={13} /> {t.label}
          </motion.button>
        ))}
      </div>

      {activeTab === "overview" && <AdminOverview overview={overview} onNavigate={setTab} />}

      {activeTab === "alerts" && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <Bell size={13} className="text-[#7C3AED]" /> What needs attention
          </p>
          <p className="text-[11px] text-[#6B6483] mb-3 -mt-2">
            Every item here is a real count already shown on its own tab — nothing here is a new signal.
          </p>
          <AlertsAdmin onLoadAlerts={onLoadAlerts} onNavigate={setTab} />
        </>
      )}

      {activeTab === "sellers" && can("moderation") && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <PackageX size={13} className="text-[#D97706]" /> Reported problems
            {reportedOrders.length > 0 && (
              <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#D97706] text-white text-[10px] font-bold flex items-center justify-center">
                {reportedOrders.length}
              </span>
            )}
          </p>
          <ReportedProblems orders={reportedOrders} onResolve={onResolveOrderIssue} />

          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-1">Seller accounts</p>
          <p className="text-[11px] text-[#6B6483] mb-3">
            Controls whether a seller can list, send offers, or edit listings at all — pending and suspended now
            actually restrict this, not just rejected.
          </p>
          <SellerAccountList sellers={sellers} onStatusChange={onSellerStatusChange} />
        </>
      )}

      {activeTab === "verification" && can("verification") && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <BadgeCheck size={13} className="text-[#7C3AED]" /> Seller trust verification
            {sellerVerifications.length > 0 && (
              <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#7C3AED] text-white text-[10px] font-bold flex items-center justify-center">
                {sellerVerifications.length}
              </span>
            )}
          </p>
          <p className="text-[11px] text-[#6B6483] mb-3 -mt-2">
            Separate from basic account approval — this drives the public New/Verified/Trusted badge.
          </p>
          <VerificationSubmissions
            submissions={sellerVerifications}
            failed={sellerVerificationsFailed}
            onRetry={onRetrySellerVerifications}
            onReview={onReviewSellerVerification}
            showToast={showToast}
          />
        </>
      )}

      {activeTab === "users" && can("users") && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <Users size={13} className="text-[#7C3AED]" /> All accounts
          </p>
          <p className="text-[11px] text-[#6B6483] mb-3 -mt-2">
            Platform-wide suspend/reactivate — independent of a seller's own approve/reject/suspend status above.
          </p>
          <UsersManagement onLoadUsers={onLoadUsers} onSetSuspended={onSetUserSuspended} currentAdminId={currentAdminId} />
        </>
      )}

      {activeTab === "referrals" && can("users") && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <Gift size={13} className="text-[#7C3AED]" /> Referral program
          </p>
          <AdminReferrals showToast={showToast} />
        </>
      )}

      {activeTab === "payments" && can("finance") && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <CreditCard size={13} className="text-[#7C3AED]" /> Platform fees & seller payouts
          </p>
          <p className="text-[11px] text-[#6B6483] mb-3 -mt-2">
            Fee changes only affect orders paid from now on — past orders keep the fee that was in force when they were paid.
          </p>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3">Verify a transaction</p>
          <TransactionLookup
            onLookup={onLookupTransaction}
            onCorrect={onCorrectTransaction}
            showToast={showToast}
          />

          <PaymentsAdmin
            onLoadFeeConfig={onLoadFeeConfig}
            onSetFeeConfig={onSetFeeConfig}
            onLoadPayouts={onLoadPayouts}
            onMarkPayoutPaid={onMarkPayoutPaid}
            onRetryPayout={onRetryPayout}
            showToast={showToast}
          />
        </>
      )}

      {activeTab === "plans" && can("finance") && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <Settings2 size={13} className="text-[#7C3AED]" /> Plan editor
          </p>
          <p className="text-[11px] text-[#6B6483] mb-3 -mt-2">
            Price/limit changes apply going forward — an already-active subscription keeps whatever
            it's currently on until it renews or is changed.
          </p>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3">Activate a plan manually</p>
          <GrantPlan onLoadPlans={onLoadPlans} onGrant={onGrantSubscription} showToast={showToast} />

          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3">Plan editor</p>
          <PlansAdmin
            onLoadPlans={onLoadPlans}
            onUpdatePlan={onUpdatePlan}
            onLoadBoostPlans={onLoadBoostPlans}
            onUpdateBoostPlan={onUpdateBoostPlan}
            onLoadAdCampaignPlans={onLoadAdCampaignPlans}
            onUpdateAdCampaignPlan={onUpdateAdCampaignPlan}
            showToast={showToast}
          />
        </>
      )}

      {activeTab === "analytics" && can("finance") && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <BarChart3 size={13} className="text-[#7C3AED]" /> Platform analytics
          </p>
          <p className="text-[11px] text-[#6B6483] mb-3 -mt-2">
            Real daily totals from actual orders/users/sellers — never a projected trend.
          </p>
          <AnalyticsAdmin onLoadAnalytics={onLoadAnalytics} showToast={showToast} />
        </>
      )}

      {activeTab === "categories" && can("moderation") && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <Tag size={13} className="text-[#7C3AED]" /> Categories
          </p>
          <p className="text-[11px] text-[#6B6483] mb-3 -mt-2">
            Renaming or deactivating a category never touches listings/requests already tagged with
            it — only new ones stop being able to pick it once it's inactive.
          </p>
          <CategoriesAdmin
            onLoadCategories={onLoadCategories}
            onCreateCategory={onCreateCategory}
            onUpdateCategory={onUpdateCategory}
            showToast={showToast}
          />
        </>
      )}

      {activeTab === "moderation" && can("moderation") && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <ShieldAlert size={13} className="text-[#D97706]" /> Flagged listings
          </p>
          <FlaggedProducts
            onLoadFlaggedProducts={onLoadFlaggedProducts}
            onModerateProduct={onModerateProduct}
            showToast={showToast}
          />

          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <AlertTriangle size={13} className="text-[#D97706]" /> Reported listings
          </p>
          <ProductReportsQueue
            onLoadProductReports={onLoadProductReports}
            onResolveProductReport={onResolveProductReport}
            showToast={showToast}
          />

          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <Ban size={13} className="text-[#7C3AED]" /> Prohibited-item rules
          </p>
          <p className="text-[11px] text-[#6B6483] mb-3 -mt-2">
            A 'block' rule refuses a matching listing outright; 'flag' lets it through but queues it
            here for a human look. Matched case-insensitively against a listing's name and description.
          </p>
          <ModerationRulesAdmin
            onLoadRules={onLoadModerationRules}
            onCreateRule={onCreateModerationRule}
            onUpdateRule={onUpdateModerationRule}
            showToast={showToast}
          />

          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <Megaphone size={13} className="text-[#7C3AED]" /> Ad campaigns
          </p>
          <p className="text-[11px] text-[#6B6483] mb-3 -mt-2">
            Every paid Sponsored slide, live and past — a campaign goes live the moment it's paid for
            (same as a boost), so this is the one review step before it's taken down.
          </p>
          <AdCampaignsAdmin
            onLoadAdCampaigns={onLoadAdCampaigns}
            onTakeDownAdCampaign={onTakeDownAdCampaign}
            showToast={showToast}
          />
        </>
      )}

      {activeTab === "risk" && can("moderation") && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <ShieldAlert size={13} className="text-[#7C3AED]" /> Seller risk signals
          </p>
          <p className="text-[11px] text-[#6B6483] mb-3 -mt-2">
            Real dispute rate from actual order history — never a predicted score. A seller needs
            at least {" "}
            {/* keep in sync with lib/risk.ts#MIN_ORDERS_FOR_DISPUTE_RATE */}
            3 real orders before a rate shows up here at all.
          </p>
          <RiskSignals onLoadRiskSignals={onLoadRiskSignals} />
        </>
      )}

      {activeTab === "support" && can("support") && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <MessageCircle size={13} className="text-[#7C3AED]" /> Support tickets
          </p>
          <p className="text-[11px] text-[#6B6483] mb-3 -mt-2">
            Real tickets from Help & support in the app — any admin here can reply, and resolving is
            explicit; a user's own reply on a resolved ticket reopens it automatically.
          </p>
          <SupportAdmin
            onLoadTickets={onLoadTickets}
            onLoadTicket={onLoadTicket}
            onSendTicketMessage={onSendTicketMessage}
            onResolveTicket={onResolveTicket}
            showToast={showToast}
          />
        </>
      )}

      {activeTab === "requests" && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3">Unmatched requests</p>
          <div className="space-y-3">
            {unmatched.length === 0 && (
              <p className="text-[12px] text-[#6B6483]">Every open request has at least one offer.</p>
            )}
            {unmatched.map((r) => (
              <div key={r.id} className="bg-white border border-[#ECE9F7] rounded-[20px] p-4 flex items-start gap-3 shadow-sm shadow-[#4C1D95]/5">
                <AlertTriangle size={15} className="text-[#F59E0B] mt-0.5 shrink-0" />
                <div>
                  <p className="text-[13px] font-semibold text-[#1E1B4B]">{r.title}</p>
                  <p className="text-[11px] text-[#6B6483]">{r.posted}, no match yet</p>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {activeTab === "admin" && isSuperAdmin && (
        <>
          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <UserPlus size={13} className="text-[#7C3AED]" /> Team & admin access
          </p>
          <div className="mb-7">
            <TeamAccess
              onLookupUser={onLookupUser}
              onPromoteToAdmin={onPromoteToAdmin}
              onDemoteFromAdmin={onDemoteFromAdmin}
              currentAdminId={currentAdminId}
              showToast={showToast}
            />
          </div>

          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <Link2 size={13} className="text-[#7C3AED]" /> Seller identity migration
          </p>
          <SellerIdentityMigration
            onCheckStatus={onCheckSellerIdentityStatus}
            onPreview={onPreviewSellerIdentityBackfill}
            onApply={onApplySellerIdentityBackfill}
            showToast={showToast}
          />

          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 mt-7 flex items-center gap-1.5">
            <Bell size={13} className="text-[#7C3AED]" /> Broadcast announcement
          </p>
          <p className="text-[11px] text-[#6B6483] mb-3 -mt-2">
            Sends a real notification to every matching account right now — rate-limited, and it
            respects each recipient's own notification preference.
          </p>
          <BroadcastForm onSendBroadcast={onSendBroadcast} showToast={showToast} />
        </>
      )}

      {activeTab === "activity" && (
        <>
          {otpStats && (
            <>
              <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 flex items-center gap-1.5">
                <MessageSquareText size={13} className="text-[#7C3AED]" /> OTP activity (last {otpStats.windowDays} days)
              </p>
              <div className="grid grid-cols-3 gap-2.5 mb-2">
                {[
                  ["Codes sent", otpStats.totalRequested],
                  ["Verified", otpStats.totalVerified],
                  ["Expired unused", otpStats.totalExpiredUnverified],
                  ["Wrong attempts", otpStats.totalFailedAttempts],
                  ["Resends", otpStats.totalResends],
                  ["Signup / Reset", `${otpStats.signupRequests} / ${otpStats.resetRequests}`],
                ].map(([label, value]) => (
                  <div key={label} className="bg-white border border-[#ECE9F7] rounded-xl px-3 py-2.5">
                    <p className="text-[15px] font-bold text-[#1E1B4B]" style={{ fontFamily: "var(--font-fraunces), Fraunces, serif" }}>{value}</p>
                    <p className="text-[10.5px] text-[#6B6483]">{label}</p>
                  </div>
                ))}
              </div>
            </>
          )}

          <p className="text-[12px] font-semibold text-[#1E1B4B] uppercase tracking-wide mb-3 mt-7 flex items-center gap-1.5">
            <ShieldCheck size={13} className="text-[#7C3AED]" /> Admin activity log
          </p>
          <div className="space-y-2">
            {adminActions.length === 0 && (
              <p className="text-[12px] text-[#6B6483]">No admin actions recorded yet.</p>
            )}
            {adminActions.map((a) => (
              <div key={a.id} className="bg-white border border-[#ECE9F7] rounded-xl px-3 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[12px] text-[#1E1B4B] truncate">{describeAction(a)}</p>
                  <p className="text-[10.5px] text-[#8A8372]">by {a.adminName || "an admin"}</p>
                </div>
                <span className="text-[10px] text-[#8A8372] whitespace-nowrap shrink-0">
                  {new Date(a.createdAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
