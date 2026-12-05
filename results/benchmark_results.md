# Database size and query performance (report 3.8, 3.13)

Run: 2026-12-05 03:44, Supabase PostgreSQL, 7 runs per query (median of EXPLAIN ANALYZE execution time). Synthetic rows were added inside a transaction and rolled back; total run time 78 s.

## 3.8.1 Database size

| Extra sales | SALE rows | SALE_ITEM rows | PRODUCT rows | ONLINE_ORDER rows | PO items | Database size | 3.13.1 index size |
|---|---|---|---|---|---|---|---|
| 10,000 | 10,196 | 15,260 | 514 | 2,569 | 596 | 87.0 MB | 41.1 MB |
| 50,000 | 50,196 | 75,221 | 2,514 | 12,569 | 2,596 | 95.0 MB | 41.6 MB |
| 200,000 | 200,196 | 300,220 | 10,014 | 50,069 | 10,096 | 169.4 MB | 67.0 MB |

## 3.8.2 Query processing time, with and without the 3.13.1 indexes

### 10,196 sales

| Query | Section | With indexes (ms) | Plan | Without (ms) | Plan | Speed-up |
|---|---|---|---|---|---|---|
| Q1 Product lookup by barcode (POS scan) | 3.8.2 | 0.039 | Index Scan | 0.039 | Index Scan | 1.0× |
| Q2 Stock check for one product in one store | 3.8.2 | 0.037 | Index Scan | 0.037 | Index Scan | 1.0× |
| Q3 Customer purchase history, newest first | 3.8.2 / 3.13 | 0.094 | Index Scan | 1.443 | Seq Scan | 15.4× |
| Q4 Branch sales report for one week | 3.8.2 / 3.13 | 0.129 | Bitmap Heap Scan, Bitmap Index Scan | 1.566 | Seq Scan | 12.1× |
| Q5 Receipt reconstruction for one sale | 3.13 | 0.051 | Index Scan | 1.948 | Index Scan, Seq Scan | 38.2× |
| Q6 Low stock check (3.12.2 A) | 3.12.2 A | 0.381 | Bitmap Heap Scan, Bitmap Index Scan, Seq Scan | 0.519 | Seq Scan | 1.4× |
| Q7 Incoming stock for replenishment (3.5 step 3) | 3.5 / 3.13 | 0.043 | Index Scan | 0.105 | Index Scan, Seq Scan | 2.4× |
| Q8 Active online deliveries | 3.13 | 0.316 | Index Only Scan | 0.562 | Seq Scan | 1.8× |
| Q9 Storefront keyword search (ILIKE) | 3.13 | 0.247 | Seq Scan | 0.259 | Seq Scan | 1.0× |
| Q10 Market basket: products bought with product 1 | 3.12 / 3.8 | 0.237 | Index Scan | 5.261 | Seq Scan | 22.2× |

### 50,196 sales

| Query | Section | With indexes (ms) | Plan | Without (ms) | Plan | Speed-up |
|---|---|---|---|---|---|---|
| Q1 Product lookup by barcode (POS scan) | 3.8.2 | 0.041 | Index Scan | 0.040 | Index Scan | 1.0× |
| Q2 Stock check for one product in one store | 3.8.2 | 0.037 | Index Scan | 0.037 | Index Scan | 1.0× |
| Q3 Customer purchase history, newest first | 3.8.2 / 3.13 | 0.106 | Index Scan | 6.970 | Seq Scan | 65.8× |
| Q4 Branch sales report for one week | 3.8.2 / 3.13 | 0.415 | Bitmap Heap Scan, Bitmap Index Scan | 7.761 | Seq Scan | 18.7× |
| Q5 Receipt reconstruction for one sale | 3.13 | 0.050 | Index Scan | 6.722 | Index Scan, Seq Scan | 134.4× |
| Q6 Low stock check (3.12.2 A) | 3.12.2 A | 1.392 | Bitmap Heap Scan, Bitmap Index Scan, Seq Scan | 1.818 | Index Scan, Seq Scan | 1.3× |
| Q7 Incoming stock for replenishment (3.5 step 3) | 3.5 / 3.13 | 0.052 | Index Scan | 0.150 | Index Scan | 2.9× |
| Q8 Active online deliveries | 3.13 | 1.473 | Index Only Scan | 2.528 | Seq Scan | 1.7× |
| Q9 Storefront keyword search (ILIKE) | 3.13 | 0.276 | Seq Scan | 0.262 | Seq Scan | 0.9× |
| Q10 Market basket: products bought with product 1 | 3.12 / 3.8 | 0.244 | Index Scan | 20.640 | Seq Scan | 84.6× |

### 200,196 sales

| Query | Section | With indexes (ms) | Plan | Without (ms) | Plan | Speed-up |
|---|---|---|---|---|---|---|
| Q1 Product lookup by barcode (POS scan) | 3.8.2 | 0.040 | Index Scan | 0.041 | Index Scan | 1.0× |
| Q2 Stock check for one product in one store | 3.8.2 | 0.038 | Index Scan | 0.038 | Index Scan | 1.0× |
| Q3 Customer purchase history, newest first | 3.8.2 / 3.13 | 0.121 | Index Scan | 21.782 | Seq Scan | 180.0× |
| Q4 Branch sales report for one week | 3.8.2 / 3.13 | 1.227 | Index Scan | 23.021 | Seq Scan | 18.8× |
| Q5 Receipt reconstruction for one sale | 3.13 | 0.050 | Index Scan | 20.411 | Index Scan, Seq Scan | 408.2× |
| Q6 Low stock check (3.12.2 A) | 3.12.2 A | 5.936 | Bitmap Heap Scan, Bitmap Index Scan, Seq Scan | 6.815 | Index Scan, Seq Scan | 1.1× |
| Q7 Incoming stock for replenishment (3.5 step 3) | 3.5 / 3.13 | 0.045 | Index Scan | 0.470 | Index Scan | 10.4× |
| Q8 Active online deliveries | 3.13 | 5.312 | Index Only Scan | 10.002 | Seq Scan | 1.9× |
| Q9 Storefront keyword search (ILIKE) | 3.13 | 0.365 | Seq Scan | 0.374 | Seq Scan | 1.0× |
| Q10 Market basket: products bought with product 1 | 3.12 / 3.8 | 0.297 | Index Scan | 49.711 | Seq Scan | 167.4× |

Q1 (barcode) and Q2 (stock check) use the implicit UNIQUE / primary key indexes, which are not dropped, so they stay fast in both runs; they show the O(log n) lookups described in 3.13.
