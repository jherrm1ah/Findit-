-- ---------------------------------------------------------------------------
-- 055 — Seller order stats, counted in the database
--
-- The browse feed (lib/repo.ts#getSellerStatsMap) used to download every reviewed order and
-- every released/disputed order on every request to work out each store's rating, completed
-- orders and disputes. That grows with all orders ever placed (500k orders ≈ 26 MB and ~0.8 s
-- per request in the audit's test). This view returns one row per store name instead.
-- security_invoker: it reads orders with the caller's rights, so the public key still sees
-- nothing (orders has row security with no policies); only the server reads it.
-- ---------------------------------------------------------------------------

create or replace view seller_order_stats with (security_invoker = true) as
select
  seller,
  coalesce(sum(my_rating) filter (where reviewed and my_rating is not null), 0)::bigint as rating_sum,
  count(*) filter (where reviewed and my_rating is not null)::bigint as rating_count,
  count(*) filter (where escrow_status = 'released')::bigint as completed_count,
  count(*) filter (where escrow_status = 'disputed')::bigint as disputed_count
from orders
group by seller;

revoke all on seller_order_stats from anon, authenticated, public;
grant select on seller_order_stats to service_role;
