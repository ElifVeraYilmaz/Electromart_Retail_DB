"""Error compounding tests of report section 3.9 (ECT-01..ECT-07) and the validation
scenarios of 3.7.4, run against the live database through parameterized SQL.

Each test runs inside a SAVEPOINT that is rolled back afterwards, and the whole run is
rolled back at the end, so the database is left exactly as it was.

Usage:  python src/ect_tests.py
Output: a PASS / FAIL table on screen and results/ect_results.md
"""
import json
from datetime import datetime

import psycopg2

from db import connect, write_result


class Check:
    def __init__(self, cur):
        self.cur = cur
        self.rows = []

    def one(self, sql, params=None):
        self.cur.execute(sql, params)
        return self.cur.fetchone()

    def run(self, test_id, title, fn):
        """Runs fn(); fn returns (passed, detail). Rolls the test's changes back afterwards."""
        self.cur.execute("savepoint t")
        try:
            passed, detail = fn()
        except Exception as exc:  # an unexpected error is a failed test
            passed, detail = False, f"unexpected error: {exc}".strip()
        finally:
            self.cur.execute("rollback to savepoint t")
            self.cur.execute("reset role")
        self.rows.append((test_id, title, passed, detail))
        print(f"{'PASS' if passed else 'FAIL'}  {test_id:<8} {title:<45} {detail}")

    def expect_error(self, sql, params, prefix):
        """Executes sql inside its own savepoint and checks that the database rejected it."""
        self.cur.execute("savepoint e")
        try:
            self.cur.execute(sql, params)
            self.cur.execute("release savepoint e")
            return False, "accepted, but it should have been rejected"
        except psycopg2.Error as exc:
            self.cur.execute("rollback to savepoint e")
            msg = (exc.diag.message_primary or str(exc)).strip()
            return msg.startswith(prefix) or prefix in msg, msg


def act_as(cur, email):
    """Simulates a signed-in website user the way Supabase passes the login to PostgreSQL."""
    claims = {"role": "authenticated", "email": email}
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    cur.execute("set local role authenticated")


