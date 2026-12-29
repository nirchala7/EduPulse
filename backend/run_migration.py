"""
Idempotent Migration Runner for EduPulse Migration 001
Safely adds students.password_hash (if missing) and creates polls,
poll_options, and poll_responses tables without modifying existing records.
"""

import os
import sys

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from db import get_db_cursor


def run_migration():
    sql_path = os.path.join(BASE_DIR, "migrations", "001_student_portal_and_polls.sql")
    with open(sql_path, "r", encoding="utf-8") as f:
        raw_sql = f.read()

    with get_db_cursor(commit=True) as cursor:
        # 1. Add password_hash to students if not already present
        cursor.execute(
            """
            SELECT COUNT(*) AS cnt
            FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'students'
              AND COLUMN_NAME = 'password_hash'
            """
        )
        if cursor.fetchone()["cnt"] == 0:
            cursor.execute(
                "ALTER TABLE students ADD COLUMN password_hash VARCHAR(255) NULL DEFAULT NULL AFTER email"
            )
            print("Added column students.password_hash")
        else:
            print("Column students.password_hash already exists")

        # 2. Execute CREATE TABLE statements
        statements = [stmt.strip() for stmt in raw_sql.split(";") if stmt.strip()]
        for stmt in statements:
            lines = [ln for ln in stmt.splitlines() if ln.strip() and not ln.strip().startswith("--")]
            cleaned = "\n".join(lines).strip()
            if not cleaned or cleaned.upper().startswith("USE "):
                continue
            cursor.execute(cleaned)

    print("Migration 001 applied successfully.")


if __name__ == "__main__":
    run_migration()
