-- Operational queries of report section 3.12.2, written against the live schema.
-- The example ids from the report (store 1, sale 1024, sale 500) are kept; change them to
-- ids that exist in the demo data if a query returns no rows.

-- A. Automated stock replenishment (low stock check)
-- π_{product_id, product_name} (σ_{quantity_on_hand < reorder_level ∧ store_id = 1 ∧ is_active = True} (STORE_INVENTORY ⨝ PRODUCT))
select distinct p.product_id, p.product_name
from store_inventory si
join product p on si.product_id = p.product_id
where si.quantity_on_hand < si.reorder_level
  and si.store_id = 1
  and p.is_active = true;

-- B. Loyalty program management
-- π_{first_name, last_name, email} (σ_{tier_level = 'PLATINUM'} (CUSTOMER ⨝ LOYALTY_ACCOUNT))
select c.first_name, c.last_name, c.email
from customer c
join loyalty_account la on c.customer_id = la.customer_id
where la.tier_level = 'PLATINUM';

-- C. Online order tracking
-- π_{shipping_address, tracking_number, order_status} (σ_{sale_id = 1024} (ONLINE_ORDER))
select shipping_address, tracking_number, order_status
from online_order
where sale_id = 1024;

-- D. Return processing validation
-- π_{product_id, RETURN_TRANSACTION.quantity, reason} (σ_{sale_id = 500} (SALE_ITEM ⨝ RETURN_TRANSACTION))
select si.product_id, rt.quantity, rt.reason
from sale_item si
join return_transaction rt on si.sale_item_id = rt.sale_item_id
where si.sale_id = 500;

-- E. Discrepant vendor delivery detection
-- π_{po_id, product_id} (σ_{quantity_received < quantity_ordered} (PURCHASE_ORDER_ITEM))
select po_id, product_id
from purchase_order_item
where quantity_received < quantity_ordered;

-- F. E-commerce channel separation
-- π_{store_name} (σ_{web_store = True} (STORE))
select store_name
from store
where web_store = true;
