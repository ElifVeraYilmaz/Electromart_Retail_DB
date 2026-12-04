-- Connects the website: who may read and change what (report 1.4, 1.6, 1.8, 3.6.3, 3.7.2).
--   Guests:     read the catalog (categories, products, stores, store inventory).
--   Customers:  read their own profile, loyalty account, sales, online orders and returns;
--               place web orders, cancel their own pending orders, join the loyalty program.
--   Cashiers:   sales and returns at their own store; read customers to identify loyalty members.
--   Managers / Admin: network-wide oversight; inventory, products, suppliers, purchase orders,
--               online order shipping, employees (Admin only changes job titles and stores).
-- A signed-in user is matched to EMPLOYEE or CUSTOMER by the e-mail of their Supabase Auth account.
-- Business operations go through api_* functions; they check the caller's role and then call the
-- functions of migration 3, so the ECT rules always apply.

-- ---------- Who is calling ----------

create or replace function auth_email()
returns text
language sql
stable
set search_path = public
as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

-- security definer: these read EMPLOYEE / CUSTOMER without going through their own RLS policies.
create or replace function current_employee_id()
returns int
language sql
stable
security definer
set search_path = public
as $$
  select employee_id from employee where lower(email) = auth_email() and is_active;
$$;

create or replace function current_job_title()
returns varchar
language sql
stable
security definer
set search_path = public
as $$
  select job_title from employee where lower(email) = auth_email() and is_active;
$$;

create or replace function current_store_id()
returns int
language sql
stable
security definer
set search_path = public
as $$
  select store_id from employee where lower(email) = auth_email() and is_active;
$$;

create or replace function current_customer_id()
returns int
language sql
stable
security definer
set search_path = public
as $$
  select customer_id from customer where lower(email) = auth_email() and is_active;
$$;

create or replace function is_staff()
returns boolean
language sql
stable
set search_path = public
as $$
  select current_employee_id() is not null;
$$;

create or replace function is_manager()
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce(current_job_title() in ('Admin', 'Store Manager'), false);
$$;

create or replace function is_admin()
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce(current_job_title() = 'Admin', false);
$$;

-- Cashiers see their own store; managers and admin see every store.
create or replace function can_see_store(p_store_id int)
returns boolean
language sql
stable
set search_path = public
as $$
  select is_manager() or (is_staff() and current_store_id() = p_store_id);
$$;

-- ---------- Table privileges ----------
-- Guests never write. Signed-in users write only where a policy below allows it.

revoke insert, update, delete on all tables in schema public from anon;
revoke insert, update, delete on sale, sale_item, online_order, return_transaction, purchase_order_item
  from authenticated;
-- Customers may change only their contact details; staff may also (de)activate the account.
revoke update on customer from authenticated;
grant update (phone, city, district, street, is_active) on customer to authenticated;

-- ---------- Read policies ----------

create policy catalog_read on category for select to anon, authenticated using (true);
create policy catalog_read on product for select to anon, authenticated using (true);
create policy catalog_read on store for select to anon, authenticated using (true);
create policy catalog_read on store_inventory for select to anon, authenticated using (true);

create policy staff_read on supplier for select to authenticated using (is_staff());
create policy staff_read on employee for select to authenticated using (is_staff());

create policy own_or_staff_read on customer for select to authenticated
  using (customer_id = current_customer_id() or is_staff());
create policy own_or_staff_read on loyalty_account for select to authenticated
  using (customer_id = current_customer_id() or is_staff());

create policy own_or_store_read on sale for select to authenticated
  using (customer_id = current_customer_id() or can_see_store(store_id));
-- Child rows are visible when their sale is (the subquery is itself filtered by the policy above).
create policy via_sale_read on sale_item for select to authenticated
  using (sale_id in (select sale_id from sale));
create policy via_sale_read on online_order for select to authenticated
  using (sale_id in (select sale_id from sale));
create policy via_sale_read on return_transaction for select to authenticated
  using (can_see_store(store_id) or sale_item_id in (select sale_item_id from sale_item));

create policy manager_read on purchase_order for select to authenticated using (is_manager());
create policy manager_read on purchase_order_item for select to authenticated using (is_manager());

-- ---------- Write policies (manager screens that edit rows directly) ----------

