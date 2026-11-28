-- ---------------------------------------------------------------------------
-- 054 — Security hardening (audit 2026-11-28)
--
-- 1. One store per name. sellers.name_key is the name lower-cased with spaces and ASCII
--    punctuation removed ("Seph Sential" = "seph-sential" = "SephSential"); a unique index on
--    it stops a second store copying an existing store's name to pass itself off as that
--    seller. lib/auth.ts#businessNameKey mirrors it for the friendly error message.
-- 2. Orders/offers saved before seller_id existed are linked to their store, so ownership never
--    falls back to "has the same name" (lib/sellerIdentityMatch.ts#sellerOwnsItem). Only rows
--    whose name matches exactly one store are linked.
-- 3. image_uploads: who uploaded each product photo, its SHA-256 and a 64-bit perceptual hash
--    (lib/imageSafety.ts). Lets a listing use only its own seller's uploads and flags a photo
--    another account already uploaded.
-- 4. messages.safety_flag: why a message looks like an attempt to take payment off FindIt
--    (lib/scamSignals.ts); the recipient sees a warning under it.
-- 5. check_rate_limit is only for the server (service role), not callable with the public key.
-- ---------------------------------------------------------------------------

alter table sellers add column if not exists name_key text
  generated always as (regexp_replace(lower(name), '[[:space:][:punct:]]', '', 'g')) stored;
create unique index if not exists sellers_name_key_unique_idx on sellers (name_key) where name_key <> '';

update orders o set seller_id = s.id
from sellers s
where o.seller_id is null and s.name = o.seller
  and (select count(*) from sellers s2 where s2.name = o.seller) = 1;

update offers f set seller_id = s.id
from sellers s
where f.seller_id is null and s.name = f.seller
  and (select count(*) from sellers s2 where s2.name = f.seller) = 1;

create table if not exists image_uploads (
  url text primary key,
  user_id text not null references users(id) on delete cascade,
  sha256 text not null,
  phash bigint not null,
  width integer not null,
  height integer not null,
  created_at timestamptz not null default now()
);
create index if not exists image_uploads_user_idx on image_uploads (user_id);
create index if not exists image_uploads_sha_idx on image_uploads (sha256);
alter table image_uploads enable row level security;

alter table messages add column if not exists safety_flag text;

revoke execute on function public.check_rate_limit(text, integer, integer) from anon, authenticated, public;

-- Photos other accounts uploaded that look the same as this one: an identical file, or a
-- perceptual hash within p_max_distance bits (64-bit dHash; 0–6 is "the same picture", even
-- resized or recompressed). Used when a listing is saved (lib/imageSafety.ts). A scan of
-- image_uploads: fine into the hundreds of thousands of photos; past that, add hash bands.
create or replace function similar_images_from_others(p_sha256 text, p_phash bigint, p_user_id text, p_max_distance integer)
returns table (url text, user_id text, distance integer)
language sql stable
set search_path = public
as $$
  select i.url, i.user_id, bit_count(int8send(i.phash # p_phash))::integer as distance
  from image_uploads i
  where i.user_id <> p_user_id
    and (i.sha256 = p_sha256 or bit_count(int8send(i.phash # p_phash)) <= p_max_distance)
  order by distance
  limit 5;
$$;
revoke execute on function public.similar_images_from_others(text, bigint, text, integer) from anon, authenticated, public;
