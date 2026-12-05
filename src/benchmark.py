"""Measurements of report section 3.8 (database size, query processing time) and the
before/after indexing comparison of section 3.13.

For each data volume the script, inside ONE transaction that is rolled back at the end:
  1. adds synthetic products, store inventory, sales, sale items, online orders and purchase orders,
  2. records row counts and storage size (3.8.1),
  3. times the representative queries of 3.8.2 / 3.12.2 with the 3.13.1 indexes,
  4. drops those indexes and times the same queries again.
Timings are the server-side "Execution Time" of EXPLAIN ANALYZE (median of several runs),
so network latency to Supabase does not distort them.

Usage:  python src/benchmark.py            (volumes 10k, 50k, 200k extra sales)
        python src/benchmark.py 5000 20000 (custom volumes)
Output: results/benchmark_results.md and results/benchmark_results.csv
"""
import csv
import statistics
import sys
import time
from datetime import datetime

from db import RESULTS_DIR, connect, write_result

RUNS = 7  # timed runs per query; the median is reported

# The explicit indexes of report 3.13.1 (primary key and UNIQUE indexes are implicit and stay).
REPORT_INDEXES = [
    "idx_product_name_trgm", "idx_store_inventory_low_stock", "idx_sale_store_datetime", "idx_sale_customer_datetime",
    "idx_sale_item_sale_id", "idx_sale_item_product_id", "idx_purchase_order_item_incoming",
    "idx_online_order_active_status", "idx_return_transaction_sale_item_id",
]
# Indexes on the same columns that would answer the queries just as well; dropped too for a fair "without" run.
OVERLAPPING_INDEXES = ["idx_purchase_order_item_product_id"]

# (id, description, report section, SQL, parameters). Parameterized as in 3.7.1.
QUERIES = [
    ("Q1", "Product lookup by barcode (POS scan)", "3.8.2", "select * from product where barcode = %s", ("8690010000000",)),
    ("Q2", "Stock check for one product in one store", "3.8.2",
     "select quantity_on_hand, unit_price from store_inventory where store_id = %s and product_id = %s", (2, 1)),
    ("Q3", "Customer purchase history, newest first", "3.8.2 / 3.13",
     "select sale_id, sale_datetime, total_amount from sale where customer_id = %s order by sale_datetime desc limit 50", (1,)),
    ("Q4", "Branch sales report for one week", "3.8.2 / 3.13",
     "select count(*), sum(total_amount) from sale where store_id = %s and sale_datetime >= now() - interval '7 days'", (2,)),
    ("Q5", "Receipt reconstruction for one sale", "3.13",
     "select si.*, p.product_name from sale_item si join product p using (product_id) where si.sale_id = %s", (100,)),
    ("Q6", "Low stock check (3.12.2 A)", "3.12.2 A",
     """select distinct p.product_id, p.product_name from store_inventory si join product p on si.product_id = p.product_id
        where si.quantity_on_hand < si.reorder_level and si.store_id = %s and p.is_active = true""", (1,)),
    ("Q7", "Incoming stock for replenishment (3.5 step 3)", "3.5 / 3.13",
     """select coalesce(sum(poi.quantity_ordered - poi.quantity_received), 0) from purchase_order_item poi
        join purchase_order po on po.po_id = poi.po_id
        where po.store_id = %s and poi.product_id = %s and poi.quantity_received < poi.quantity_ordered""", (2, 1)),
    ("Q8", "Active online deliveries", "3.13",
     "select count(*) from online_order where order_status in ('PENDING', 'SHIPPED')", ()),
    ("Q9", "Storefront keyword search (ILIKE)", "3.13",
     "select product_id, product_name from product where product_name ilike %s limit 20", ("%book%",)),
    ("Q10", "Market basket: products bought with product 1", "3.12 / 3.8",
     """select b.product_id, count(*) from sale_item a join sale_item b on a.sale_id = b.sale_id and a.product_id <> b.product_id
        where a.product_id = %s group by b.product_id order by 2 desc limit 10""", (1,)),
]

TABLES = ["product", "store_inventory", "sale", "sale_item", "online_order", "purchase_order", "purchase_order_item",
          "customer", "loyalty_account", "return_transaction"]


