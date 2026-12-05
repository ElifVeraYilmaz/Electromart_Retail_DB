-- Checks the access rules of migration 4 by acting as each role (guest, customer, cashier,
-- store manager). Signed-in users are simulated with request.jwt.claims, the way Supabase passes them.
-- Every write is rolled back; the script returns one row per check.

create temp table if not exists access_result (n serial, test text, result text);
truncate access_result;
grant all on access_result to anon, authenticated;
grant usage, select on sequence access_result_n_seq to anon, authenticated;

create or replace function pg_temp.act_as(p_role text, p_email text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_email is null then '{"role":"anon"}' else json_build_object('role', 'authenticated', 'email', p_email)::text end, true);
  execute format('set local role %I', p_role);
end;
$$;


-- Guest
select pg_temp.act_as('anon', null);
insert into access_result (test, result) select 'Guest reads catalog',
  case when (select count(*) from product) = 14 and (select count(*) from store_inventory) > 0 then 'PASS' else 'FAIL' end;
insert into access_result (test, result) select 'Guest cannot read sales or customers',
  case when not has_table_privilege('sale', 'select') and not has_table_privilege('customer', 'select')
       then 'PASS: no SELECT privilege' else 'FAIL' end;
reset role;

-- Customer (Ali, customer 1)
select pg_temp.act_as('authenticated', 'ali@example.com');
insert into access_result (test, result) select 'Customer sees only own sales',
  case when (select count(*) from sale) > 0 and (select count(distinct customer_id) from sale) = 1
            and (select min(customer_id) from sale) = 1 then 'PASS' else 'FAIL' end;
insert into access_result (test, result) select 'Customer sees only own profile',
  case when (select count(*) from customer) = 1 then 'PASS' else 'FAIL' end;
insert into access_result (test, result) select 'Customer cannot read purchase orders or suppliers',
  case when (select count(*) from purchase_order) = 0 and (select count(*) from supplier) = 0 then 'PASS' else 'FAIL' end;
reset role;

-- Cashier (Mehmet, Kadıköy = store 2)
select pg_temp.act_as('authenticated', 'mehmet.kaya@electromart.com');
insert into access_result (test, result) select 'Cashier sees only own store sales',
  case when (select count(distinct store_id) from sale) = 1 and (select min(store_id) from sale) = 2 then 'PASS' else 'FAIL' end;
insert into access_result (test, result) select 'Cashier cannot read purchase orders',
  case when (select count(*) from purchase_order) = 0 then 'PASS' else 'FAIL' end;
reset role;

-- Store manager (Ayşe): network-wide
select pg_temp.act_as('authenticated', 'ayse.yilmaz@electromart.com');
insert into access_result (test, result) select 'Manager sees every store and purchase orders',
  case when (select count(distinct store_id) from sale) = 4 and (select count(*) from purchase_order) > 0 then 'PASS' else 'FAIL' end;
reset role;


-- Writes through the API, each undone by its own block.
do $$
declare r text;
begin
  -- Cashier selling at another store
  begin
    perform pg_temp.act_as('authenticated', 'mehmet.kaya@electromart.com');
    perform api_create_sale(3, '[{"product_id": 3, "quantity": 1}]');
    r := 'FAIL: accepted';
    raise exception 'ROLLBACK_TEST';
  exception when others then if sqlerrm <> 'ROLLBACK_TEST' then r := case when sqlerrm like 'FORBIDDEN%' then 'PASS: ' || sqlerrm else 'FAIL: ' || sqlerrm end; end if;
  end;
  reset role;
  insert into access_result (test, result) values ('Cashier blocked at another store', r);

  -- Cashier selling at own store
  r := null;
  begin
    perform pg_temp.act_as('authenticated', 'mehmet.kaya@electromart.com');
    r := 'PASS: sale ' || api_create_sale(2, '[{"product_id": 3, "quantity": 1}]');
    raise exception 'ROLLBACK_TEST';
  exception when others then if sqlerrm <> 'ROLLBACK_TEST' then r := 'FAIL: ' || sqlerrm; end if;
  end;
  reset role;
  insert into access_result (test, result) values ('Cashier sells at own store', r);

  -- Customer web order uses their own customer id
  r := null;
  begin
    perform pg_temp.act_as('authenticated', 'emre@example.com');
    r := 'sale ' || api_create_sale(1, '[{"product_id": 7, "quantity": 1}]', 1, 0, 'Ege Mah. 18');
    reset role;
    r := case when (select customer_id from sale where sale_id = (select max(sale_id) from sale)) = 3
              then 'PASS: ' || r || ' recorded for customer 3, not the customer id sent' else 'FAIL: wrong customer' end;
    raise exception 'ROLLBACK_TEST';
  exception when others then if sqlerrm <> 'ROLLBACK_TEST' then r := 'FAIL: ' || sqlerrm; end if;
  end;
  reset role;
  insert into access_result (test, result) values ('Customer web order', r);

  -- Customer cannot receive purchase orders
  r := null;
  begin
    perform pg_temp.act_as('authenticated', 'emre@example.com');
    perform api_receive_purchase_item(25, 2, 1);
    r := 'FAIL: accepted';
    raise exception 'ROLLBACK_TEST';
  exception when others then if sqlerrm <> 'ROLLBACK_TEST' then r := case when sqlerrm like 'FORBIDDEN%' then 'PASS: ' || sqlerrm else 'FAIL: ' || sqlerrm end; end if;
  end;
  reset role;
  insert into access_result (test, result) values ('Customer blocked from purchasing', r);

  -- Guest cannot call the API at all
  r := null;
  begin
    perform pg_temp.act_as('anon', null);
    perform api_create_sale(1, '[{"product_id": 7, "quantity": 1}]', null, 0, 'x');
    r := 'FAIL: accepted';
    raise exception 'ROLLBACK_TEST';
  exception when others then if sqlerrm <> 'ROLLBACK_TEST' then r := case when sqlerrm like 'permission denied%' then 'PASS: ' || sqlerrm else 'FAIL: ' || sqlerrm end; end if;
  end;
  reset role;
  insert into access_result (test, result) values ('Guest cannot call the API', r);
end;
$$;

select test, result from access_result order by n;