create policy manager_write on category for insert to authenticated with check (is_manager());
create policy manager_write on product for insert to authenticated with check (is_manager());
create policy manager_update on product for update to authenticated using (is_manager()) with check (is_manager());
create policy manager_write on store_inventory for insert to authenticated with check (is_manager());
create policy manager_update on store_inventory for update to authenticated using (is_manager()) with check (is_manager());
create policy manager_write on supplier for insert to authenticated with check (is_manager());
create policy manager_update on supplier for update to authenticated using (is_manager()) with check (is_manager());
create policy manager_update on loyalty_account for update to authenticated using (is_manager()) with check (is_manager());
create policy own_or_manager_update on customer for update to authenticated
  using (customer_id = current_customer_id() or is_manager())
  with check (customer_id = current_customer_id() or is_manager());
-- Managers hire cashiers; only Admin hires managers or admins, changes titles and transfers staff.
create policy manager_hire on employee for insert to authenticated
  with check (is_admin() or (is_manager() and job_title = 'Cashier'));
create policy staff_update on employee for update to authenticated
  using (is_admin() or (is_manager() and job_title = 'Cashier'))
  with check (is_admin() or (is_manager() and job_title = 'Cashier'));

-- ---------- API functions called by the website ----------

create or replace function api_create_sale(
  p_store_id         int,
  p_items            jsonb,
  p_customer_id      int     default null,
  p_redeem_points    int     default 0,
  p_shipping_address varchar default null
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp   int := current_employee_id();
  v_cust  int := current_customer_id();
  v_web   boolean;
begin
  select web_store into v_web from store where store_id = p_store_id;
  if v_emp is not null then
    -- Staff ring up in-store sales (POS); web orders come from customers.
    if v_web then raise exception 'FORBIDDEN: online orders are placed by customers on the website'; end if;
    if current_job_title() = 'Cashier' and current_store_id() <> p_store_id then
      raise exception 'FORBIDDEN: cashiers sell only at their own store';
    end if;
    return create_sale(p_store_id, p_items, v_emp, p_customer_id, p_redeem_points, null);
  elsif v_cust is not null then
    if not coalesce(v_web, false) then raise exception 'FORBIDDEN: customers order from the web store'; end if;
    return create_sale(p_store_id, p_items, null, v_cust, p_redeem_points, p_shipping_address);
  end if;
  raise exception 'ANONYMOUS_WEB_ORDER: log in to place an order';
end;
$$;

create or replace function api_process_return(
  p_sale_item_id int,
  p_quantity     int,
  p_store_id     int,
  p_reason       varchar default null,
  p_restock      boolean default true
)
returns int
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_staff() then raise exception 'FORBIDDEN: returns are processed by store staff'; end if;
  if not can_see_store(p_store_id) then raise exception 'FORBIDDEN: cashiers take returns only at their own store'; end if;
  return process_return(p_sale_item_id, p_quantity, p_store_id, current_employee_id(), p_reason, p_restock);
end;
$$;

create or replace function api_receive_purchase_item(p_po_id int, p_product_id int, p_quantity int)
returns int
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_manager() then raise exception 'FORBIDDEN: store managers receive purchase orders'; end if;
  return receive_purchase_item(p_po_id, p_product_id, p_quantity);
end;
$$;

create or replace function api_create_purchase_order(p_store_id int, p_supplier_id int, p_lines jsonb)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_po int;
begin
  if not is_manager() then raise exception 'FORBIDDEN: store managers create purchase orders'; end if;
  if not exists (select 1 from supplier where supplier_id = p_supplier_id and is_active) then
    raise exception 'Supplier % is not active', p_supplier_id;
  end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one product';
  end if;
  insert into purchase_order (order_date, store_id, supplier_id)
  values (current_date, p_store_id, p_supplier_id)
  returning po_id into v_po;
  -- The composite primary key rejects the same product twice in one order.
  insert into purchase_order_item (po_id, product_id, quantity_ordered, unit_cost, quantity_received)
  select v_po, (l ->> 'product_id')::int, (l ->> 'quantity')::int, (l ->> 'unit_cost')::numeric, 0
    from jsonb_array_elements(p_lines) l;
  return v_po;
end;
$$;

create or replace function api_replenish(p_store_id int, p_product_id int, out order_created boolean, out new_po_id int)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_manager() then raise exception 'FORBIDDEN: store managers run replenishment'; end if;
  select r.order_created, r.new_po_id into order_created, new_po_id
    from automated_stock_replenishment(p_store_id, p_product_id) r;
end;
$$;

create or replace function api_cancel_online_order(p_sale_id int)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (is_manager() or exists (select 1 from sale where sale_id = p_sale_id and customer_id = current_customer_id())) then
    raise exception 'FORBIDDEN: only the customer or a manager can cancel this order';
  end if;
  perform cancel_online_order(p_sale_id);
end;
$$;

create or replace function api_ship_online_order(p_sale_id int, p_tracking_number varchar)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_manager() then raise exception 'FORBIDDEN: store managers ship online orders'; end if;
  perform ship_online_order(p_sale_id, p_tracking_number);
end;
$$;

create or replace function api_mark_order_delivered(p_sale_id int)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_manager() then raise exception 'FORBIDDEN: store managers update deliveries'; end if;
  perform mark_order_delivered(p_sale_id);
end;
$$;

-- Customer.enrollInLoyalty: a new card number, tier from past spending.
create or replace function api_enroll_loyalty()
returns varchar
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cust int := current_customer_id();
  v_card varchar;
begin
  if v_cust is null then raise exception 'Log in as a customer to join the loyalty program'; end if;
  if exists (select 1 from loyalty_account where customer_id = v_cust) then
    update loyalty_account set is_active = true where customer_id = v_cust returning loyalty_card_no into v_card;
  else
    loop
      v_card := 'LC' || lpad((floor(random() * 1e10))::bigint::text, 10, '0');
      exit when not exists (select 1 from loyalty_account where loyalty_card_no = v_card);
    end loop;
    insert into loyalty_account (customer_id, loyalty_card_no) values (v_cust, v_card);
  end if;
  perform upgrade_tier_if_eligible(v_cust);
  return v_card;
end;
$$;

-- Registration: creates the CUSTOMER row for the signed-in Auth account.
-- Passwords live in Supabase Auth, so password_hash stays empty for these accounts.
create or replace function api_register_customer(
  p_first_name   varchar,
  p_last_name    varchar,
  p_phone        varchar default null,
  p_city         varchar default null,
  p_district     varchar default null,
  p_street       varchar default null,
  p_birth_date   date    default null,
  p_join_loyalty boolean default false
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id int;
begin
  if auth_email() = '' then raise exception 'Sign up first'; end if;
  if exists (select 1 from employee where lower(email) = auth_email()) then
    raise exception 'This e-mail belongs to a staff account';
  end if;
  select customer_id into v_id from customer where lower(email) = auth_email();
  if v_id is null then
    insert into customer (first_name, last_name, email, phone, city, district, street, birth_date)
    values (trim(p_first_name), trim(p_last_name), auth_email(), p_phone, p_city, p_district, p_street, p_birth_date)
    returning customer_id into v_id;
  end if;
  if p_join_loyalty then
    perform api_enroll_loyalty();
  end if;
  return v_id;
end;
$$;

-- ---------- Function privileges ----------

revoke execute on function
  auth_email(), current_employee_id(), current_job_title(), current_store_id(), current_customer_id(),
  is_staff(), is_manager(), is_admin(), can_see_store(int)
from public, anon;
grant execute on function
  auth_email(), current_employee_id(), current_job_title(), current_store_id(), current_customer_id(),
  is_staff(), is_manager(), is_admin(), can_see_store(int)
to authenticated;

revoke execute on function
  api_create_sale(int, jsonb, int, int, varchar), api_process_return(int, int, int, varchar, boolean),
  api_receive_purchase_item(int, int, int), api_create_purchase_order(int, int, jsonb), api_replenish(int, int),
  api_cancel_online_order(int), api_ship_online_order(int, varchar), api_mark_order_delivered(int),
  api_enroll_loyalty(), api_register_customer(varchar, varchar, varchar, varchar, varchar, varchar, date, boolean)
from public, anon;
grant execute on function
  api_create_sale(int, jsonb, int, int, varchar), api_process_return(int, int, int, varchar, boolean),
  api_receive_purchase_item(int, int, int), api_create_purchase_order(int, int, jsonb), api_replenish(int, int),
  api_cancel_online_order(int), api_ship_online_order(int, varchar), api_mark_order_delivered(int),
  api_enroll_loyalty(), api_register_customer(varchar, varchar, varchar, varchar, varchar, varchar, date, boolean)
to authenticated;
