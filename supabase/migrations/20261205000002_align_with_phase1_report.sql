-- Aligns the schema with the Phase 1 report.
--   3.12.1: tier_level and order_status are VARCHAR columns with CHECK lists (not enum types).
--   3.13.1: the eight named indexes, including the pg_trgm GIN index on product_name.
--   3.5.6:  indexes on purchase_order_item(product_id) and purchase_order(store_id).

-- ---------- 3.12.1: status columns ----------

alter table loyalty_account alter column tier_level drop default;
alter table loyalty_account alter column tier_level type varchar(10) using tier_level::text;
alter table loyalty_account alter column tier_level set default 'BRONZE';
alter table loyalty_account add constraint loyalty_account_tier_level_check
  check (tier_level in ('BRONZE', 'SILVER', 'GOLD', 'PLATINUM'));

alter table online_order alter column order_status drop default;
alter table online_order alter column order_status type varchar(20) using order_status::text;
alter table online_order alter column order_status set default 'PENDING';
alter table online_order add constraint online_order_order_status_check
  check (order_status in ('PENDING', 'SHIPPED', 'DELIVERED', 'CANCELLED'));

drop type tier_level;
drop type order_status;

-- ---------- 3.13.1: indexes ----------
-- Replace the unnamed indexes of the first migration with the report's names.

drop index category_parent_category_id_idx, employee_store_id_idx, product_category_id_idx,
  purchase_order_item_product_id_idx, purchase_order_store_id_idx, purchase_order_supplier_id_idx,
  return_transaction_employee_id_idx, return_transaction_sale_item_id_idx, return_transaction_store_id_idx,
  sale_customer_id_idx, sale_employee_id_idx, sale_item_product_id_idx, sale_store_id_sale_datetime_idx,
  store_inventory_product_id_idx;

-- Supabase keeps extensions in their own schema, so the operator class is schema-qualified.
create extension if not exists pg_trgm with schema extensions;

-- 1. GIN trigram index for e-commerce storefront keyword searches
create index idx_product_name_trgm on product using gin (product_name extensions.gin_trgm_ops);
-- 2. Partial B-Tree index isolating low-stock items for replenishment checks
create index idx_store_inventory_low_stock on store_inventory (store_id, product_id)
  where quantity_on_hand <= reorder_level;
-- 3. Composite B-Tree index for daily and date-range branch sales reports
create index idx_sale_store_datetime on sale (store_id, sale_datetime);
-- 4. Composite B-Tree index for chronological customer purchase history
create index idx_sale_customer_datetime on sale (customer_id, sale_datetime);
-- 5. Foreign key B-Tree indexes for receipt reconstruction and market-basket analysis
create index idx_sale_item_sale_id on sale_item (sale_id);
create index idx_sale_item_product_id on sale_item (product_id);
-- 6. Partial B-Tree index for tracking open incoming supplier shipments
create index idx_purchase_order_item_incoming on purchase_order_item (product_id, po_id)
  where quantity_received < quantity_ordered;
-- 7. Partial B-Tree index for monitoring active online deliveries
create index idx_online_order_active_status on online_order (order_status)
  where order_status in ('PENDING', 'SHIPPED');
-- 8. Foreign key B-Tree index for fast return quantity validation
create index idx_return_transaction_sale_item_id on return_transaction (sale_item_id);

-- 3.5.6: lookups made by the replenishment algorithm
create index idx_purchase_order_item_product_id on purchase_order_item (product_id);
create index idx_purchase_order_store_id on purchase_order (store_id);

-- Remaining foreign keys, so joins and deletes on parent rows don't scan child tables
create index idx_category_parent_category_id on category (parent_category_id);
create index idx_product_category_id on product (category_id);
create index idx_store_inventory_product_id on store_inventory (product_id);
create index idx_employee_store_id on employee (store_id);
create index idx_sale_employee_id on sale (employee_id);
create index idx_return_transaction_store_id on return_transaction (store_id);
create index idx_return_transaction_employee_id on return_transaction (employee_id);
create index idx_purchase_order_supplier_id on purchase_order (supplier_id);
