-- Checks the Phase 1 report's scenarios against the live schema and functions:
--   3.5.5 example run of automated_stock_replenishment and ECT-01..ECT-07 of section 3.9,
--   plus valid sale / return / cancel flows. Every test is undone by raising ROLLBACK_TEST
--   inside its own block, so running this file leaves the data unchanged.
-- Run it in the Supabase SQL editor (or any psql session); it returns one row per test.

create temp table if not exists test_result (n serial, test text, result text);
truncate test_result;

do $$
declare
  r      text;
  v_a    record;
  v_b    record;
  v_id   int;
  v_n0   int;
  v_n1   int;
  v_q0   int;
  v_q1   int;
  v_pts0 int;
  v_pts1 int;
begin
  -- 3.5.5: first call orders, second call sees the incoming units and does not order again.
  r := null;
  begin
    select * into v_a from automated_stock_replenishment(1, 12);   -- Switch OLED, 1 unit, reorder level 5
    select * into v_b from automated_stock_replenishment(1, 12);
    r := case when v_a.order_created and v_a.new_po_id is not null and not v_b.order_created and v_b.new_po_id is null
              then 'PASS: 1st call created PO ' || v_a.new_po_id || ', 2nd call created none'
              else format('FAIL: first=%s second=%s', v_a, v_b) end;
    raise exception 'ROLLBACK_TEST';
  exception when others then if sqlerrm <> 'ROLLBACK_TEST' then r := 'FAIL: ' || sqlerrm; end if;
  end;
  insert into test_result (test, result) values ('3.5.5 replenishment, no duplicate order', r);

  -- 3.5 step 6: no active supplier has ever delivered the product.
  r := null;
  begin
    select * into v_a from automated_stock_replenishment(1, 13);   -- Dyson V15, never ordered
    r := case when not v_a.order_created then 'PASS: no supplier found, no order' else 'FAIL: order created' end;
    raise exception 'ROLLBACK_TEST';
  exception when others then if sqlerrm <> 'ROLLBACK_TEST' then r := 'FAIL: ' || sqlerrm; end if;
  end;
  insert into test_result (test, result) values ('3.5 no active supplier', r);

  -- ECT-01: selling more than the branch has.
  r := null;
  begin
    perform create_sale(2, '[{"product_id": 1, "quantity": 999}]', 4);
    r := 'FAIL: sale accepted';
    raise exception 'ROLLBACK_TEST';
  exception when others then
    if sqlerrm <> 'ROLLBACK_TEST' then
      r := case when sqlerrm like 'INSUFFICIENT_STOCK%' then 'PASS: ' || sqlerrm else 'FAIL: ' || sqlerrm end;
    end if;
  end;
  insert into test_result (test, result) values ('ECT-01 stock depletion', r);

  -- Anonymous web order (3.7.4).
  r := null;
  begin
    perform create_sale(1, '[{"product_id": 3, "quantity": 1}]', null, null, 0, 'Some street');
    r := 'FAIL: anonymous web order accepted';
    raise exception 'ROLLBACK_TEST';
  exception when others then
    if sqlerrm <> 'ROLLBACK_TEST' then
      r := case when sqlerrm like 'ANONYMOUS_WEB_ORDER%' then 'PASS: ' || sqlerrm else 'FAIL: ' || sqlerrm end;
    end if;
  end;
  insert into test_result (test, result) values ('Anonymous web order', r);

  -- ECT-02: returning more than was bought on a line.
  r := null;
  begin
    select si.sale_item_id, si.quantity into v_a
      from sale_item si join sale s on s.sale_id = si.sale_id
     where s.store_id <> 1 and not exists (select 1 from return_transaction rt where rt.sale_item_id = si.sale_item_id)
     order by si.sale_item_id limit 1;
    perform process_return(v_a.sale_item_id, v_a.quantity + 1, 2, 4, 'test');
    r := 'FAIL: excessive return accepted';
    raise exception 'ROLLBACK_TEST';
  exception when others then
    if sqlerrm <> 'ROLLBACK_TEST' then
      r := case when sqlerrm like 'EXCESSIVE_RETURN%' then 'PASS: ' || sqlerrm else 'FAIL: ' || sqlerrm end;
    end if;
  end;
  insert into test_result (test, result) values ('ECT-02 excessive return', r);

  -- ECT-03: a short delivery adds only what arrived and keeps the line open; over-receipt is refused.
  r := null;
  begin
    -- the test makes its own open order (10 units), so it does not depend on the live data
    insert into purchase_order (store_id, supplier_id) values (2, (select min(supplier_id) from supplier)) returning po_id into v_id;
    insert into purchase_order_item (po_id, product_id, quantity_ordered, unit_cost) values (v_id, 1, 10, 100);
    select v_id as po_id, 1 as product_id, 10 as open_qty, 2 as store_id into v_a;
    select quantity_on_hand into v_q0 from store_inventory where store_id = v_a.store_id and product_id = v_a.product_id;
    v_n0 := receive_purchase_item(v_a.po_id, v_a.product_id, 1);
    select quantity_on_hand into v_q1 from store_inventory where store_id = v_a.store_id and product_id = v_a.product_id;
    begin
      perform receive_purchase_item(v_a.po_id, v_a.product_id, v_a.open_qty + 5);
      r := 'FAIL: over-receipt accepted';
    exception when others then
      r := case when v_q1 = coalesce(v_q0, 0) + 1 and v_n0 = v_a.open_qty - 1 and sqlerrm like 'OVER_RECEIPT%'
                then format('PASS: stock +1 (%s -> %s), line still open (%s left), over-receipt refused', v_q0, v_q1, v_n0)
                else format('FAIL: stock %s -> %s, open %s, error %s', v_q0, v_q1, v_n0, sqlerrm) end;
    end;
    raise exception 'ROLLBACK_TEST';
  exception when others then if sqlerrm <> 'ROLLBACK_TEST' then r := 'FAIL: ' || sqlerrm; end if;
  end;
  insert into test_result (test, result) values ('ECT-03 partial delivery', r);

  -- ECT-04: redeeming more points than the balance (customer 2 has 410).
  r := null;
  begin
    perform create_sale(2, '[{"product_id": 1, "quantity": 1}]', 4, 2, 5000);
    r := 'FAIL: over-redemption accepted';
    raise exception 'ROLLBACK_TEST';
  exception when others then
    if sqlerrm <> 'ROLLBACK_TEST' then
      r := case when sqlerrm like '%points_balance_check%' then 'PASS: points_balance >= 0 rejected the sale' else 'FAIL: ' || sqlerrm end;
    end if;
  end;
  insert into test_result (test, result) values ('ECT-04 over-redeeming points', r);

  -- ECT-05: a line from a product the selling branch doesn't carry (iPad is not sold in Karşıyaka).
  r := null;
  begin
    perform create_sale(4, '[{"product_id": 4, "quantity": 1}]', 8);
    r := 'FAIL: cross-branch line accepted';
    raise exception 'ROLLBACK_TEST';
  exception when others then
    if sqlerrm <> 'ROLLBACK_TEST' then
      r := case when sqlerrm like 'CROSS_BRANCH%' then 'PASS: ' || sqlerrm else 'FAIL: ' || sqlerrm end;
    end if;
  end;
  insert into test_result (test, result) values ('ECT-05 cross-branch inventory', r);

  -- ECT-06: cancelling an order that has already shipped.
  r := null;
  begin
    select sale_id into v_id from online_order where order_status in ('SHIPPED', 'DELIVERED') order by sale_id limit 1;
    perform cancel_online_order(v_id);
    r := 'FAIL: shipped order cancelled';
    raise exception 'ROLLBACK_TEST';
  exception when others then
    if sqlerrm <> 'ROLLBACK_TEST' then
      r := case when sqlerrm like 'ORDER_ALREADY_%' then 'PASS: ' || sqlerrm else 'FAIL: ' || sqlerrm end;
    end if;
  end;
  insert into test_result (test, result) values ('ECT-06 cancel during transit', r);

  -- ECT-07: the 2nd line fails after the header and 1st line were written; nothing may remain.
  select count(*) into v_n0 from sale;
  select quantity_on_hand into v_q0 from store_inventory where store_id = 2 and product_id = 3;
  begin
    perform create_sale(2, '[{"product_id": 3, "quantity": 1}, {"product_id": 13, "quantity": 1}]', 4);
  exception when others then r := sqlerrm;
  end;
  select count(*) into v_n1 from sale;
  select quantity_on_hand into v_q1 from store_inventory where store_id = 2 and product_id = 3;
  insert into test_result (test, result) values ('ECT-07 failure mid-checkout',
    case when v_n0 = v_n1 and v_q0 = v_q1 then format('PASS: rolled back (%s); sales %s, stock %s unchanged', r, v_n1, v_q1)
         else format('FAIL: sales %s -> %s, stock %s -> %s', v_n0, v_n1, v_q0, v_q1) end);

  -- Valid in-store sale for a Gold member: 5% tier discount, stock -1, points earned.
  r := null;
  begin
    select quantity_on_hand into v_q0 from store_inventory where store_id = 2 and product_id = 3;
    select points_balance into v_pts0 from loyalty_account where customer_id = 1;
    v_id := create_sale(2, '[{"product_id": 3, "quantity": 1}]', 4, 1);
    select * into v_a from sale where sale_id = v_id;
    select quantity_on_hand into v_q1 from store_inventory where store_id = 2 and product_id = 3;
    select points_balance into v_pts1 from loyalty_account where customer_id = 1;
    r := case when v_q1 = v_q0 - 1 and v_a.discount_amount = round(12769 * 0.05, 2)
                   and v_a.total_amount = 12769 - round(12769 * 0.05, 2) and v_pts1 = v_pts0 + floor(v_a.total_amount / 100)
              then format('PASS: total %s, discount %s, stock %s -> %s, points %s -> %s', v_a.total_amount, v_a.discount_amount, v_q0, v_q1, v_pts0, v_pts1)
              else format('FAIL: %s stock %s->%s points %s->%s', v_a, v_q0, v_q1, v_pts0, v_pts1) end;
    raise exception 'ROLLBACK_TEST';
  exception when others then if sqlerrm <> 'ROLLBACK_TEST' then r := 'FAIL: ' || sqlerrm; end if;
  end;
  insert into test_result (test, result) values ('Valid in-store sale with loyalty discount', r);

  -- Valid web order, then cancel: stock comes back to the warehouse.
  r := null;
  begin
    select quantity_on_hand into v_q0 from store_inventory where store_id = 1 and product_id = 7;
    v_id := create_sale(1, '[{"product_id": 7, "quantity": 2}]', null, 3, 0, 'Ege Mah. 18, Bornova/İzmir');
    perform cancel_online_order(v_id);
    select quantity_on_hand into v_q1 from store_inventory where store_id = 1 and product_id = 7;
    r := case when v_q0 = v_q1 and (select order_status from online_order where sale_id = v_id) = 'CANCELLED'
              then format('PASS: order %s cancelled, warehouse stock back to %s', v_id, v_q1)
              else format('FAIL: stock %s -> %s', v_q0, v_q1) end;
    raise exception 'ROLLBACK_TEST';
  exception when others then if sqlerrm <> 'ROLLBACK_TEST' then r := 'FAIL: ' || sqlerrm; end if;
  end;
  insert into test_result (test, result) values ('Valid web order and cancel', r);

  -- Valid return: refund equals what was paid for the unit, stock restocked.
  r := null;
  begin
    select si.*, s.discount_amount as sale_disc into v_a
      from sale_item si join sale s on s.sale_id = si.sale_id
     where s.store_id = 2 and si.quantity = 1
       and not exists (select 1 from return_transaction rt where rt.sale_item_id = si.sale_item_id)
     order by si.sale_item_id limit 1;
    select quantity_on_hand into v_q0 from store_inventory where store_id = 2 and product_id = v_a.product_id;
    v_id := process_return(v_a.sale_item_id, 1, 2, 4, 'Changed mind');
    select quantity_on_hand into v_q1 from store_inventory where store_id = 2 and product_id = v_a.product_id;
    select * into v_b from return_transaction where return_id = v_id;
    r := case when v_q1 = v_q0 + 1 and v_b.refund_amount <= v_a.unit_price - v_a.discount
              then format('PASS: refund %s (paid %s), stock %s -> %s', v_b.refund_amount, v_a.unit_price - v_a.discount, v_q0, v_q1)
              else format('FAIL: refund %s, stock %s -> %s', v_b.refund_amount, v_q0, v_q1) end;
    raise exception 'ROLLBACK_TEST';
  exception when others then if sqlerrm <> 'ROLLBACK_TEST' then r := 'FAIL: ' || sqlerrm; end if;
  end;
  insert into test_result (test, result) values ('Valid return with restock', r);

  -- Triggers: a sale writes SALE and STORE_INVENTORY rows to AUDIT_LOG automatically.
  r := null;
  begin
    select coalesce(max(audit_id), 0) into v_n0 from audit_log;
    v_id := create_sale(2, '[{"product_id": 1, "quantity": 1}]', 4);
    select count(*) filter (where table_name = 'sale' and operation = 'INSERT'),
           count(*) filter (where table_name = 'store_inventory' and operation = 'UPDATE')
      into v_q0, v_q1 from audit_log where audit_id > v_n0;
    r := case when v_q0 = 1 and v_q1 >= 1
              then format('PASS: sale %s logged (1 sale row, %s stock change rows)', v_id, v_q1)
              else format('FAIL: sale rows %s, stock rows %s', v_q0, v_q1) end;
    raise exception 'ROLLBACK_TEST';
  exception when others then if sqlerrm <> 'ROLLBACK_TEST' then r := 'FAIL: ' || sqlerrm; end if;
  end;
  insert into test_result (test, result) values ('Trigger: audit log on sale', r);

  -- Trigger: setting an order to DELIVERED fills shipped_date and delivered_date.
  r := null;
  begin
    select sale_id into v_id from online_order where order_status = 'PENDING' limit 1;
    update online_order set order_status = 'DELIVERED' where sale_id = v_id;
    select * into v_a from online_order where sale_id = v_id;
    r := case when v_a.shipped_date is not null and v_a.delivered_date is not null
              then format('PASS: order %s dates filled (%s / %s)', v_id, v_a.shipped_date, v_a.delivered_date)
              else 'FAIL: dates not filled' end;
    raise exception 'ROLLBACK_TEST';
  exception when others then if sqlerrm <> 'ROLLBACK_TEST' then r := 'FAIL: ' || sqlerrm; end if;
  end;
  insert into test_result (test, result) values ('Trigger: order status dates', r);
end;
$$;

select test, result from test_result order by n;
