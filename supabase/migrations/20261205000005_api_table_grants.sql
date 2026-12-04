-- New Supabase projects don't grant table access to the API roles by default.
-- Grant only what the policies of migration 4 are written for; RLS still filters every row.

grant usage on schema public to anon, authenticated;

-- Guests: the catalog only.
grant select on category, product, store, store_inventory to anon;

-- Signed-in users: read everything their policies allow.
grant select on all tables in schema public to authenticated;

-- Manager screens that edit rows directly (policies restrict them to managers / admin).
grant insert on category, product, store_inventory, supplier, employee to authenticated;
grant update on product, store_inventory, supplier, loyalty_account, employee to authenticated;
-- customer: column-level update (phone, city, district, street, is_active) was granted in migration 4.

-- Identity columns used by those inserts.
grant usage on all sequences in schema public to authenticated;
