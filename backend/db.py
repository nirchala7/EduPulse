"""
EduPulse MySQL Database Connection Layer
Provides connection pooling and a context manager for safe parameterized queries.
"""

from contextlib import contextmanager
import mysql.connector
from mysql.connector import pooling, Error as MySQLError
from config import Config

_connection_pool = None


def init_db_pool():
    """Initialize a MySQL connection pool using credentials from Config."""
    global _connection_pool
    if _connection_pool is None:
        _connection_pool = pooling.MySQLConnectionPool(
            pool_name="edupulse_pool",
            pool_size=Config.DB_POOL_SIZE,
            pool_reset_session=True,
            host=Config.DB_HOST,
            port=Config.DB_PORT,
            user=Config.DB_USER,
            password=Config.DB_PASSWORD,
            database=Config.DB_NAME,
            autocommit=False,
        )
    return _connection_pool


def get_db_connection():
    """Borrow a MySQL connection from the pool (initializing the pool if needed)."""
    pool = init_db_pool()
    return pool.get_connection()


@contextmanager
def get_db_cursor(commit=False):
    """
    Context manager yielding a MySQL dictionary cursor.
    Commits on clean exit when commit=True, rolls back on exceptions,
    and always returns the connection back to the pool.
    """
    conn = None
    cursor = None
    try:
        conn = get_db_connection()
        cursor = conn.cursor(dictionary=True)
        yield cursor
        if commit:
            conn.commit()
    except MySQLError:
        if conn is not None:
            conn.rollback()
        raise
    except Exception:
        if conn is not None:
            conn.rollback()
        raise
    finally:
        if cursor is not None:
            cursor.close()
        if conn is not None:
            conn.close()


def check_db_health():
    """Verify database connectivity by executing a lightweight SELECT 1 query."""
    try:
        with get_db_cursor() as cursor:
            cursor.execute("SELECT 1 AS ok")
            row = cursor.fetchone()
            return bool(row and row.get("ok") == 1)
    except MySQLError:
        return False
