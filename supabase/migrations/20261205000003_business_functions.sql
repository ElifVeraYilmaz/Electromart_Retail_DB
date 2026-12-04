-- Business logic as stored functions, so every rule runs inside one database transaction.
--   automated_stock_replenishment: report 3.5.2, unchanged except for a fixed search_path.
--   create_sale, process_return, receive_purchase_item, cancel_online_order, ship_online_order,
--   mark_order_delivered: the operations of the use case diagram (3.6.3), enforcing the
--   error-compounding scenarios ECT-01..ECT-07 of section 3.9.
-- Loyalty rules used by the demo: tier discount 0% / 3% / 5% / 8%, tiers reached at 0 / 25,000 /
-- 75,000 / 150,000 TL total spending, 1 point per 100 TL paid, 1 point = 1 TL when redeemed.

-- ---------- 3.5.2 Automated Stock Replenishment ----------

create or replace function automated_stock_replenishment(
    p_store_id   int,
    p_product_id int,
    out order_created boolean,
    out new_po_id     int
)
language plpgsql
set search_path = public
as $$
declare
    v_quantity_on_hand int;
    v_reorder_level    int;
    v_reorder_quantity int;
    v_incoming         int;
    v_target_supplier  int;
    v_item_cost        numeric(10,2);
begin
    -- 1. Lock the inventory row and check that the product is active
    select si.quantity_on_hand, si.reorder_level, si.reorder_quantity
      into v_quantity_on_hand, v_reorder_level, v_reorder_quantity
      from store_inventory si
      join product p on p.product_id = si.product_id
     where si.store_id   = p_store_id
       and si.product_id = p_product_id
       and p.is_active   = true
       for update of si;
    -- 2. Stop if the row is missing or the stock is not low
    if not found or v_quantity_on_hand >= v_reorder_level then
        order_created := false;
        new_po_id     := null;
        return;
    end if;
    -- 3. Units ordered but not yet received
    select coalesce(sum(poi.quantity_ordered - poi.quantity_received), 0)
      into v_incoming
      from purchase_order_item poi
      join purchase_order po on po.po_id = poi.po_id
     where po.store_id    = p_store_id
       and poi.product_id = p_product_id
       and poi.quantity_received < poi.quantity_ordered;
    -- 4. Stop if stock + incoming already reaches the reorder level
    if v_quantity_on_hand + v_incoming >= v_reorder_level then
        order_created := false;
        new_po_id     := null;
        return;
    end if;
    -- 5. Most recent order of an active supplier: supplier and unit cost
    select po.supplier_id, poi.unit_cost
      into v_target_supplier, v_item_cost
      from purchase_order po
      join purchase_order_item poi on poi.po_id = po.po_id
      join supplier s on s.supplier_id = po.supplier_id
     where poi.product_id = p_product_id
       and s.is_active    = true
     order by po.order_date desc
     limit 1;
    -- 6. No active supplier: notify the store manager and stop
    if not found then
        raise notice 'No active supplier for product % at store %',
                     p_product_id, p_store_id;
        order_created := false;
        new_po_id     := null;
        return;
    end if;
    -- 7. Create the order header and the order line
    insert into purchase_order (order_date, store_id, supplier_id)
    values (current_date, p_store_id, v_target_supplier)
    returning po_id into new_po_id;
    insert into purchase_order_item
           (po_id, product_id, quantity_ordered, unit_cost, quantity_received)
    values (new_po_id, p_product_id, v_reorder_quantity, v_item_cost, 0);
    order_created := true;
end;
$$;

-- ---------- Loyalty helpers (LoyaltyAccount.getDiscountRate / upgradeTierIfEligible) ----------

create or replace function tier_discount_rate(p_tier varchar)
returns numeric
language sql
immutable
set search_path = public
as $$
  select case p_tier when 'SILVER' then 0.03 when 'GOLD' then 0.05 when 'PLATINUM' then 0.08 else 0 end;
$$;

create or replace function upgrade_tier_if_eligible(p_customer_id int)
returns varchar
language plpgsql
set search_path = public
as $$
declare
  v_spend   numeric;
  v_current varchar;
  v_target  varchar;
  v_rank    constant varchar[] := array['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'];
