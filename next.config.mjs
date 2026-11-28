import { withSentryConfig } from "@sentry/nextjs/config";

// Content-Security-Policy tuned to what this app actually loads:
// - Next.js App Router's own hydration payload is inlined as a <script>
//   tag with no nonce support wired up here, so script-src needs
//   'unsafe-inline'; it's still restricted to 'self' otherwise, which is
//   the part that actually matters — no attacker-controlled external
//   script host can be loaded even with an XSS injection point.
// - style-src needs 'unsafe-inline' because the UI uses React inline
//   `style={{...}}` throughout, plus Google Fonts' stylesheet.
// - connect-src is 'self' plus Sentry's ingest endpoint (error monitoring,
//   see instrumentation-client.ts) — the browser still never talks to
//   Supabase or Gemini directly, both are server-side only (see lib/db.ts,
//   lib/ai.ts).
// - img-src allows Supabase's own domain for product photos
//   (lib/storage.ts), plus data: for any inline/generated images.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: https://*.supabase.co",
  // 'self' plus Sentry's error-report ingest endpoint (see
  // instrumentation-client.ts) — everything else the browser talks to is
  // still this origin only. A no-op wildcard when NEXT_PUBLIC_SENTRY_DSN
  // isn't set, since instrumentation-client.ts never opens a connection.
  "connect-src 'self' https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Stop advertising the framework in responses — not a vulnerability on
  // its own, but free to remove and it's one less thing telling an
  // attacker what to target.
  poweredByHeader: false,

  // Next 14 doesn't run instrumentation.ts (Sentry's server/edge init,
  // see that file) without this — stable by default from Next 15 on, but
  // this app is still on 14.2.
  experimental: {
    instrumentationHook: true,
  },

  // Every product/seller photo this app serves is uploaded to Supabase
  // Storage (lib/storage.ts) as a public URL — this is what lets
  // next/image (see components/findit-app/shared.jsx#ArtBlock and every
  // other Image usage) fetch, resize and re-encode them at build/request
  // time instead of shipping the seller's original upload verbatim. Same
  // host pattern the CSP's img-src already trusts above.
  images: {
    remotePatterns: [{ protocol: "https", hostname: "*.supabase.co" }],
  },

  async headers() {
    return [
      {
        // Every /api/* response is either session-scoped (an authenticated
        // user's own orders/notifications/etc.) or cheap to recompute
        // (categories, products) — none of it should ever be served from a
        // browser's (or an intermediary's) HTTP cache. Route Handlers here
        // read the request directly (NextRequest, not next/headers'
        // cookies()), which keeps Next's own server-side Data/Route Cache
        // out of the picture, but that says nothing about the BROWSER's
        // cache: with no Cache-Control header at all, that's left to
        // implicit, unaudited per-browser defaults. On a device shared
        // between accounts — this app's now-confirmed real risk (see the
        // cart/location/mainDataRef fixes) — an HTTP-cache hit would be the
        // exact same class of leak at a layer the app-level fixes can't
        // reach. no-store is unconditional and explicit, so it doesn't
        // depend on getting a per-route allowlist right.
        // Except the public product feed (exactly /api/products), which is the same for every
        // visitor and sets its own short CDN cache (app/api/products/route.ts).
        source: "/api/:path((?!products$).*)",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: CSP },
          // Clickjacking protection — frame-ancestors above is the modern
          // version of this; kept together for browsers that only honor one.
          { key: "X-Frame-Options", value: "DENY" },
          // Stops a browser from guessing a response's content-type from
          // its bytes instead of the real Content-Type header (relevant to
          // anything user-uploaded that ends up served back).
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Don't leak the full referring URL (which can contain ids/paths)
          // to third-party sites a user navigates to from FindIt.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Locks down powerful browser APIs by default; geolocation stays
          // available to this origin since the app's location feature
          // depends on it (see components/findit-app/location.js).
          {
            key: "Permissions-Policy",
            value: "geolocation=(self), camera=(), microphone=(), payment=()",
          },
          // Vercel already sets HSTS on production deployments; this is
          // defense-in-depth for any other host this ever gets deployed to.
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains",
          },
        ],
      },
    ];
  },
};

// Wraps the build with Sentry's own webpack plugin (source maps, release
// tagging) — a no-op at request time when NEXT_PUBLIC_SENTRY_DSN isn't set,
// same as every Sentry.init call in this app. silent: true keeps a DSN-less
// build (e.g. this sandbox, or a fork without Sentry configured) quiet
// instead of logging upload-skipped noise on every build.
export default withSentryConfig(nextConfig, {
  silent: true,
  // Strips Sentry's own debug logging from the bundle (replaces the
  // deprecated disableLogger option).
  webpack: { treeshake: { removeDebugLogging: true } },
});
