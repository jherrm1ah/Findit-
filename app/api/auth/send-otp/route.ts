import { NextRequest, NextResponse } from "next/server";
import { normalizePhone, findPhoneByEmail } from "@/lib/auth";
import { getDb, assertNoError } from "@/lib/db";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { errorResponse } from "@/lib/errors";
import { isSmsConfigured, sendSms } from "@/lib/sms";
import { isEmailConfigured, sendEmail } from "@/lib/email";
import { createOtp, getOtpConfig, OtpResendCooldownError, OtpPurpose } from "@/lib/otp";

// This one IP-level check is a coarse backstop against a single client
// hammering the endpoint outright; the real anti-abuse limits (hourly cap,
// resend cooldown, max resends per code — all per phone number, and cost-
// relevant since each one can spend a real SMS) live in lib/otp.ts and are
// enforced against the database, not this in-memory bucket.
const MAX_ATTEMPTS_PER_IP = 15;
const WINDOW_MS = 60 * 60 * 1000;

export async function POST(req: NextRequest) {
  let body: { phone?: string; email?: string; purpose?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const purpose: OtpPurpose = body.purpose === "reset" ? "reset" : "signup";

  // Email is only ever a backup identifier for "I'm locked out" — there is
  // no account yet to look an email up against during signup, so that case
  // falls straight through to requiring a phone like before.
  const viaEmail = purpose === "reset" && Boolean(body.email) && !body.phone;

  if (viaEmail) {
    if (!body.email || !body.email.trim().includes("@")) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }
  } else if (!body.phone || body.phone.trim().length < 10) {
    // Matches signup's own minimum (app/api/auth/signup/route.ts) — these two
    // previously disagreed (8 here, 10 there), so a phone too short to ever
    // sign up with could still pass this check and spend a real SMS.
    return NextResponse.json({ error: "Enter a valid phone number." }, { status: 400 });
  }

  // Not configured yet for the channel this request wants — tell the client
  // to skip straight past the OTP step instead of erroring, so this feature
  // can ship disabled and turn on later without breaking anyone.
  if (viaEmail ? !isEmailConfigured() : !isSmsConfigured()) {
    return NextResponse.json({ enabled: false });
  }

  const ip = getClientIp(req);
  const perIp = await checkRateLimit(`send-otp:${ip}`, MAX_ATTEMPTS_PER_IP, WINDOW_MS);
  if (!perIp.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Try again later.", success: false, retryAfter: perIp.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(perIp.retryAfterSeconds) } }
    );
  }

  const config = getOtpConfig();
  const email = viaEmail ? body.email!.trim() : null;

  // Resolve to the account's real phone either way — every OTP record, rate
  // limit, and the reset itself all key on phone regardless of which
  // identifier the person typed (see lib/auth.ts#findPhoneByEmail). An
  // unknown email gets exactly the same non-committal, time-padded response
  // as an unknown phone below — never a distinguishable "no such email".
  const resolvedPhone = viaEmail ? await findPhoneByEmail(email!) : normalizePhone(body.phone!);
  if (viaEmail && !resolvedPhone) {
    await new Promise((resolve) => setTimeout(resolve, 150 + Math.random() * 200));
    return NextResponse.json({
      enabled: true,
      sent: true,
      success: true,
      message: "If that account exists, a code was sent.",
      expiresIn: config.expiryMinutes * 60,
      resendAvailableIn: config.resendCooldownSeconds,
    });
  }
  const phone = resolvedPhone!;

  const existing = assertNoError(
    await getDb().from("users").select("id").eq("phone", phone).maybeSingle(),
    "checking for an existing account"
  );

  // SMS pumping: bots requesting codes to expensive foreign numbers to run up the SMS bill.
  // Codes go only to the countries FindIt serves (OTP_ALLOWED_COUNTRY_CODES, default Nigeria),
  // or to a number that already has an account; and there's a ceiling on codes per hour overall.
  // Not a concern for the email channel — there's no foreign-number cost to pump.
  if (!viaEmail) {
    const allowedCodes = (process.env.OTP_ALLOWED_COUNTRY_CODES || "234").split(",").map((c) => c.trim()).filter(Boolean);
    if (!existing && !allowedCodes.some((code) => phone.startsWith(`+${code}`))) {
      return NextResponse.json(
        { error: "FindIt only sends codes to Nigerian phone numbers for now.", success: false },
        { status: 400 }
      );
    }
  }
  const globalCap = Number(process.env.OTP_GLOBAL_MAX_PER_HOUR) || 300;
  const overall = await checkRateLimit("send-otp:all", globalCap, WINDOW_MS);
  if (!overall.allowed) {
    return NextResponse.json(
      { error: "We're getting a lot of requests right now. Try again in a few minutes.", success: false, retryAfter: overall.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(overall.retryAfterSeconds) } }
    );
  }

  if (purpose === "signup") {
    if (existing) {
      return NextResponse.json(
        { error: "An account with this phone number already exists.", success: false },
        { status: 400 }
      );
    }
  } else if (!viaEmail) {
    // purpose === "reset", by phone: never reveal whether an account exists
    // for this phone — respond identically either way, and only actually
    // spend an SMS (and create a verification record) when there's a real
    // account behind it. The response body alone isn't enough: the real path
    // below also does a DB write and a network call to Termii, which takes
    // noticeably longer than this early return — timing alone could still
    // leak which case happened, so this waits roughly as long as that path
    // typically takes before answering.
    if (!existing) {
      await new Promise((resolve) => setTimeout(resolve, 150 + Math.random() * 200));
      return NextResponse.json({
        enabled: true,
        sent: true,
        success: true,
        message: "If that phone number has an account, a code was sent.",
        expiresIn: config.expiryMinutes * 60,
        resendAvailableIn: config.resendCooldownSeconds,
      });
    }
  }
  // purpose === "reset", by email: the unknown-email case already returned
  // above, so reaching here always means a real account.

  try {
    const { code, expiresInSeconds, resendAvailableInSeconds } = await createOtp({
      phone,
      purpose,
      requestIp: ip,
    });
    const message = `Your FindIt verification code is ${code}. It expires in ${Math.round(
      expiresInSeconds / 60
    )} minutes. Do not share this code with anyone.`;
    if (viaEmail) {
      await sendEmail(email!, "Your FindIt verification code", message);
    } else {
      await sendSms(phone, message);
    }
    return NextResponse.json({
      enabled: true,
      sent: true,
      success: true,
      message: "OTP sent successfully.",
      expiresIn: expiresInSeconds,
      resendAvailableIn: resendAvailableInSeconds,
    });
  } catch (err) {
    if (err instanceof OtpResendCooldownError) {
      return NextResponse.json(
        {
          success: false,
          error: "Please wait before requesting another code.",
          message: "Please wait before requesting another code.",
          retryAfter: err.retryAfterSeconds,
        },
        { status: 429, headers: { "Retry-After": String(err.retryAfterSeconds) } }
      );
    }
    return errorResponse(err, "Couldn't send a verification code — try again.");
  }
}
