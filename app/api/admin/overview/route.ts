import { NextRequest, NextResponse } from "next/server";
import { getUserCounts } from "@/lib/auth";
import { requireAnyAdmin } from "@/lib/adminRoles";
import { hasAdminPermission } from "@/lib/adminRolesLevels";
import { getSellerStatusCounts, countDisputedOrders } from "@/lib/repo";
import { getVerificationQueueCounts } from "@/lib/sellerVerification";
import { getSubscriptionOverviewCounts, getRevenueOverview } from "@/lib/subscriptions";
import { countFlaggedProducts, countOpenProductReports } from "@/lib/productReports";
import { errorResponse } from "@/lib/errors";

// Real, permission-scoped stats for the admin Overview tab — every number
// here is a live count against the actual tables, not a placeholder. Each
// section is only computed (and only returned) when the requesting admin's
// role actually grants that permission domain, so a scoped admin never sees
// data outside what they're allowed to act on.
export async function GET(req: NextRequest) {
  // See admin/alerts: every admin role may call this, but the response is
  // scoped per domain below. The shared guard still applies.
  const user = await requireAnyAdmin(req);
  if (user instanceof NextResponse) return user;
  const can = (permission: Parameters<typeof hasAdminPermission>[1]) => hasAdminPermission(user.adminRole, permission);

  try {
    const overview: Record<string, unknown> = {};
    // Every section below is an independent set of queries with nothing to
    // wait on from the others, so they're kicked off together instead of one
    // after another — a super_admin (who passes every `can()` check) used to
    // pay the full round-trip latency of all five in sequence.
    const tasks: Promise<void>[] = [];

    if (can("users") || can("support")) {
      tasks.push(getUserCounts().then((v) => void (overview.users = v)));
    }
    if (can("sellers") || can("moderation")) {
      tasks.push(getSellerStatusCounts().then((v) => void (overview.sellers = v)));
    }
    if (can("verification")) {
      tasks.push(getVerificationQueueCounts().then((v) => void (overview.verification = v)));
    }
    if (can("moderation")) {
      tasks.push(
        Promise.all([countDisputedOrders(), countFlaggedProducts(), countOpenProductReports()]).then(
          ([openDisputes, flaggedProducts, reportedProducts]) => {
            overview.moderation = { openDisputes, flaggedProducts, reportedProducts };
          }
        )
      );
    }
    if (can("finance")) {
      tasks.push(
        Promise.all([getSubscriptionOverviewCounts(), getRevenueOverview()]).then(([counts, revenue]) => {
          overview.finance = { ...counts, ...revenue };
        })
      );
    }

    await Promise.all(tasks);

    return NextResponse.json({ overview });
  } catch (err) {
    return errorResponse(err, "Couldn't load the admin overview.");
  }
}
