// Brevo (formerly Sendinblue) email client — a backup verification channel
// only. Phone stays the single login credential everywhere in the app
// (lib/sms.ts, lib/otp.ts); this exists purely so "Forgot password?" still
// works for someone whose SMS doesn't arrive, by sending the exact same OTP
// to an email address they already confirmed owning (see
// lib/auth.ts#findPhoneByEmail).
//
// BREVO_API_KEY is read from process.env and never sent to, or readable by,
// the client — this file is only ever imported from server-side code (API
// routes). Never import this file from a "use client" component.
//
// Unlike Termii/Resend, Brevo has no shared sandbox sender — every send
// needs a sender address/domain already verified in the Brevo dashboard
// (Settings -> Senders & IP), so BREVO_FROM_EMAIL must be set too, to
// whichever address was verified there. Both are checked by
// isEmailConfigured(): this feature is fully optional and off until both
// are set, same "fail open" philosophy as lib/sms.ts — a missing/
// misconfigured key means the email channel is simply unavailable, never a
// crash, and the caller falls back to phone-only.
const SEND_TIMEOUT_MS = 10_000;

export function isEmailConfigured(): boolean {
  return Boolean(process.env.BREVO_API_KEY && process.env.BREVO_FROM_EMAIL);
}

function requireApiKey(): string {
  const key = process.env.BREVO_API_KEY;
  if (!key) throw new Error("BREVO_API_KEY is not set");
  return key;
}

function requireFromEmail(): string {
  const from = process.env.BREVO_FROM_EMAIL;
  if (!from) throw new Error("BREVO_FROM_EMAIL is not set");
  return from;
}

// Never crashes the auth server on a Brevo outage or slow response — a
// network error, non-2xx response, or timeout all surface as a plain Error
// for the caller (the OTP send route) to turn into a safe, generic message.
export async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  const apiKey = requireApiKey();
  const fromEmail = requireFromEmail();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({
        sender: { name: "Orynthra labs", email: fromEmail },
        to: [{ email: to }],
        subject,
        textContent: text,
      }),
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "AbortError";
    console.error("[email] Brevo request failed", timedOut ? "timeout" : err);
    throw new Error(timedOut ? "Sending the code timed out" : "Couldn't reach the email provider");
  } finally {
    clearTimeout(timeout);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Log Brevo's response for our own debugging, but never let it (or any
    // part of this request) leak toward the client — same discipline as
    // lib/sms.ts's own send failure.
    console.error("[email] Brevo send failed", res.status, data);
    throw new Error("Brevo declined the email send");
  }
}
