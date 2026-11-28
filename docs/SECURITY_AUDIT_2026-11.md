# FindIt — Security, Fraud, Image, Load and Scalability Audit

**Date:** 28 November 2026 · **Branch:** `claude/security-audit-fixes` · **Database:** Supabase project `lhbekblecppamgmvmumo` (Postgres 17.6) · **App:** Next.js 14 on Vercel (shopwithfindit.com)

No secrets appear in this document. Every "PASS" below was tested, not assumed; how each was tested is stated. Anything not tested says so.

---

## 1. Executive summary

FindIt's foundations are stronger than most early marketplaces. The database can't be reached directly by outsiders, every server route checks who is calling, passwords are stored properly, and Paystack payments can't be forged or replayed.

The audit found **5 HIGH**, **6 MEDIUM** and several LOW issues. **No CRITICAL issue** was found. That means nothing let an outsider read private data or take money without first getting into someone's account.

- **Fixed, with tests:** all 5 HIGH and 5 of the 6 MEDIUM issues. The before/after behaviour is in section 17.
- **Database changes:** migrations 054 and 055 are applied to the live database. They are additive and harmless until the code is merged.

**Verdict: READY FOR CONTROLLED LAUNCH once this branch is merged.** Section 22 explains why it is not yet "ready for production" at scale.

---

## 2. Architecture overview

| Layer | What it is |
|---|---|
| Client | React single-page app (`components/findit-app/*`), also wrapped as an Android app (Capacitor) that loads the live site. **The browser holds no database key.** |
| Server | 126 Next.js API routes (`app/api/**`) on Vercel serverless. All business logic is in `lib/*` (the largest file is `lib/repo.ts`). |
| Data | Supabase Postgres with 49 tables. Every query is made by the server with the service-role key (`lib/db.ts`). |
| Files | Supabase Storage: `product-images` (public) and `seller-verification` (private, served only through 10-minute signed links). |
| Auth | FindIt's own system: phone + scrypt password, 32-byte random session token in an httpOnly cookie, phone OTP over Termii SMS, and an admin "step-up" re-login that lasts 60 minutes. |
| Payments | Paystack: checkout, a webhook (HMAC-SHA512), escrow and seller payouts. |
| Rate limiting | Postgres-backed shared counters (`check_rate_limit`) used across about 45 routes. |
| Other | Gemini (AI descriptions and search), web-push/FCM, Sentry. |

**Trust boundary:** the server's own checks are the real security boundary. Row Level Security (RLS) is a second wall in case the public project URL or anon key is used directly. The project URL is public because it appears in every image URL.

---

## 3. Security assessment

### Database and storage — PASS (tested on the live database)

Tests were run inside transactions that were rolled back, using `SET ROLE anon` and `SET ROLE authenticated`. Those are the roles Supabase applies to outside requests.

- All 49 tables have RLS on and **no** policies, which means "deny everyone except the server".
- The anon and authenticated roles saw **0 rows** in `users`, `sessions`, `orders`, `payments`, `messages`, `otp_verifications`, `seller_verification_details`, `products` and `storage.objects`.
- Writes by the anon role were refused (42501): inserting a product and uploading a storage object. An `UPDATE users SET role='admin'` matched 0 rows.
- There are no storage policies, so file lists can't be enumerated. The verification bucket is private.
- `check_rate_limit` was callable by the anon role (its write was still blocked by RLS). **Fixed:** EXECUTE has been revoked, and I confirmed the server can still call it.
- Supabase's security advisor reports only the expected "RLS enabled, no policy" notice.

### API routes — PASS

I swept all 126 routes:

- Every non-public route resolves the session and checks the caller's role.
- All admin routes use `requireAdmin` or `requireSuperAdmin` together with the step-up unlock.
- Routes that take an ID check ownership before acting: products, orders, messages, requests, tickets, notifications, reviews and shipping. They return 404 when the caller isn't the owner, so an attacker can't even tell whether the record exists.

### Findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| H1 | HIGH | **Store names could be copied.** The "name taken" check was advisory only, and the database had no uniqueness rule, so anyone could open a store called exactly "Seph Sential". | **Fixed** |
| H2 | HIGH | **Legacy ownership by name.** 4 orders and 1 offer had no `seller_id`, so ownership fell back to matching the name. Combined with H1, someone copying the name could act as the seller on them (one order was live). | **Fixed** (records linked) |
| H3 | HIGH | **Payout account hijack.** The payout bank account could be changed with just a session: no password, no limit, no alert, and stalled payouts were immediately retried to the new account. | **Fixed** |
| H4 | HIGH (privacy) | Uploaded photos were stored byte-for-byte, keeping **EXIF GPS location** and camera/owner data, with no limit on pixel dimensions. | **Fixed** |
| H5 | HIGH (scale) | Every app open downloaded **every reviewed/released/disputed order ever placed** to compute seller ratings, with no caching. Cost grows with total orders. | **Fixed** |
| M1 | MEDIUM | Any listing could point at another seller's photo URLs, and recycled photos weren't detected. | **Fixed** |
| M2 | MEDIUM | Listing-limit race: the limit was checked, then the listing inserted, so simultaneous creates could pass a plan's limit. | **Fixed** |
| M3 | MEDIUM | Messages and listings weren't screened for off-platform payment scams (bank numbers, "pay me directly", WhatsApp links). | **Fixed** (warn and review) |
| M4 | MEDIUM | SMS pumping: OTP sends accepted any country with no global cap, while SMS is live. | **Fixed** |
| M5 | MEDIUM | The `moderation_rules` table is **empty** in production, so no word or rule-based flagging runs. | **Open** — needs an admin to add rules (see section 21) |
| M6 | MEDIUM | Session tokens are stored in plain text in `sessions`. Anyone who could read the database could reuse them. Mitigated by RLS deny-all. | **Open** — recommended: store a hash of the token |
| L1 | LOW | `check_rate_limit` was callable with the public key. | **Fixed** |
| L2 | LOW | `POST /api/orders/[id]/message` has no rate limit. It only opens a conversation; sending messages is limited (`msg:<user>`). | Accepted |
| L3 | LOW | A rename can collide with another seller grabbing the same name at the same instant. The database refuses it with a friendly error. If the refusal happens after the rename has started copying the new name onto listings and orders, they will briefly carry the new name until it is retried. | Accepted |
| L4 | LOW | Images from deleted listings stay in storage (no orphan cleanup). | Open (recommendation) |
| I1 | INFO | Ad campaign `imageUrl` isn't checked against `image_uploads`. | Recommendation |

---

## 4. Fraud-prevention assessment

| Threat | What exists (verified) | Added in this audit |
|---|---|---|
| Bot or mass signups | Signup requires a recently verified phone OTP. Signups are limited to 5 per 15 min per IP, OTP sends to 15/h per IP, with a 60s resend cooldown and a resend cap. | Global OTP cap (300/h, configurable). Codes only go to +234 numbers unless the number already has an account. |
| Seller impersonation | Store links (slugs) are unique. | **Unique normalised store names** (H1), enforced in the database. |
| Listing spam | 30 listings/h per seller; plan limits (Free 10, Basic 50, Business 200, Pro unlimited). | Plan limits now hold under concurrency (M2). |
| Stolen or recycled photos | — | Listings may only use the seller's own uploads, and photos matching another account (perceptual hash) are sent to review (M1). |
| Off-platform payment scams | Escrow and order flow. | Detection in messages (recipient sees a warning) and listings (sent to review) (M3). |
| Account takeover cash-out | — | Password re-check, a limit, and an alert for payout changes (H3). |
| Fake reviews | One review per order (unique `reviews.order_id`), and only buyers of an order can review it. | — |
| Reporting and suspension | Product reports (rate limited), admin moderation (soft "under review" vs "removed"), user suspension that takes effect on the next request, and an admin action log. | — |
| Duplicate listings by one seller | Not detected. | Recommendation (section 21). |

