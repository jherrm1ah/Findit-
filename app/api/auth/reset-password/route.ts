import { NextRequest, NextResponse } from "next/server";
import { normalizePhone, resetPasswordForPhone, findPhoneByEmail } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { errorResponse } from "@/lib/errors";
import { isSmsConfigured } from "@/lib/sms";
import { isEmailConfigured } from "@/lib/email";
import { isRecentlyVerified, clearOtp } from "@/lib/otp";

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;

// Unauthenticated by design — this IS the "I can't log in" recovery path.
// Safety instead comes from requiring a phone that was just OTP-verified
// (see lib/otp.ts#isRecentlyVerified), the same proof-of-phone-ownership
// gate signup uses. An email in the body is resolved to that same phone
// (see lib/auth.ts#findPhoneByEmail) — the actual reset is always phone-
// keyed, whichever identifier the person verified with.
export async function POST(req: NextRequest) {
  let body: { phone?: string; email?: string; newPassword?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const viaEmail = Boolean(body.email) && !body.phone;

  if (viaEmail ? !isEmailConfigured() : !isSmsConfigured()) {
    return NextResponse.json(
      { error: "Password reset isn't available yet — contact support." },
      { status: 400 }
    );
  }

  const rateKey = `reset-password:${getClientIp(req)}`;
  const { allowed, retryAfterSeconds } = await checkRateLimit(rateKey, MAX_ATTEMPTS, WINDOW_MS);
  if (!allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } }
    );
  }

  if ((!viaEmail && !body.phone) || (viaEmail && !body.email) || !body.newPassword) {
    return NextResponse.json({ error: "Enter your phone number and new password." }, { status: 400 });
  }

  const phone = viaEmail ? await findPhoneByEmail(body.email!.trim()) : normalizePhone(body.phone!);
  if (!phone || !(await isRecentlyVerified(phone, "reset"))) {
    return NextResponse.json({ error: "Verify your phone number first." }, { status: 400 });
  }

  try {
    await resetPasswordForPhone(phone, body.newPassword);
    await clearOtp(phone, "reset");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err, "Couldn't reset your password.");
  }
}
