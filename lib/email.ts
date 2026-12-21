// Resend email client — a backup verification channel only. Phone stays
// the single login credential everywhere in the app (lib/sms.ts, lib/otp.ts);
// this exists purely so "Forgot password?" still works for someone whose SMS
// doesn't arrive, by sending the exact same OTP to an email address they
// already confirmed owning (see lib/auth.ts#findPhoneByEmail).
//
// RESEND_API_KEY is read from process.env and never sent to, or readable
// by, the client — this file is only ever imported from server-side code
// (API routes). Never import this file from a "use client" component.
//
// This feature is fully optional and off until RESEND_API_KEY is set — see
// isEmailConfigured(). Mirrors lib/sms.ts's own "fail open" philosophy: a
// missing/misconfigured key means the email channel is simply unavailable,
// never a crash — the caller falls back to phone-only.
const SEND_TIMEOUT_MS = 10_000;
// Resend's own shared sender — works immediately with just an API key, no
// DNS/domain verification required. Once shopwithfindit.com is verified on
// Resend, set RESEND_FROM_EMAIL to send from the real domain instead.
const DEFAULT_FROM = "FindIt <onboarding@resend.dev>";

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

function requireApiKey(): string {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY is not set");
  return key;
}

// Never crashes the auth server on a Resend outage or slow response — a
// network error, non-2xx response, or timeout all surface as a plain Error
// for the caller (the OTP send route) to turn into a safe, generic message.
export async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  const apiKey = requireApiKey();
  const from = process.env.RESEND_FROM_EMAIL || DEFAULT_FROM;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({ from, to, subject, text }),
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "AbortError";
    console.error("[email] Resend request failed", timedOut ? "timeout" : err);
    throw new Error(timedOut ? "Sending the code timed out" : "Couldn't reach the email provider");
  } finally {
    clearTimeout(timeout);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Log Resend's response for our own debugging, but never let it (or any
    // part of this request) leak toward the client — same discipline as
    // lib/sms.ts's own send failure.
    console.error("[email] Resend send failed", res.status, data);
    throw new Error("Resend declined the email send");
  }
}
