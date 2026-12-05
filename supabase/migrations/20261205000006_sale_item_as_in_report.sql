-- Report 3.12.1 defines SALE_ITEM without a UNIQUE (sale_id, product_id) constraint.
-- The extra constraint of migration 1 also duplicated the report's idx_sale_item_sale_id index (3.13.1),
-- which hid that index's effect in the 3.8 measurements. create_sale already merges repeated
-- products into one line, so the rule stays enforced by the function.
alter table sale_item drop constraint sale_item_sale_id_product_id_key;
