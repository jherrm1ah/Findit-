-- ---------------------------------------------------------------------------
-- 052 — More categories: fashion & style first, plus everyday gaps
--
-- Adds 13 categories (6 fashion & style, 7 more) and moves the fashion ones to
-- the top of the list. The original 15 keep their ids, labels and icons; they
-- only shift down six places, and only if an admin hasn't already reordered
-- them. Existing listings and requests are untouched. Icons are in
-- CATEGORY_ICON_COMPONENTS (components/findit-app/data.js).
-- ---------------------------------------------------------------------------

update categories set sort_order = 6, updated_at = now() where id = 'reading' and sort_order = 0;
update categories set sort_order = 7, updated_at = now() where id = 'tools' and sort_order = 1;
update categories set sort_order = 8, updated_at = now() where id = 'organization' and sort_order = 2;
update categories set sort_order = 9, updated_at = now() where id = 'lighting' and sort_order = 3;
update categories set sort_order = 10, updated_at = now() where id = 'cleaning' and sort_order = 4;
update categories set sort_order = 11, updated_at = now() where id = 'kitchen' and sort_order = 5;
update categories set sort_order = 12, updated_at = now() where id = 'bathroom' and sort_order = 6;
update categories set sort_order = 13, updated_at = now() where id = 'campus' and sort_order = 7;
update categories set sort_order = 14, updated_at = now() where id = 'travel' and sort_order = 8;
update categories set sort_order = 15, updated_at = now() where id = 'phonetech' and sort_order = 9;
update categories set sort_order = 16, updated_at = now() where id = 'car' and sort_order = 10;
update categories set sort_order = 17, updated_at = now() where id = 'power' and sort_order = 11;
update categories set sort_order = 18, updated_at = now() where id = 'weird' and sort_order = 12;
update categories set sort_order = 19, updated_at = now() where id = 'plant' and sort_order = 13;
update categories set sort_order = 20, updated_at = now() where id = 'desk' and sort_order = 14;

insert into categories (id, label, icon_key, sort_order) values
  ('fashion', 'Fashion & Clothing', 'Shirt', 0),
  ('shoesbags', 'Shoes & Bags', 'Footprints', 1),
  ('jewellery', 'Jewellery & Watches', 'Gem', 2),
  ('fabrics', 'Fabrics & Tailoring', 'Scissors', 3),
  ('hair', 'Hair & Wigs', 'Brush', 4),
  ('beauty', 'Beauty & Skincare', 'Palette', 5),
  ('kids', 'Baby & Kids', 'Baby', 21),
  ('sports', 'Sports & Fitness', 'Dumbbell', 22),
  ('gaming', 'Gaming & Entertainment', 'Gamepad2', 23),
  ('furniture', 'Furniture & Décor', 'Sofa', 24),
  ('food', 'Food & Groceries', 'ShoppingBasket', 25),
  ('pets', 'Pets', 'PawPrint', 26),
  ('gifts', 'Gifts & Occasions', 'Gift', 27)
on conflict (id) do nothing;
