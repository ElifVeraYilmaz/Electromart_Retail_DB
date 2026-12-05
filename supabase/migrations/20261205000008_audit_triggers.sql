-- Triggers (report 3.9 data integrity; 1.6 accountability of staff actions).
-- 1. AUDIT_LOG: every insert, update and delete on the business tables below is recorded
--    automatically, with who did it (Supabase Auth e-mail and employee id) and the row before/after.
-- 2. Online order status dates: shipped_date / delivered_date are filled in by a trigger
--    whenever the status moves to SHIPPED / DELIVERED, whoever changes it.

create table audit_log (
  audit_id     bigint generated always as identity primary key,
  table_name   varchar(50)  not null,
  operation    varchar(10)  not null check (operation in ('INSERT', 'UPDATE', 'DELETE')),
  row_key      jsonb        not null,
  old_data     jsonb,
  new_data     jsonb,
  changed_by   varchar(100),
  employee_id  int,
  changed_at   timestamptz  not null default now()
);

create index idx_audit_log_table_time on audit_log (table_name, changed_at desc);

alter table audit_log enable row level security;

-- Only store managers and the admin read the log; nobody can change it through the API.
create policy manager_read on audit_log for select to authenticated using (is_manager());
grant select on audit_log to authenticated;

-- Generic audit trigger. Trigger arguments = the primary key columns of the table.
create or replace function audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row  jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_key  jsonb := '{}'::jsonb;
  v_col  text;
  v_old  jsonb;
  v_new  jsonb;
begin
  foreach v_col in array tg_argv loop
    v_key := v_key || jsonb_build_object(v_col, v_row -> v_col);
  end loop;

  if tg_op = 'UPDATE' then
    -- keep only the columns that actually changed
    select jsonb_object_agg(n.key, o.value), jsonb_object_agg(n.key, n.value)
      into v_old, v_new
      from jsonb_each(to_jsonb(new)) n
      join jsonb_each(to_jsonb(old)) o using (key)
     where n.value is distinct from o.value;
    if v_new is null then
      return null;  -- nothing changed
    end if;
  elsif tg_op = 'INSERT' then
    v_new := to_jsonb(new);
  else
    v_old := to_jsonb(old);
  end if;

  insert into audit_log (table_name, operation, row_key, old_data, new_data, changed_by, employee_id)
  values (tg_table_name, tg_op, v_key, v_old, v_new, auth_email(), current_employee_id());
  return null;
end;
$$;

revoke all on function audit_row_change() from public, anon, authenticated;

create trigger trg_audit_sale            after insert or update or delete on sale               for each row execute function audit_row_change('sale_id');
create trigger trg_audit_return          after insert or update or delete on return_transaction for each row execute function audit_row_change('return_id');
create trigger trg_audit_store_inventory after insert or update or delete on store_inventory    for each row execute function audit_row_change('store_id', 'product_id');
create trigger trg_audit_online_order    after insert or update or delete on online_order       for each row execute function audit_row_change('sale_id');
create trigger trg_audit_purchase_order  after insert or update or delete on purchase_order     for each row execute function audit_row_change('po_id');
create trigger trg_audit_po_item         after insert or update or delete on purchase_order_item for each row execute function audit_row_change('po_id', 'product_id');
create trigger trg_audit_product         after insert or update or delete on product            for each row execute function audit_row_change('product_id');
create trigger trg_audit_employee        after insert or update or delete on employee           for each row execute function audit_row_change('employee_id');

-- Status trigger: fill the shipping / delivery dates when the status changes.
create or replace function online_order_status_dates()
returns trigger
language plpgsql
as $$
begin
  if new.order_status is distinct from old.order_status then
    if new.order_status = 'SHIPPED' and new.shipped_date is null then
      new.shipped_date := current_date;
    elsif new.order_status = 'DELIVERED' then
      new.shipped_date   := coalesce(new.shipped_date, current_date);
      new.delivered_date := coalesce(new.delivered_date, current_date);
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_online_order_status_dates
  before update of order_status on online_order
  for each row execute function online_order_status_dates();
