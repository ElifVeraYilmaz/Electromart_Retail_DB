# ElectroMart – Database for a Retail Sales Company

COME301 Database Management Systems, Group 4. Implementation of the Phase 1 report: a multi-store
consumer electronics retailer (modeled on MediaMarkt, not affiliated with it) with three physical
stores and one online store, all in one PostgreSQL database on Supabase.

- **Live demo:** https://keen-axolotl-4ad7f9.netlify.app (Turkish / English switch at the top right)
- **Database:** Supabase PostgreSQL, project `mchdjkypqybwxexkhnje`

## What is where

| Folder / file | Report section | Contents |
|---|---|---|
| `supabase/electromart_full_schema.sql` | 3.5, 3.6, 3.12.1, 3.13.1 | The whole schema in one file: 14 tables, constraints, indexes, views, functions, triggers, access rules |
| `supabase/migrations/` | same | The same schema as eight ordered migrations, as applied to Supabase |
| `supabase/seed.sql` | 3.7.4 | Demo data: 3 physical stores + web store, 14 products, 195 sales, suppliers, purchase orders |
| `supabase/queries/operational_queries.sql` | 3.12.2 | Relational algebra queries A–F in SQL |
| `supabase/tests/phase1_report_tests.sql` | 3.5.5, 3.9 | SQL tests of the replenishment example and ECT-01..ECT-07 |
| `supabase/tests/access_tests.sql` | 1.6, 3.7.4 | Role tests: guest, customer, cashier, store manager |
| `src/` | 3.7, 3.8, 3.9 | Python layer: error-compounding tests and the size / query-time benchmark |
| `results/` | 3.8, 3.9 | Generated results: `ect_results.md`, `benchmark_results.md`, `benchmark_results.csv` |
| `web/` | 3.7.2, 3.10 | The website: storefront, loyalty program, role-based admin panel |

Details of every table, function and access rule: [`supabase/README.md`](supabase/README.md).

## Highlights for the report

- **Automated Stock Replenishment (3.5):** `automated_stock_replenishment(store, product)` is the report's
  function unchanged. A sale that drops stock below `reorder_level` creates a purchase order automatically.
- **Business rules in the database (3.9):** sales, returns, receiving and cancellations run as stored
  functions, so overselling, excessive returns, over-redeeming points, cross-branch lines and
  half-finished checkouts are rejected by PostgreSQL itself. Concurrency uses `SELECT … FOR UPDATE`.
- **Triggers and audit log:** every change to sales, returns, stock, orders, products and staff is written
  to `audit_log` automatically with who made it; an order status trigger fills the shipping dates.
- **Role-based access (1.4, 1.6, 1.8):** Row Level Security. Cashiers see their own store, managers all
  stores, customers only their own records, guests only the catalog.
- **Measured results (3.8, 3.13):** at 200,000 sales the 3.13.1 indexes cut customer history from
  21.8 ms to 0.12 ms and receipt reconstruction from 20.4 ms to 0.05 ms (see `results/benchmark_results.md`).

## Demo logins

| Role | E-mail | Password |
|---|---|---|
| Customer (Gold member) | ali@example.com | demo1234 |
| Customer (no loyalty card) | emre@example.com | demo1234 |
| Admin (all stores) | admin@electromart.com | staff123 |
| Store manager, Kadıköy | ayse.yilmaz@electromart.com | staff123 |
| Store manager, web store | deniz.aydin@electromart.com | staff123 |
| Cashier, Kadıköy | mehmet.kaya@electromart.com | staff123 |

## Running the SQL

In the Supabase SQL editor (or any PostgreSQL 15+ with the Supabase `auth` schema):
1. `supabase/electromart_full_schema.sql` in an empty project,
2. `supabase/seed.sql` for the demo data (also resets the demo to its starting state),
3. `supabase/tests/phase1_report_tests.sql` and `supabase/tests/access_tests.sql`: every row should start with `PASS`.

## Python test and measurement layer (report 3.8, 3.9)

```
py -m venv .venv
.venv\Scripts\pip install psycopg2-binary python-dotenv
copy .env.example .env      (fill in the Supabase "Session pooler" connection string and database password)
.venv\Scripts\python src\main.py ect         # ECT-01..07 and 3.7.4 scenarios -> results/ect_results.md
.venv\Scripts\python src\main.py benchmark   # size and query time with/without indexes -> results/benchmark_results.md
```
Both scripts roll back every change, so the live data is not modified. `.env` holds the password and is never committed.