def add_synthetic_data(cur, n_sales):
    """Adds n_sales sales (with items, online orders and purchase orders) plus n_sales/20 products."""
    # The live site keeps taking orders while this runs, so the ids of the inserted rows are kept in
    # temporary tables (dropped by the rollback) instead of being guessed from id ranges.
    n_products = max(200, n_sales // 20)
    cur.execute("select coalesce(max(product_id), 0) + 1 from product")
    first = cur.fetchone()[0]

    cur.execute(
        """create temp table bench_product as
           with ins as (
             insert into product (product_name, brand, barcode, description, category_id, is_active, base_price)
             select (array['NovaBook', 'Pixel Phone', 'Smart TV', 'Sound Bar', 'Gaming Laptop', 'Robot Vacuum', 'Earbuds', 'Tablet'])[1 + g %% 8]
                    || ' ' || g, (array['Apple', 'Samsung', 'Sony', 'LG', 'Xiaomi', 'Lenovo'])[1 + g %% 6],
                    '99' || lpad(g::text, 11, '0'), 'Synthetic benchmark product',
                    (array[2, 3, 5, 6, 8, 10, 12, 13])[1 + g %% 8], true, 500 + (g %% 200) * 100
               from generate_series(%s, %s) g
             returning product_id, base_price)
           select * from ins""", (first, first + n_products - 1))
    cur.execute(
        """insert into store_inventory (store_id, product_id, quantity_on_hand, unit_price, reorder_level, reorder_quantity, is_available)
           select s.store_id, p.product_id, (p.product_id * 7 + s.store_id) % 30, p.base_price, 5, 20, true
             from bench_product p cross join store s""")
    # Sales pick products from the whole catalogue: real and synthetic ids.
    cur.execute("create temp table bench_ids as select array_agg(product_id order by product_id) ids, count(*)::int n from product")

    # Sales over the last year: store 1 is the web store (always a customer, no cashier).
    cur.execute(
        """create temp table bench_sale as
           with ins as (
             insert into sale (store_id, employee_id, customer_id, sale_datetime, total_amount, discount_amount)
             select st, case when st = 1 then null else 2 * st - 1 + g %% 2 end,
                    case when st = 1 or g %% 3 <> 0 then 1 + g %% 5 end,
                    now() - (g %% 365) * interval '1 day' - (g %% 86400) * interval '1 second', 1000 + g %% 50000, 0
               from (select g, 1 + g %% 4 as st from generate_series(1, %s) g) x
             returning sale_id, store_id)
           select * from ins""", (n_sales,))
    cur.execute(
        """insert into sale_item (sale_id, product_id, quantity, unit_price, discount)
           select s.sale_id, b.ids[1 + (s.sale_id * 7) % b.n], 1, 1000, 0 from bench_sale s, bench_ids b""")
    cur.execute(
        """insert into sale_item (sale_id, product_id, quantity, unit_price, discount)
           select s.sale_id, b.ids[1 + (s.sale_id * 13) % b.n], 1, 500, 0 from bench_sale s, bench_ids b
            where s.sale_id % 2 = 0 and (s.sale_id * 13) % b.n <> (s.sale_id * 7) % b.n""")
    cur.execute(
        """insert into online_order (sale_id, shipping_address, order_status, shipped_date, delivered_date, tracking_number)
           select sale_id, 'Synthetic address ' || sale_id,
                  (array['DELIVERED', 'DELIVERED', 'DELIVERED', 'SHIPPED', 'PENDING', 'CANCELLED'])[1 + sale_id % 6],
                  null, null, null
             from bench_sale where store_id = 1""")
    # One purchase order line per 20 sales; a quarter of them still open.
    cur.execute(
        """with po as (
             insert into purchase_order (order_date, store_id, supplier_id)
             select current_date - (g %% 365), 1 + g %% 4, 1 + g %% 3 from generate_series(1, %s) g
             returning po_id)
           insert into purchase_order_item (po_id, product_id, quantity_ordered, unit_cost, quantity_received)
           select po.po_id, b.ids[1 + (po.po_id * 11) %% b.n], 20, 700, case when po.po_id %% 4 = 0 then 5 else 20 end
             from po, bench_ids b""", (max(10, n_sales // 20),))
    cur.execute("analyze")


def sizes(cur):
    counts = {}
    for t in TABLES:
        cur.execute(f"select count(*) from {t}")  # table names come from the fixed list above
        counts[t] = cur.fetchone()[0]
    cur.execute("select pg_database_size(current_database())")
    db_size = cur.fetchone()[0]
    cur.execute("select coalesce(sum(pg_relation_size(c.oid)), 0) from pg_class c where c.relname = any(%s)", (REPORT_INDEXES,))
    index_size = cur.fetchone()[0]
    return counts, db_size, index_size


def scan_types(plan):
    """Scan node types used in a plan, e.g. 'Index Scan' or 'Seq Scan'."""
    found = set()
    def walk(node):
        if "Scan" in node.get("Node Type", ""):
            found.add(node["Node Type"])
        for child in node.get("Plans", []):
            walk(child)
    walk(plan["Plan"])
    return ", ".join(sorted(found))


def time_query(cur, sql, params):
    times, plan = [], None
    for _ in range(RUNS):
        cur.execute("explain (analyze, format json) " + sql, params)
        plan = cur.fetchone()[0][0]
        times.append(plan["Execution Time"])
    return statistics.median(times), scan_types(plan)


def measure(cur):
    return {qid: time_query(cur, sql, params) for qid, _, _, sql, params in QUERIES}


def mb(n):
    return f"{n / 1024 / 1024:.1f} MB"


def main():
    volumes = [int(v) for v in sys.argv[1:]] or [10_000, 50_000, 200_000]
    conn = connect()
    results = []  # one dict per volume
    started = time.time()
    try:
        for n in volumes:
            print(f"\n== +{n:,} synthetic sales ==")
            cur = conn.cursor()
            cur.execute("set local statement_timeout = 0")
            add_synthetic_data(cur, n)
            counts, db_size, index_size = sizes(cur)
            print(f"rows: sale {counts['sale']:,}, sale_item {counts['sale_item']:,}, product {counts['product']:,}; database {mb(db_size)}")
            with_idx = measure(cur)
            for idx in REPORT_INDEXES + OVERLAPPING_INDEXES:
                cur.execute(f"drop index if exists {idx}")  # names come from the fixed lists above
            cur.execute("analyze")
            without_idx = measure(cur)
            for qid, desc, *_ in QUERIES:
                print(f"{qid:<4} {desc:<48} with {with_idx[qid][0]:8.3f} ms ({with_idx[qid][1]})"
                      f"   without {without_idx[qid][0]:8.3f} ms ({without_idx[qid][1]})")
            results.append({"volume": n, "counts": counts, "db_size": db_size, "index_size": index_size,
                            "with": with_idx, "without": without_idx})
            conn.rollback()  # removes the synthetic data and restores the indexes
    finally:
        conn.rollback()
        conn.close()

    # CSV for charts
    RESULTS_DIR.mkdir(exist_ok=True)
    with open(RESULTS_DIR / "benchmark_results.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["extra_sales", "sale_rows", "sale_item_rows", "product_rows", "query", "description",
                    "ms_with_indexes", "scan_with", "ms_without_indexes", "scan_without"])
        for r in results:
            for qid, desc, *_ in QUERIES:
                w.writerow([r["volume"], r["counts"]["sale"], r["counts"]["sale_item"], r["counts"]["product"], qid, desc,
                            round(r["with"][qid][0], 3), r["with"][qid][1], round(r["without"][qid][0], 3), r["without"][qid][1]])

    # Markdown report
    L = ["# Database size and query performance (report 3.8, 3.13)", "",
         f"Run: {datetime.now():%Y-%m-%d %H:%M}, Supabase PostgreSQL, {RUNS} runs per query (median of EXPLAIN ANALYZE execution time). "
         f"Synthetic rows were added inside a transaction and rolled back; total run time {time.time() - started:.0f} s.", "",
         "## 3.8.1 Database size", "",
         "| Extra sales | SALE rows | SALE_ITEM rows | PRODUCT rows | ONLINE_ORDER rows | PO items | Database size | 3.13.1 index size |",
         "|---|---|---|---|---|---|---|---|"]
    for r in results:
        c = r["counts"]
        L.append(f"| {r['volume']:,} | {c['sale']:,} | {c['sale_item']:,} | {c['product']:,} | {c['online_order']:,} | "
                 f"{c['purchase_order_item']:,} | {mb(r['db_size'])} | {mb(r['index_size'])} |")
    L += ["", "## 3.8.2 Query processing time, with and without the 3.13.1 indexes", ""]
    for r in results:
        L += [f"### {r['counts']['sale']:,} sales", "",
              "| Query | Section | With indexes (ms) | Plan | Without (ms) | Plan | Speed-up |", "|---|---|---|---|---|---|---|"]
        for qid, desc, sec, *_ in QUERIES:
            a, pa = r["with"][qid]
            b, pb = r["without"][qid]
            speed = f"{b / a:.1f}×" if a > 0 else "–"
            L.append(f"| {qid} {desc} | {sec} | {a:.3f} | {pa} | {b:.3f} | {pb} | {speed} |")
        L.append("")
    L += ["Q1 (barcode) and Q2 (stock check) use the implicit UNIQUE / primary key indexes, which are not dropped, "
          "so they stay fast in both runs; they show the O(log n) lookups described in 3.13.", ""]
    print("\nSaved", write_result("benchmark_results.md", "\n".join(L)), "and", RESULTS_DIR / "benchmark_results.csv")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
