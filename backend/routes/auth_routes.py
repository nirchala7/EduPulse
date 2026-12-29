"""
Authentication Routes Blueprint
Handles teacher registration, login, Werkzeug password hashing, and session logout.
"""

from flask import Blueprint, jsonify, request, session
from mysql.connector import Error as MySQLError, IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from db import get_db_cursor
from utils.validators import (
    is_valid_email,
    serialize_row,
    validate_required_fields,
)

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")


@auth_bp.route("/register", methods=["POST"])
def register_teacher():
    """
    Register a new teacher account.
    Hashes password with Werkzeug PBKDF2/scrypt before storing in MySQL.
    """
    data = request.get_json(silent=True) or {}
    missing = validate_required_fields(
        data, ["full_name", "email", "institution_name", "password"]
    )
    if missing:
        return jsonify({
            "error": "Validation error",
            "message": f"Missing required fields: {', '.join(missing)}"
        }), 400

    full_name = data["full_name"].strip()
    email = data["email"].strip().lower()
    institution_name = data["institution_name"].strip()
    password = str(data["password"])
    role = (data.get("role") or "Instructor").strip()

    if len(full_name) < 2:
        return jsonify({"error": "Validation error", "message": "Full name must be at least 2 characters."}), 400
    if not is_valid_email(email):
        return jsonify({"error": "Validation error", "message": "Please provide a valid institutional email."}), 400
    if len(institution_name) < 2:
        return jsonify({"error": "Validation error", "message": "Institution name must be at least 2 characters."}), 400
    if len(password) < 8:
        return jsonify({"error": "Validation error", "message": "Password must be at least 8 characters."}), 400

    # Never store plain-text passwords; generate salted Werkzeug hash
    password_hash = generate_password_hash(password)

    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute(
                """
                INSERT INTO teachers (full_name, email, institution_name, password_hash, role)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (full_name, email, institution_name, password_hash, role),
            )
            teacher_id = cursor.lastrowid

            cursor.execute(
                """
                SELECT id, full_name, email, institution_name, role, created_at
                FROM teachers
                WHERE id = %s
                """,
                (teacher_id,),
            )
            teacher = serialize_row(cursor.fetchone())

        return jsonify({
            "message": "Teacher account registered successfully.",
            "teacher": teacher,
        }), 201

    except IntegrityError:
        return jsonify({
            "error": "Duplicate account",
            "message": "An account with this institutional email already exists."
        }), 409
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Unable to register teacher account.",
            "detail": str(exc),
        }), 500


@auth_bp.route("/login", methods=["POST"])
def login_teacher():
    """
    Authenticate a teacher using email and password hash verification,
    then establish a signed Flask session cookie.
    """
    data = request.get_json(silent=True) or {}
    missing = validate_required_fields(data, ["email", "password"])
    if missing:
        return jsonify({
            "error": "Validation error",
            "message": f"Missing required fields: {', '.join(missing)}"
        }), 400

    email = data["email"].strip().lower()
    password = str(data["password"])
    remember_me = bool(data.get("remember_me", False))

    if not is_valid_email(email):
        return jsonify({"error": "Validation error", "message": "Invalid email format."}), 400

    try:
        with get_db_cursor() as cursor:
            cursor.execute(
                """
                SELECT id, full_name, email, institution_name, password_hash, role, created_at
                FROM teachers
                WHERE email = %s
                """,
                (email,),
            )
            teacher = cursor.fetchone()

        if not teacher or not check_password_hash(teacher["password_hash"], password):
            return jsonify({
                "error": "Invalid credentials",
                "message": "Incorrect email or password."
            }), 401

        # Store non-sensitive identity keys inside signed server-side session
        session.clear()
        session["teacher_id"] = teacher["id"]
        session["teacher_email"] = teacher["email"]
        session["teacher_name"] = teacher["full_name"]
        session.permanent = remember_me

        teacher.pop("password_hash", None)

        return jsonify({
            "message": "Login successful.",
            "teacher": serialize_row(teacher),
        }), 200

    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Unable to verify credentials.",
            "detail": str(exc),
        }), 500


@auth_bp.route("/logout", methods=["POST"])
def logout_teacher():
    """Clear the authenticated teacher session."""
    session.clear()
    return jsonify({"message": "Logged out successfully."}), 200


@auth_bp.route("/me", methods=["GET"])
def get_current_teacher():
    """Return the currently signed-in teacher profile based on session state."""
    teacher_id = session.get("teacher_id")
    if not teacher_id:
        return jsonify({"authenticated": False, "teacher": None}), 401

    try:
        with get_db_cursor() as cursor:
            cursor.execute(
                """
                SELECT id, full_name, email, institution_name, role, created_at
                FROM teachers
                WHERE id = %s
                """,
                (teacher_id,),
            )
            teacher = cursor.fetchone()

        if not teacher:
            session.clear()
            return jsonify({"authenticated": False, "teacher": None}), 401

        return jsonify({
            "authenticated": True,
            "teacher": serialize_row(teacher),
        }), 200

    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Unable to load session profile.",
            "detail": str(exc),
        }), 500
