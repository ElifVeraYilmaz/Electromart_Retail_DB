# Supabase database

PostgreSQL schema, functions and demo data for the Phase 1 report design. The live project is
`mchdjkypqybwxexkhnje` (separate Supabase account, not shared with any other project).

| File | Report section | What it does |
|---|---|---|
| `migrations/20261205000001_initial_schema.sql` | 3.6.4, 3.6.6, 3.12.1 | The 14 ER tables, keys, CHECK constraints, RLS enabled |
| `migrations/20261205000002_align_with_phase1_report.sql` | 3.12.1, 3.13.1 | VARCHAR + CHECK statuses, the 8 named indexes and `pg_trgm` |
| `migrations/20261205000003_business_functions.sql` | 3.5.2, 3.6.3, 3.9 | `automated_stock_replenishment` and the sale, return, receive, ship and cancel functions |
| `migrations/20261205000004_auth_rls_api.sql` | 1.4, 1.6, 3.6.3, 3.7.2 | Row Level Security per role and the `api_*` functions the website calls |
| `migrations/20261205000005_api_table_grants.sql` | | Table privileges for the API roles (RLS still filters rows) |
| `migrations/20261205000006_sale_item_as_in_report.sql` | 3.12.1 | Drops a UNIQUE constraint the report does not define |
| `migrations/20261205000007_reporting_views.sql` | 3.10, 3.12.2 | Views `v_low_stock` and `v_store_daily_sales` (run with the caller's rights, so RLS applies) |
| `migrations/20261205000008_audit_triggers.sql` | 1.6, 3.9 | Triggers: `AUDIT_LOG` records every change to sales, returns, stock, orders, products and staff; order status trigger fills shipping/delivery dates |
| `seed.sql` | 3.7.4 | Demo data: 3 physical stores + 1 web store, generated from `web/data.js` |
| `generate_seed.js` | | Rebuilds `seed.sql`: `node supabase/generate_seed.js` |
| `queries/operational_queries.sql` | 3.12.2 | Relational algebra queries A to F |
| `tests/access_tests.sql` | 1.6, 3.7.4 | 13 role checks: guest, customer, cashier, manager |
| `create_demo_accounts.js` | | Creates the Supabase Auth logins for the demo users |
| `tests/phase1_report_tests.sql` | 3.5.5, 3.9 | 15 checks (3.5.5 example run, ECT-01 to ECT-07, valid flows, triggers); leaves data unchanged |

## Functions

| Function | Use case / class method | Rules enforced |
|---|---|---|
| `automated_stock_replenishment(store, product)` | 3.5.2 | Row lock, incoming check, latest active supplier |
| `create_sale(store, items, employee, customer, redeem_points, shipping_address)` | Create Sale, Place Online Order | ECT-01, ECT-04, ECT-05, ECT-07, no anonymous web orders, tier discount, points, tier upgrade, reorder check |
| `process_return(sale_item, quantity, store, employee, reason, restock)` | Process Return, Restock | ECT-02, refund never above amount paid, online orders must be delivered |
| `receive_purchase_item(po, product, quantity)` | Receive PO items | ECT-03 |
| `cancel_online_order(sale)` / `ship_online_order` / `mark_order_delivered` | OnlineOrder | ECT-06 |

Loyalty rules: tier discount 0 / 3 / 5 / 8 %, tiers at 0 / 25,000 / 75,000 / 150,000 TL total spending,
1 point per 100 TL paid, 1 point = 1 TL.

## Triggers

| Trigger | Table(s) | What it does |
|---|---|---|
| `trg_audit_*` (`audit_row_change`) | sale, return_transaction, store_inventory, online_order, purchase_order, purchase_order_item, product, employee | After every insert/update/delete writes a row to `audit_log`: table, operation, key, old and new values (only changed columns for updates), Auth e-mail and employee id |
| `trg_online_order_status_dates` | online_order | Before a status change fills `shipped_date` / `delivered_date` |

`audit_log` is readable only by store managers and the admin, and nobody can change it through the API.

## Who can do what

A signed-in Supabase Auth account is matched to EMPLOYEE or CUSTOMER by e-mail.

| Role | Reads | Changes |
|---|---|---|
| Guest | Categories, products, stores, store inventory | Nothing |
| Customer | Own profile, loyalty account, sales, online orders, returns | Web orders, cancel own pending order, contact details, join loyalty |
| Cashier | Own store's sales and returns, customers (to identify members) | Sales and returns at own store |
| Store Manager | Everything, all stores | Inventory, products, suppliers, purchase orders, shipping, hiring cashiers |
| Admin | Everything | Also job titles and store transfers |

The website calls only the `api_*` functions; the inner functions of migration 3 are not exposed.

## Demo logins

| Account | Password |
|---|---|
| ali@ / selin@ / emre@ / defne@ / kerem@example.com | demo1234 |
| admin@, ayse.yilmaz@, deniz.aydin@, mehmet.kaya@ ... electromart.com | staff123 |

They were created with `node supabase/create_demo_accounts.js` while "Confirm email" was off in Supabase Auth.
A newly hired employee creates their password on the Register page with the e-mail the manager entered.

## Resetting the demo

Run `seed.sql` in the SQL editor. It replaces all business data; Auth logins are kept.

## Running the tests

Open the project's SQL editor in Supabase, paste `tests/phase1_report_tests.sql` or `tests/access_tests.sql` and run it. Every row should start with `PASS`.