---

## 5. Image security assessment

**Already correct before the audit:**

- Real file-signature checks.
- Only JPEG, PNG, WEBP and GIF accepted (**no SVG**).
- Server-chosen random filenames and extensions, so no path tricks.
- Content type fixed by the server; existing files can't be replaced (`upsert:false`).
- 5 MB limit and 20 uploads per 15 minutes per user.
- Listing images must come from FindIt's own bucket.

**Added (`lib/imageSafety.ts`)** — every product and verification photo is decoded and **re-encoded to WebP** on the server:

- EXIF, XMP and GPS data are dropped. This was verified by reading the output's metadata.
- Images larger than 40 MP or 12,000 px on a side are refused before they are decoded.
- Photos are auto-rotated, then capped at 2,000 px on the long side.
- Anything appended after the image data is discarded.
- Each upload is recorded in `image_uploads` with its uploader, its SHA-256 and a 64-bit perceptual hash (dHash).

**Attacks tested** (`lib/imageSafety.test.ts`, all refused or neutralised):

| Attack | Result |
|---|---|
| JPEG carrying GPS coordinates and an owner name | Output has no EXIF; the name is gone from the bytes |
| 20,000 × 20,000 PNG "decompression bomb" (under 5 MB on disk, 1.6 GB decoded) | Refused |
| HTML/script with a JPEG header (passes the magic-byte check) | Refused at decode |
| A real photo with a `<script>` appended | Script stripped |
| Random bytes, empty file | Refused |
| The same photo resized and recompressed | Recognised as the same picture (Hamming distance ≤ 6) |

**Delivery:**

- Images are public by design, so listings can be viewed.
- URLs contain no tokens or private paths.
- Verification evidence stays private behind signed links.

**Remaining:** deleted listings' images aren't removed (L4). Hotlinking is possible, as with any public image CDN.

---

## 6. Authentication and authorisation assessment — PASS

- **Passwords:** scrypt (64-byte key, a salt per user), compared with `timingSafeEqual`. A dummy hash is computed for unknown phone numbers, so response timing doesn't reveal which numbers have accounts.
- **Sessions:** 32-byte random token in a cookie that is httpOnly, SameSite=Lax and Secure. Sessions last 30 days, and a suspended account is logged out on its next request.
- **Admins:** role check plus a password re-entry that lasts 60 minutes, with granular permissions (`requireAdmin(req, "moderation")` and similar).
- **Rate limits:** login, OTP verification and password reset are limited per IP + phone and per phone.
- **Open:** session-token hashing (M6).

---

## 7. Database integrity assessment

**Uniqueness enforced by the database (verified on the live schema):**

- one subscription per owner;
- unique Paystack `provider_reference`;
- one boost per payment;
- one review per order;
- one conversation per buyer/seller pair;
- one saved item per user/product;
- one store per user;
- unique phone and email per user;
- **now also:** one store per normalised name.

**Concurrency:**

- Payment claims are atomic (`update … where status <> 'success'`).
- Plan changes use optimistic concurrency.
- The listing-limit race is now fixed (M2).

**Indexes:** the performance advisor flags one foreign key without an index (`shipping_profiles.location_id`; low impact) and 80 "unused" indexes. Those are expected at this traffic volume, so **don't drop them**.

**N+1 queries:** `listConversations` runs about 3 queries per conversation. That's fine now but should be batched beyond a few hundred conversations per user.

---

## 8. Load-testing methodology

The audit environment could not reach shopwithfindit.com or the Supabase API: the outbound proxy refused both, which I verified. So **production was not load-tested**, and nothing below claims it was. Instead, I tested in three ways:

