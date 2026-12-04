# Supabase database

PostgreSQL schema, functions and demo data for the Phase 1 report design. The live project is
`mchdjkypqybwxexkhnje` (separate Supabase account, not shared with any other project).

| File | Report section | What it does |
|---|---|---|
| `migrations/20261205000001_initial_schema.sql` | 3.6.4, 3.6.6, 3.12.1 | The 14 ER tables, keys, CHECK constraints, RLS enabled |
| `migrations/20261205000002_align_with_phase1_report.sql` | 3.12.1, 3.13.1 | VARCHAR + CHECK statuses, the 8 named indexes and `pg_trgm` |
| `migrations/20261205000003_business_functions.sql` | 3.5.2, 3.6.3, 3.9 | `automated_stock_replenishment` and the sale, return, receive, ship and cancel functions |
| `seed.sql` | 3.7.4 | Demo data: 3 physical stores + 1 web store, generated from `web/data.js` |
| `generate_seed.js` | | Rebuilds `seed.sql`: `node supabase/generate_seed.js` |
| `queries/operational_queries.sql` | 3.12.2 | Relational algebra queries A to F |
| `tests/phase1_report_tests.sql` | 3.5.5, 3.9 | 13 checks (3.5.5 example run, ECT-01 to ECT-07, valid flows); leaves data unchanged |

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

The functions are not callable through the public API yet (`revoke execute ... from anon, authenticated`);
access is granted per role when the website is connected.

## Running the tests

Open the project's SQL editor in Supabase, paste `tests/phase1_report_tests.sql` and run it. Every row should start with `PASS`.