begin
  select tier_level into v_current from loyalty_account where customer_id = p_customer_id and is_active;
  if not found then return null; end if;
  -- Cancelled online orders don't count toward spending.
  select coalesce(sum(s.total_amount), 0) into v_spend
    from sale s
    left join online_order o on o.sale_id = s.sale_id
   where s.customer_id = p_customer_id
     and coalesce(o.order_status, '') <> 'CANCELLED';
  v_target := case when v_spend >= 150000 then 'PLATINUM' when v_spend >= 75000 then 'GOLD'
                   when v_spend >= 25000 then 'SILVER' else 'BRONZE' end;
  -- Tiers only go up.
  if array_position(v_rank, v_target) > array_position(v_rank, v_current) then
    update loyalty_account set tier_level = v_target, tier_joined_date = current_date
     where customer_id = p_customer_id;
    return v_target;
  end if;
  return null;
end;
$$;

-- ---------- Store.createSale (use case: Create Sale / Place Online Order) ----------
-- p_items: [{"product_id": 1, "quantity": 2}, ...]. Returns the new sale_id.
-- Any failure raises an exception, so the whole sale rolls back (ECT-07).

create or replace function create_sale(
  p_store_id         int,
  p_items            jsonb,
  p_employee_id      int     default null,
  p_customer_id      int     default null,
  p_redeem_points    int     default 0,
  p_shipping_address varchar default null
)
returns int
language plpgsql
set search_path = public
as $$
declare
  v_web       boolean;
  v_rate      numeric := 0;
  v_has_la    boolean := false;
  v_sale_id   int;
  v_item      record;
  v_inv       record;
  v_line_disc numeric;
  v_subtotal  numeric := 0;
  v_discounts numeric := 0;
  v_total     numeric;
begin
  select web_store into v_web from store where store_id = p_store_id and is_active;
  if not found then
    raise exception 'Store % does not exist or is not active', p_store_id;
  end if;
  -- The web store has no anonymous customers (3.6.1, 3.7.4).
  if v_web and p_customer_id is null then
    raise exception 'ANONYMOUS_WEB_ORDER: online orders require a registered customer';
  end if;
  if v_web and coalesce(trim(p_shipping_address), '') = '' then
    raise exception 'MISSING_ADDRESS: online orders require a shipping address';
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_SALE: a sale needs at least one item';
  end if;
  if coalesce(p_redeem_points, 0) < 0 then
    raise exception 'Redeemed points cannot be negative';
  end if;

  if p_customer_id is not null then
    select tier_discount_rate(tier_level) into v_rate
      from loyalty_account where customer_id = p_customer_id and is_active
       for update;
    v_has_la := found;
    v_rate := coalesce(v_rate, 0);
  end if;
  if coalesce(p_redeem_points, 0) > 0 and not v_has_la then
    raise exception 'NO_LOYALTY_ACCOUNT: only loyalty members can redeem points';
  end if;

  insert into sale (store_id, employee_id, customer_id)
  values (p_store_id, p_employee_id, p_customer_id)
  returning sale_id into v_sale_id;

  -- Lines in product order, so concurrent sales lock inventory rows in the same order.
  for v_item in
    select (e ->> 'product_id')::int as product_id, sum((e ->> 'quantity')::int) as quantity
      from jsonb_array_elements(p_items) e
     group by 1
     order by 1
  loop
    if v_item.quantity is null or v_item.quantity <= 0 then
      raise exception 'Quantity must be positive for product %', v_item.product_id;
    end if;
    -- Row lock: a concurrent checkout for the same row waits here (3.2, concurrency control).
    select si.quantity_on_hand, si.unit_price into v_inv
      from store_inventory si
      join product p on p.product_id = si.product_id
     where si.store_id = p_store_id
       and si.product_id = v_item.product_id
       and si.is_available
       and p.is_active
       for update of si;
    -- ECT-05: a sale line must come from the selling branch's own inventory.
    if not found then
      raise exception 'CROSS_BRANCH: product % is not sold at store %', v_item.product_id, p_store_id;
    end if;
    -- ECT-01: never sell more than the branch has.
    if v_inv.quantity_on_hand < v_item.quantity then
      raise exception 'INSUFFICIENT_STOCK: product % has % in stock, % requested',
        v_item.product_id, v_inv.quantity_on_hand, v_item.quantity;
    end if;

    update store_inventory
       set quantity_on_hand = quantity_on_hand - v_item.quantity
     where store_id = p_store_id and product_id = v_item.product_id;

    v_line_disc := round(v_inv.unit_price * v_item.quantity * v_rate, 2);
    insert into sale_item (sale_id, product_id, quantity, unit_price, discount)
    values (v_sale_id, v_item.product_id, v_item.quantity, v_inv.unit_price, v_line_disc);

    v_subtotal  := v_subtotal + v_inv.unit_price * v_item.quantity;
    v_discounts := v_discounts + v_line_disc;
  end loop;

  -- Points pay for at most the amount still due.
  if coalesce(p_redeem_points, 0) > floor(v_subtotal - v_discounts) then
    raise exception 'TOO_MANY_POINTS: % points requested, at most % can be used on this sale',
      p_redeem_points, floor(v_subtotal - v_discounts);
  end if;

  v_total := v_subtotal - v_discounts - coalesce(p_redeem_points, 0);
  update sale
     set total_amount = v_total, discount_amount = v_discounts + coalesce(p_redeem_points, 0)
   where sale_id = v_sale_id;

  if v_web then
    insert into online_order (sale_id, shipping_address, order_status)
    values (v_sale_id, trim(p_shipping_address), 'PENDING');
  end if;

  if v_has_la then
    -- ECT-04: points_balance >= 0 rejects redeeming more points than the balance.
    update loyalty_account
       set points_balance = points_balance - coalesce(p_redeem_points, 0) + floor(v_total / 100)::int
     where customer_id = p_customer_id;
    perform upgrade_tier_if_eligible(p_customer_id);
  end if;

  -- Reorder check for every product that was sold (3.5).
  perform automated_stock_replenishment(p_store_id, (e ->> 'product_id')::int)
     from (select distinct e from jsonb_array_elements(p_items) e) x;

  return v_sale_id;