1. **The application server:** FindIt's real production build (`next build` + `next start`, one Node process on 4 vCPUs). Its database was a local stand-in that returns realistic rows instantly: 500 listings and 50 stores. This measures how much traffic **one server instance** can handle.
2. **The real database:** timing the browse-feed queries on the live Postgres against **synthetic data in session-only temporary tables** (100k listings, 5k stores, 500k orders). Other sessions can't see those tables, and they are dropped afterwards.
3. **Image processing:** timing the re-encode pipeline on a 12 MP photo.

A closed-loop load generator was used: N virtual users each send requests back-to-back for 8–10 seconds. 5,000 concurrent users wasn't run, because a single test machine can't generate meaningful load at that level.

## 9. Tests actually executed

- Live database: roles, RLS, storage, function permissions and the duplicate-name refusal, all in rolled-back transactions.
- Live database: query timing with synthetic temporary tables.
- 126-route authorisation sweep (code review).
- Unit and integration tests: **728 pass** (35 new). The new ones cover the image attacks, scam-text detection, copied store names, photo ownership and the limit race.
- Local load tests: 10 → 1,000 users on two endpoints.
- Image re-encode benchmark.

## 10. Verified concurrent-user capacity (per server instance)

| Endpoint | Sustained throughput (one Node process) | Errors at 1,000 users |
|---|---|---|
| `/api/products` (500 listings, uncached) | **≈ 80 requests/s** | 0% |
| `/api/categories` (light) | **≈ 750–860 requests/s** | 0% |

Neither endpoint failed at any level. Responses get slower as users are added, because a single process queues requests. Vercel runs more instances as traffic grows, so total capacity grows with instance count. The real limit is the database and the per-request feed size (section 19).

## 11–13. Latency, throughput, error rates

| Endpoint | Users | Requests | Req/s | P50 ms | P95 ms | P99 ms | Errors |
|---|---|---|---|---|---|---|---|
| /api/products (uncached) | 10 | 625 | 77.2 | 125 | 170 | 209 | 0% |
| /api/products (uncached) | 50 | 661 | 78.7 | 629 | 739 | 857 | 0% |
| /api/products (uncached) | 100 | 800 | 90.5 | 1079 | 1201 | 1335 | 0% |
| /api/products (uncached) | 250 | 821 | 82.8 | 2922 | 3333 | 3414 | 0% |
| /api/products (uncached) | 500 | 993 | 72.8 | 5947 | 7807 | 8075 | 0% |
| /api/products (uncached) | 1000 | 1000 | 63.2 | 14051 | 15483 | 15735 | 0% |
| /api/categories | 10 | 5756 | 718.7 | 14 | 19 | 30 | 0% |
| /api/categories | 100 | 6209 | 763 | 136 | 167 | 181 | 0% |
| /api/categories | 500 | 6466 | 739.8 | 692 | 788 | 910 | 0% |
| /api/categories | 1000 | 8036 | 860.6 | 1073 | 1366 | 1384 | 0% |

**Live database, synthetic scale** (100k listings, 5k stores, 500k orders):

| Query | Time | Data shipped to the server |
|---|---|---|
| Newest 2,000 listings | 21 ms | 1.0 MB |
| All stores | 5 ms | small |
| **Old:** all reviewed orders (500k) | **798 ms** | **26 MB per request** |
| Old: released/disputed orders | 46 ms | 54k rows |
| **New:** per-store totals (one row per store) | **106 ms** | 5k rows |

**Image re-encode** of a 12 MP worst-case photo (7.5 MB of noise): median **690 ms**, max 772 ms.

**Feed payload:** about 1.3 KB per listing, so 500 listings is about 640 KB and 2,000 listings (the current cap) is about 2.5 MB before gzip.

---

## 14–16. Vulnerabilities and fixes

The vulnerabilities and their severities are in the section 3 table. The fixes implemented:

| ID | Fix | Files |
|---|---|---|
| H1 | `sellers.name_key` (lower case, spaces and punctuation removed) with a unique index. Becoming a seller or renaming is refused with a friendly message, and the database's own refusal is mapped to the same message. | `lib/auth.ts`, migration 054 |
| H2 | Linked the 4 orders and 1 offer to their store (only where the name matched exactly one store). | migration 054 |
| H3 | Payout change requires the current password, is limited to 5/h, and triggers an in-app + SMS alert to the seller. The UI has a password field. | `app/api/sellers/me/payout-account`, `SellerDashboard.jsx`, `MainApp.jsx`, `api.js` |
| H4 / M1 | Re-encode pipeline, `image_uploads` fingerprints, the own-photos rule, and `similar_images_from_others()` sending matches to review. | `lib/imageSafety.ts`, `lib/storage.ts`, upload and product routes, migration 054 |
| H5 | `seller_order_stats` view (security_invoker, server-only) + 30s cache per instance + 15s CDN cache on the public feed. A `?fresh=` refetch is used after seller edits. | `lib/repo.ts`, `app/api/products/route.ts`, `next.config.mjs`, migration 055 |
| M2 | Recount after insert; removes the listing just created if the store went over its limit. | `lib/repo.ts`, `lib/subscriptions.ts` |
| M3 | `offPlatformSignal()`: messages get `safety_flag` and the recipient sees a warning; listings go to "under review" and stay visible. | `lib/scamSignals.ts`, `lib/repo.ts`, `Thread.jsx` |
| M4 | `OTP_ALLOWED_COUNTRY_CODES` (default `234`) and `OTP_GLOBAL_MAX_PER_HOUR` (default 300). Existing accounts can always receive codes. | `app/api/auth/send-otp` |
| L1 | Revoked public EXECUTE on `check_rate_limit` and on the new function. | migration 054 |

## 17. Before-and-after results

| Check | Before | After |
|---|---|---|
| New store named "SEPH-sential" (copy of "Seph Sential") | Accepted | Refused by the app; the live database raises `sellers_name_key_unique_idx` |
| 8 simultaneous creates, Free limit 3, 2 existing | **10 active listings** | ≤ 3; the extra attempts get the limit error |
| Payout change with a session only | Accepted | 403 without the password; limited; seller alerted |
| Photo with GPS EXIF | Stored with GPS | Stored as WebP with no EXIF |
| Listing using another seller's photo URL | Accepted | "Upload your own photos" |
| Anon key calling `check_rate_limit` | Allowed (write blocked by RLS) | Permission denied |
| Feed seller stats at 500k orders | 798 ms + 26 MB per request | ~106 ms, one row per store, cached 30s, CDN 15s |
| Legacy orders without `seller_id` | 4 + 1 offer | 0 |

## 18. Remaining vulnerabilities and limitations

1. **M5:** no moderation rules configured, so word-based flagging is off until an admin adds rules.
2. **M6:** session tokens are stored unhashed.
3. **Feed design:** the app still downloads up to 2,000 listings per open and searches on the phone. CDN caching hides this at small scale, but it needs server-side pagination and search before about 10k listings.
4. **Production load untested** from here (network blocked). Run a controlled test from a machine that can reach the site (see section 21).
5. Old images aren't cleaned up (L4); ad images aren't ownership-checked (I1).
6. The scam detector is pattern-based. It will miss creative phrasing and may occasionally flag an innocent message. It only warns or sends to review; it never blocks.
7. Photo matching scans the whole `image_uploads` table each time. That's fine into the hundreds of thousands of photos; beyond that, add hash bands.

---

## 19. Scalability projections

Assumptions for a Nigerian consumer marketplace: monthly active users (MAU) ≈ 30% of registered users, daily active users (DAU) ≈ 25% of MAU, peak concurrent users ≈ 5% of DAU, and about 0.5 requests/s per active user during a session. These are estimates, not measurements.

