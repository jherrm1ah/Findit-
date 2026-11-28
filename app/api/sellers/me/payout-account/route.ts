import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, verifyLogin } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rateLimit";
import { createNotification } from "@/lib/repo";
import { sendTextAlert } from "@/lib/outsideAlerts";
import { getSellerIdForUser } from "@/lib/repo";
import { updateSellerPayoutAccount, getSellerPayoutAccount } from "@/lib/payments";
import { errorResponse } from "@/lib/errors";

// Real backing for seller payouts — see lib/payments.ts#initiateSellerPayout,
// which can only ever pay a seller who has gone through this. Resolves the
// account name via Paystack before saving, so a payout can never silently
// go to a mistyped account number.
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user || user.role !== "seller") {
    return NextResponse.json({ error: "Seller access required." }, { status: 403 });
  }
  const sellerId = await getSellerIdForUser(user.id);
  if (!sellerId) {
    return NextResponse.json({ error: "No store found for this account yet." }, { status: 404 });
  }
  try {
    return NextResponse.json(await getSellerPayoutAccount(sellerId));
  } catch (err) {
    return errorResponse(err, "Couldn't load your payout account.");
  }
}

export async function PATCH(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user || user.role !== "seller") {
    return NextResponse.json({ error: "Seller access required." }, { status: 403 });
  }
  const sellerId = await getSellerIdForUser(user.id);
  if (!sellerId) {
    return NextResponse.json({ error: "No store found for this account yet." }, { status: 404 });
  }

  // Where a seller's money goes is the first thing anyone who gets into their account would
  // change, so: a handful of tries an hour, their password again, and an alert to them after.
  const { allowed, retryAfterSeconds } = await checkRateLimit(`payout-account:${user.id}`, 5, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json(
      { error: "Too many payout account changes. Try again later." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } }
    );
  }

  let body: { accountNumber?: string; bankCode?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!body.accountNumber || !body.bankCode) {
    return NextResponse.json({ error: "accountNumber and bankCode are required." }, { status: 400 });
  }
  if (!body.password || !(await verifyLogin(user.phone, body.password))) {
    return NextResponse.json({ error: "Enter your FindIt password to change where you get paid." }, { status: 403 });
  }

  try {
    const result = await updateSellerPayoutAccount(sellerId, {
      accountNumber: body.accountNumber,
      bankCode: body.bankCode,
    });
    const last4 = body.accountNumber.slice(-4);
    const alert = `Your FindIt payout account was changed to ${result.accountName} (••••${last4}). If this wasn't you, change your password and contact FindIt support now.`;
    await createNotification({ userId: user.id, type: "security", title: "Payout account changed", body: alert }).catch((err) =>
      console.error("[payout-account] change alert failed", err)
    );
    await sendTextAlert(user.id, alert).catch(() => {});
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err, "Couldn't save your payout account.");
  }
}
