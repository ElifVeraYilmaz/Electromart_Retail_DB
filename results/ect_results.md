# Error compounding test results (report 3.9)

Run: 2026-12-05 04:43. Database: Supabase PostgreSQL. All changes were rolled back (sales before 196, after 196).

| Test | Scenario | Result | Database response |
|---|---|---|---|
| ECT-01 | Stock depletion on sale | PASS | INSUFFICIENT_STOCK: product 1 has 2 in stock, 999 requested |
| ECT-02 | Excessive item return | PASS | EXCESSIVE_RETURN: 0 of 1 units already returned, 2 more requested |
| ECT-03 | Discrepant vendor delivery | PASS | stock 19 -> 20, line still open (9 left); over-receipt: OVER_RECEIPT: 9 units remain on this line, 15 received |
| ECT-04 | Over-redeeming loyalty points | PASS | new row for relation "loyalty_account" violates check constraint "loyalty_account_points_balance_check" |
| ECT-05 | Cross-branch inventory conflict | PASS | CROSS_BRANCH: product 4 is not sold at store 4 |
| ECT-06 | Cancellation during active transit | PASS | ORDER_ALREADY_DELIVERED: cancel is only possible while PENDING; use a return instead |
| ECT-07 | Failure mid-checkout | PASS | rolled back (CROSS_BRANCH: product 13 is not sold at store 2); sales 196 -> 196, stock 19 -> 19 |
| 3.7.4 | Anonymous web order | PASS | ANONYMOUS_WEB_ORDER: online orders require a registered customer |
| 3.7.4 | Invalid role access (cashier, other store) | PASS | FORBIDDEN: cashiers sell only at their own store |
| 3.7.4 | Invalid role access (customer, purchasing) | PASS | FORBIDDEN: store managers receive purchase orders |
| VALID | In-store sale with loyalty discount | PASS | total 12130.55, discount 638.45, stock 19 -> 18, points 1240 -> 1361 |
| VALID | Return with restock | PASS | refund 51929.00 (paid 51929.00), stock 2 -> 3 |
| 3.5.5 | Replenishment creates no duplicate order | PASS | 1st call (True, 16530), 2nd call (False, None) |

**13 / 13 passed.**
