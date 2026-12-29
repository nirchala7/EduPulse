"""
EduPulse Input Validation & Auth Helpers
Centralizes payload validation, serialization, and session guards.
"""

import re
from datetime import datetime, date
from decimal import Decimal
from functools import wraps
from flask import jsonify, session

EMAIL_REGEX = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def is_valid_email(email: str) -> bool:
    """Validate basic institutional email format."""
    if not isinstance(email, str):
        return False
    return bool(EMAIL_REGEX.match(email.strip()))


def validate_required_fields(data: dict, required_fields: list[str]) -> list[str]:
    """Return a list of missing or blank required fields from a JSON payload."""
    if not isinstance(data, dict):
        return list(required_fields)
    missing = []
    for field in required_fields:
        val = data.get(field)
        if val is None or (isinstance(val, str) and not val.strip()):
            missing.append(field)
    return missing


def validate_percentage(value, field_name: str, default=None):
    """
    Validate a numeric score in [0, 100].
    Returns (float_value, error_message).
    """
    if value is None:
        if default is not None:
            return float(default), None
        return None, f"{field_name} is required."
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None, f"{field_name} must be a valid number."
    if num < 0 or num > 100:
        return None, f"{field_name} must be between 0 and 100."
    return round(num, 2), None


def serialize_row(row: dict) -> dict:
    """Convert MySQL Decimal/datetime values into JSON-serializable primitives."""
    if row is None:
        return None
    out = {}
    for key, val in row.items():
        if isinstance(val, Decimal):
            out[key] = float(val)
        elif isinstance(val, (datetime, date)):
            out[key] = val.isoformat()
        else:
            out[key] = val
    return out


def serialize_rows(rows: list[dict]) -> list[dict]:
    """Serialize a list of MySQL dictionary rows."""
    return [serialize_row(r) for r in rows]


def login_required(fn):
    """
    Route decorator enforcing an authenticated teacher session.
    Checks Flask's signed session cookie for 'teacher_id'.
    """

    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not session.get("teacher_id") or session.get("user_type") == "student":
            return jsonify({
                "error": "Authentication required",
                "message": "Please sign in with a valid teacher account."
            }), 401
        return fn(*args, **kwargs)

    return wrapper


def student_login_required(fn):
    """
    Route decorator enforcing an authenticated student session.
    Checks Flask's signed session cookie for 'student_id' and user_type == 'student'.
    """

    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not session.get("student_id") or session.get("user_type") != "student":
            return jsonify({
                "error": "Student authentication required",
                "message": "Please sign in with your student account."
            }), 401
        return fn(*args, **kwargs)

    return wrapper