end;
$$;

-- ---------- ReturnTransaction.process (use case: Process Return) ----------

create or replace function process_return(
  p_sale_item_id int,
  p_quantity     int,
  p_store_id     int,
  p_employee_id  int     default null,
  p_reason       varchar default null,
  p_restock      boolean default true
)
returns int
language plpgsql
set search_path = public
as $$
declare
  v_line       record;
  v_sale       record;
  v_status     varchar;
  v_returned   int;
  v_points     numeric;
  v_all_net    numeric;
  v_line_net   numeric;
  v_refund     numeric;
  v_return_id  int;
begin
  -- Lock the sale line so two clerks can't return the same units at once.
  select * into v_line from sale_item where sale_item_id = p_sale_item_id for update;
  if not found then
    raise exception 'Sale item % does not exist', p_sale_item_id;
  end if;
  select * into v_sale from sale where sale_id = v_line.sale_id;

  select order_status into v_status from online_order where sale_id = v_line.sale_id;
  if found and v_status <> 'DELIVERED' then
    raise exception 'NOT_DELIVERED: online order % is %, only delivered orders can be returned',
      v_line.sale_id, v_status;
  end if;

  -- ECT-02: previously returned + this return must not exceed the purchased quantity.
  select coalesce(sum(quantity), 0) into v_returned from return_transaction where sale_item_id = p_sale_item_id;
  if p_quantity is null or p_quantity <= 0 or v_returned + p_quantity > v_line.quantity then
    raise exception 'EXCESSIVE_RETURN: % of % units already returned, % more requested',
      v_returned, v_line.quantity, p_quantity;
  end if;

  -- Refund what was actually paid: the line discount and this line's share of redeemed points.
  select coalesce(sum(unit_price * quantity - discount), 0) into v_all_net from sale_item where sale_id = v_line.sale_id;
  v_points   := v_sale.discount_amount - (select coalesce(sum(discount), 0) from sale_item where sale_id = v_line.sale_id);
  v_line_net := v_line.unit_price * v_line.quantity - v_line.discount;
  v_refund   := round((v_line_net - case when v_all_net > 0 then v_points * v_line_net / v_all_net else 0 end)
                      * p_quantity / v_line.quantity, 2);

  insert into return_transaction (sale_item_id, quantity, refund_amount, reason, store_id, employee_id)
  values (p_sale_item_id, p_quantity, v_refund, p_reason, p_store_id, p_employee_id)
  returning return_id into v_return_id;

  -- Restock Returned Item (<<extend>>): back on the shelf of the store that took the return.
  if p_restock then
    insert into store_inventory (store_id, product_id, quantity_on_hand, unit_price, reorder_level, reorder_quantity, is_available)
    values (p_store_id, v_line.product_id, p_quantity, v_line.unit_price, 3, 5, true)
    on conflict (store_id, product_id)
    do update set quantity_on_hand = store_inventory.quantity_on_hand + excluded.quantity_on_hand;
  end if;

  -- Take back the points earned on the refunded amount.
  if v_sale.customer_id is not null then
    update loyalty_account
       set points_balance = greatest(0, points_balance - floor(v_refund / 100)::int)
     where customer_id = v_sale.customer_id;
  end if;

  return v_return_id;