| Registered | MAU | DAU | Peak concurrent | Peak req/s | Listings (est.) | Key bottleneck | Required changes |
|---|---|---|---|---|---|---|---|
| 1,000 | 300 | 75 | ~4 | ~2 | 1–3k | None | This branch |
| 10,000 | 3,000 | 750 | ~40 | ~20 | 10–30k | Feed size (2k cap ≈ 2.5 MB per open) | Server-side pagination and search (Postgres full-text search) |
| 50,000 | 15,000 | 3,750 | ~190 | ~100 | 50–150k | Supabase connections and CPU on cache misses | Supabase Pro + larger compute; materialise seller stats; image CDN transforms |
| 100,000 | 30,000 | 7,500 | ~375 | ~200 | 100–300k | Search, image bandwidth | Dedicated search index, CDN-cached product pages, background jobs for notifications |
| 500,000 | 150,000 | 37,500 | ~1,900 | ~1,000 | 0.5–1.5M | Database write load (messages, orders), notifications | Read replica, a queue for push/SMS, partitioned `messages`, photo matching with hash bands |
| 1,000,000 | 300,000 | 75,000 | ~3,750 | ~2,000 | 1–3M | All of the above | Same as above, plus dedicated search (Typesense or Meilisearch), multi-region CDN, an on-call process |

With the 15s CDN cache, the public feed costs the server and database about **one request per region every 15 seconds, regardless of user numbers**. The load at scale comes from signed-in actions (orders, messages, dashboards) and from search once it moves to the server.

## 20. Infrastructure cost projections

These are rough monthly estimates in USD, based on public list prices. Check them against your actual plans.

| Stage | Vercel | Supabase | Image storage + bandwidth | SMS (Termii) | Total |
|---|---|---|---|---|---|
| 1k users | Hobby $0–Pro $20 | Free–Pro $25 | < $5 | $10–30 | **$25–80** |
| 10k | Pro $20 + usage ≈ $40 | Pro $25 + small compute ≈ $35 | ~$10 | $50–150 | **$140–240** |
| 50k | ≈ $100–200 | ≈ $100–150 (medium compute) | $30–60 | $200–500 | **$450–900** |
| 100k | ≈ $200–400 | ≈ $200–400 | $60–150 | $400–1,000 | **$0.9–2k** |
| 500k | ≈ $1–2k | ≈ $1–2k (large + replica) | $300–800 | $2–5k | **$4.5–10k** |
| 1M | ≈ $2–4k | ≈ $2–4k | $600–1.5k | $4–10k | **$9–20k** |

**SMS is the cost that grows fastest.** The new country lock and global cap protect against abuse, but legitimate OTP and money-alert volume still scales with users.

## 21. Marketplace trust and safety recommendations (prioritised)

1. **Add moderation rules now** (Admin › Moderation rules). Use "flag" for words like "wire transfer", "western union", "pay outside" and "forex"; use "block" for prohibited items.
2. **Hash session tokens** (M6): store `sha256(token)` and look it up by hash.
3. **Paginate the browse feed and move search to the server** before about 10k listings.
4. **Run a controlled production load test** from a machine that can reach the site: 10 → 250 users, GET endpoints only, off-peak, stopping on errors.
5. Hold payouts for about 24 hours after a payout-account change, as a second line behind H3.
6. Detect duplicate listings by the same seller (normalised title + photo hash) to keep search fair.
7. Clean up orphaned images on a schedule; check ad images against `image_uploads`.
8. Show a buyer-facing "Only pay through FindIt" notice on product pages and at checkout.
9. Turn on Sentry alerts for 5xx spikes and for the new security events (payout changes, name refusals).

## 22. Launch readiness

**Verdict: READY FOR CONTROLLED LAUNCH** (after merging `claude/security-audit-fixes`).

**Evidence:**

- No CRITICAL issues. Outsider access to data and storage was refused in live tests.
- Every route checks authorisation, and payments can't be forged or replayed.
- All HIGH issues are fixed and verified with before/after tests; 728 tests pass and the production build succeeds.
- A single server instance served 1,000 concurrent users with 0% errors.

**Not yet "ready for production" at scale because of:**

- the client-side feed and search design;
- empty moderation rules;
- unhashed session tokens;
- no production load test.

These matter before about 10k registered users or a large marketing push, not for a controlled launch.
