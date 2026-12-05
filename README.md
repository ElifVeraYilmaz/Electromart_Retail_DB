
## Python test and measurement layer (report 3.8, 3.9)

```
py -m venv .venv
.venv\Scripts\pip install psycopg2-binary python-dotenv
copy .env.example .env      (fill in the Supabase session pooler connection string)
.venv\Scripts\python src\main.py ect         # ECT-01..07 and 3.7.4 scenarios -> results/ect_results.md
.venv\Scripts\python src\main.py benchmark   # size and query time with/without indexes -> results/benchmark_results.md
```
Both scripts roll back every change, so the live data is not modified.
