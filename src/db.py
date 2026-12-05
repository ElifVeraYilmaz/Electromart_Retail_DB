"""Database connection for the test and measurement scripts (report sections 3.7.4, 3.8, 3.9).

The connection string is read from DATABASE_URL in the project's .env file (never committed).
Every script works inside transactions that are rolled back, so the demo data stays unchanged.
"""
import os
import sys
from pathlib import Path

import psycopg2
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent
RESULTS_DIR = PROJECT_ROOT / "results"

load_dotenv(PROJECT_ROOT / ".env")


def connect():
    """Opens a connection with autocommit off, so every change can be rolled back."""
    url = os.getenv("DATABASE_URL")
    if not url or "[YOUR-PASSWORD]" in url:
        sys.exit("DATABASE_URL is missing. Copy .env.example to .env and fill in the Supabase connection string.")
    conn = psycopg2.connect(url, connect_timeout=15, application_name="electromart-tests")
    conn.autocommit = False
    return conn


def write_result(name, text):
    """Saves a report file under results/ and returns its path."""
    RESULTS_DIR.mkdir(exist_ok=True)
    path = RESULTS_DIR / name
    path.write_text(text, encoding="utf-8")
    return path
