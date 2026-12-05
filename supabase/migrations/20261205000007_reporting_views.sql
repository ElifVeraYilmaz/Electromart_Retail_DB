-- Reporting views (report 3.10: outputs for authorized personnel; 3.12.2 query A as a reusable view).
-- security_invoker makes the views run with the caller's rights, so Row Level Security still applies:
-- a cashier sees only their own store's rows, a manager sees every store.

create view v_low_stock with (security_invoker = true) as
select si.store_id, s.store_name, si.product_id, p.product_name,
       si.quantity_on_hand, si.reorder_level, si.reorder_quantity
  from store_inventory si
  join product p on p.product_id = si.product_id
  join store s on s.store_id = si.store_id
 where si.quantity_on_hand < si.reorder_level
   and p.is_active = true;

create view v_store_daily_sales with (security_invoker = true) as
select s.store_id, st.store_name, (s.sale_datetime at time zone 'Europe/Istanbul')::date as sale_date,
       count(*) as sales, sum(s.total_amount) as net_revenue, sum(s.discount_amount) as discounts,
       count(*) filter (where s.customer_id is null) as anonymous_sales
  from sale s
  join store st on st.store_id = s.store_id
  left join online_order o on o.sale_id = s.sale_id
 where coalesce(o.order_status, '') <> 'CANCELLED'
 group by s.store_id, st.store_name, (s.sale_datetime at time zone 'Europe/Istanbul')::date;

grant select on v_low_stock, v_store_daily_sales to authenticated;