end;
$$;

-- ---------- PurchaseOrderItem.receive (ECT-03) ----------
-- Stock grows only by the quantity actually received; a short delivery leaves the line open.

create or replace function receive_purchase_item(p_po_id int, p_product_id int, p_quantity int)
returns int
language plpgsql
set search_path = public
as $$
declare
  v_item  record;
  v_store int;
begin
  select poi.*, po.store_id into v_item
    from purchase_order_item poi
    join purchase_order po on po.po_id = poi.po_id
   where poi.po_id = p_po_id and poi.product_id = p_product_id
     for update of poi;
  if not found then
    raise exception 'Order line (%, %) does not exist', p_po_id, p_product_id;
  end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity > v_item.quantity_ordered - v_item.quantity_received then
    raise exception 'OVER_RECEIPT: % units remain on this line, % received',
      v_item.quantity_ordered - v_item.quantity_received, p_quantity;
  end if;

  update purchase_order_item
     set quantity_received = quantity_received + p_quantity
   where po_id = p_po_id and product_id = p_product_id;

  insert into store_inventory (store_id, product_id, quantity_on_hand, unit_price, reorder_level, reorder_quantity, is_available)
  select v_item.store_id, p_product_id, p_quantity, p.base_price, 5, 10, true from product p where p.product_id = p_product_id
  on conflict (store_id, product_id)
  do update set quantity_on_hand = store_inventory.quantity_on_hand + excluded.quantity_on_hand;

  return v_item.quantity_ordered - v_item.quantity_received - p_quantity;  -- units still open
end;
$$;

-- ---------- OnlineOrder.cancel / ship / markDelivered ----------

-- ECT-06: once an order has shipped, stock comes back only through a return.
create or replace function cancel_online_order(p_sale_id int)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_status   varchar;
  v_sale     record;
  v_redeemed int;
begin
  select order_status into v_status from online_order where sale_id = p_sale_id for update;
  if not found then
    raise exception 'Online order % does not exist', p_sale_id;
  end if;
  if v_status <> 'PENDING' then
    raise exception 'ORDER_ALREADY_%: cancel is only possible while PENDING; use a return instead', v_status;
  end if;

  select * into v_sale from sale where sale_id = p_sale_id;
  update online_order set order_status = 'CANCELLED' where sale_id = p_sale_id;

  update store_inventory si
     set quantity_on_hand = si.quantity_on_hand + it.quantity
    from sale_item it
   where it.sale_id = p_sale_id and si.store_id = v_sale.store_id and si.product_id = it.product_id;

  if v_sale.customer_id is not null then
    v_redeemed := (v_sale.discount_amount - (select coalesce(sum(discount), 0) from sale_item where sale_id = p_sale_id))::int;
    update loyalty_account
       set points_balance = greatest(0, points_balance + v_redeemed - floor(v_sale.total_amount / 100)::int)
     where customer_id = v_sale.customer_id;
  end if;
end;
$$;

create or replace function ship_online_order(p_sale_id int, p_tracking_number varchar)
returns void
language plpgsql
set search_path = public
as $$
begin
  if coalesce(trim(p_tracking_number), '') = '' then
    raise exception 'A tracking number is required';
  end if;
  update online_order
     set order_status = 'SHIPPED', shipped_date = current_date, tracking_number = trim(p_tracking_number)
   where sale_id = p_sale_id and order_status = 'PENDING';
  if not found then
    raise exception 'Only PENDING orders can be shipped';
  end if;
end;
$$;

create or replace function mark_order_delivered(p_sale_id int)
returns void
language plpgsql
set search_path = public
as $$
begin
  update online_order
     set order_status = 'DELIVERED', delivered_date = current_date
   where sale_id = p_sale_id and order_status = 'SHIPPED';
  if not found then
    raise exception 'Only SHIPPED orders can be marked delivered';
  end if;
end;
$$;

-- Nothing is callable through the public API yet; access is granted per role when the site is connected.
revoke execute on function
  automated_stock_replenishment(int, int), tier_discount_rate(varchar), upgrade_tier_if_eligible(int),
  create_sale(int, jsonb, int, int, int, varchar), process_return(int, int, int, int, varchar, boolean),
  receive_purchase_item(int, int, int), cancel_online_order(int), ship_online_order(int, varchar),
  mark_order_delivered(int)
from public, anon, authenticated;
