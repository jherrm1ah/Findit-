-- ---------------------------------------------------------------------------
-- 053 — Categories that need a size
--
-- requires_size: a listing in this category can't be saved without its size
-- (clothes, shoes, kids' and sports wear). Checked by the server on every
-- create and on any edit that touches the category or the size
-- (lib/repo.ts), and shown as a required field in the listing form. An admin
-- can switch it per category (Admin › Categories › "Needs size").
-- ---------------------------------------------------------------------------

alter table categories add column if not exists requires_size boolean not null default false;

update categories set requires_size = true, updated_at = now()
where id in ('fashion', 'shoesbags', 'kids', 'sports');