def tests(c):
    one = c.one

    def ect01():
        return c.expect_error("select create_sale(%s, %s::jsonb, %s)",
                              (2, json.dumps([{"product_id": 1, "quantity": 999}]), 4), "INSUFFICIENT_STOCK")
    c.run("ECT-01", "Stock depletion on sale", ect01)

    def ect02():
        item_id, qty = one("""select si.sale_item_id, si.quantity from sale_item si join sale s using (sale_id)
                              where s.store_id <> 1 and not exists (select 1 from return_transaction r where r.sale_item_id = si.sale_item_id)
                              order by si.sale_item_id limit 1""")
        return c.expect_error("select process_return(%s, %s, %s, %s, %s)", (item_id, qty + 1, 2, 4, "test"), "EXCESSIVE_RETURN")
    c.run("ECT-02", "Excessive item return", ect02)

    def ect03():
        # Its own order of 10 units, so the test doesn't depend on open orders in the live data.
        store_id, product_id, open_qty = 2, 3, 10
        po_id = one("insert into purchase_order (order_date, store_id, supplier_id) values (current_date, %s, 3) returning po_id", (store_id,))[0]
        c.cur.execute("insert into purchase_order_item (po_id, product_id, quantity_ordered, unit_cost, quantity_received) values (%s, %s, %s, 9359, 0)",
                      (po_id, product_id, open_qty))
        before = one("select quantity_on_hand from store_inventory where store_id = %s and product_id = %s", (store_id, product_id))[0]
        left = one("select receive_purchase_item(%s, %s, 1)", (po_id, product_id))[0]
        after = one("select quantity_on_hand from store_inventory where store_id = %s and product_id = %s", (store_id, product_id))[0]
        over_ok, msg = c.expect_error("select receive_purchase_item(%s, %s, %s)", (po_id, product_id, open_qty + 5), "OVER_RECEIPT")
        ok = after == before + 1 and left == open_qty - 1 and over_ok
        return ok, f"stock {before} -> {after}, line still open ({left} left); over-receipt: {msg}"
    c.run("ECT-03", "Discrepant vendor delivery", ect03)

    def ect04():
        return c.expect_error("select create_sale(%s, %s::jsonb, %s, %s, %s)",
                              (2, json.dumps([{"product_id": 1, "quantity": 1}]), 4, 2, 5000), "points_balance_check")
    c.run("ECT-04", "Over-redeeming loyalty points", ect04)

    def ect05():
        return c.expect_error("select create_sale(%s, %s::jsonb, %s)",
                              (4, json.dumps([{"product_id": 4, "quantity": 1}]), 8), "CROSS_BRANCH")
    c.run("ECT-05", "Cross-branch inventory conflict", ect05)

    def ect06():
        sale_id = one("select sale_id from online_order where order_status in ('SHIPPED', 'DELIVERED') order by sale_id limit 1")[0]
        return c.expect_error("select cancel_online_order(%s)", (sale_id,), "ORDER_ALREADY_")
    c.run("ECT-06", "Cancellation during active transit", ect06)

    def ect07():
        sales0 = one("select count(*) from sale")[0]
        stock0 = one("select quantity_on_hand from store_inventory where store_id = 2 and product_id = 3")[0]
        # 1st line is valid and written, the 2nd fails, so everything must roll back.
        ok_err, msg = c.expect_error("select create_sale(%s, %s::jsonb, %s)",
                                     (2, json.dumps([{"product_id": 3, "quantity": 1}, {"product_id": 13, "quantity": 1}]), 4), "CROSS_BRANCH")
        sales1 = one("select count(*) from sale")[0]
        stock1 = one("select quantity_on_hand from store_inventory where store_id = 2 and product_id = 3")[0]
        return ok_err and sales0 == sales1 and stock0 == stock1, f"rolled back ({msg}); sales {sales0} -> {sales1}, stock {stock0} -> {stock1}"
    c.run("ECT-07", "Failure mid-checkout", ect07)

    # 3.7.4 validation scenarios
    def anonymous_web():
        return c.expect_error("select create_sale(%s, %s::jsonb, null, null, 0, %s)",
                              (1, json.dumps([{"product_id": 3, "quantity": 1}]), "Some street"), "ANONYMOUS_WEB_ORDER")
    c.run("3.7.4", "Anonymous web order", anonymous_web)

    def invalid_role():
        act_as(c.cur, "mehmet.kaya@electromart.com")  # cashier at Kadıköy (store 2)
        return c.expect_error("select api_create_sale(%s, %s::jsonb)", (3, json.dumps([{"product_id": 3, "quantity": 1}])), "FORBIDDEN")
    c.run("3.7.4", "Invalid role access (cashier, other store)", invalid_role)

    def customer_purchasing():
        act_as(c.cur, "emre@example.com")
        return c.expect_error("select api_receive_purchase_item(%s, %s, %s)", (25, 2, 1), "FORBIDDEN")
    c.run("3.7.4", "Invalid role access (customer, purchasing)", customer_purchasing)

    # Valid operations commit their changes together (checked, then rolled back).
    def valid_sale():
        stock0 = one("select quantity_on_hand from store_inventory where store_id = 2 and product_id = 3")[0]
        pts0 = one("select points_balance from loyalty_account where customer_id = 1")[0]
        sale_id = one("select create_sale(%s, %s::jsonb, %s, %s)", (2, json.dumps([{"product_id": 3, "quantity": 1}]), 4, 1))[0]
        total, disc = one("select total_amount, discount_amount from sale where sale_id = %s", (sale_id,))
        stock1 = one("select quantity_on_hand from store_inventory where store_id = 2 and product_id = 3")[0]
        pts1 = one("select points_balance from loyalty_account where customer_id = 1")[0]
        ok = stock1 == stock0 - 1 and pts1 == pts0 + int(total // 100) and disc > 0
        return ok, f"total {total}, discount {disc}, stock {stock0} -> {stock1}, points {pts0} -> {pts1}"
    c.run("VALID", "In-store sale with loyalty discount", valid_sale)

    def valid_return():
        item_id, product_id, price, disc = one(
            """select si.sale_item_id, si.product_id, si.unit_price, si.discount from sale_item si join sale s using (sale_id)
               where s.store_id = 2 and si.quantity = 1
                 and not exists (select 1 from return_transaction r where r.sale_item_id = si.sale_item_id)
               order by si.sale_item_id limit 1""")
        stock0 = one("select quantity_on_hand from store_inventory where store_id = 2 and product_id = %s", (product_id,))[0]
        ret_id = one("select process_return(%s, 1, 2, 4, 'Changed mind')", (item_id,))[0]
        refund = one("select refund_amount from return_transaction where return_id = %s", (ret_id,))[0]
        stock1 = one("select quantity_on_hand from store_inventory where store_id = 2 and product_id = %s", (product_id,))[0]
        return stock1 == stock0 + 1 and refund <= price - disc, f"refund {refund} (paid {price - disc}), stock {stock0} -> {stock1}"
    c.run("VALID", "Return with restock", valid_return)

    def replenishment_355():
        first = one("select order_created, new_po_id from automated_stock_replenishment(1, 12)")
        second = one("select order_created, new_po_id from automated_stock_replenishment(1, 12)")
        return first[0] and not second[0], f"1st call {first}, 2nd call {second}"
    c.run("3.5.5", "Replenishment creates no duplicate order", replenishment_355)


def main():
    conn = connect()
    cur = conn.cursor()
    cur.execute("set local statement_timeout = 0")
    sales_before = Check(cur).one("select count(*) from sale")[0]
    c = Check(cur)
    print("Running report 3.9 / 3.7.4 scenarios (all changes are rolled back)\n")
    try:
        tests(c)
    finally:
        conn.rollback()
    cur = conn.cursor()
    sales_after = Check(cur).one("select count(*) from sale")[0]
    conn.close()

    passed = sum(1 for r in c.rows if r[2])
    print(f"\n{passed}/{len(c.rows)} passed. Sales before {sales_before}, after {sales_after} (unchanged: {sales_before == sales_after}).")

    lines = [
        "# Error compounding test results (report 3.9)",
        "",
        f"Run: {datetime.now():%Y-%m-%d %H:%M}. Database: Supabase PostgreSQL. All changes were rolled back "
        f"(sales before {sales_before}, after {sales_after}).",
        "",
        "| Test | Scenario | Result | Database response |",
        "|---|---|---|---|",
    ]
    lines += [f"| {t} | {title} | {'PASS' if ok else 'FAIL'} | {detail.replace('|', '/')} |" for t, title, ok, detail in c.rows]
    lines += ["", f"**{passed} / {len(c.rows)} passed.**", ""]
    print("Saved", write_result("ect_results.md", "\n".join(lines)))
    return 0 if passed == len(c.rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
