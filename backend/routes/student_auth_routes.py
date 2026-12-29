"""
Student Portal Authentication Routes Blueprint
Handles existing student account activation, login, password hashing,
session isolation, and logout. Never creates duplicate student records.
"""

from flask import Blueprint, jsonify, request, session
from mysql.connector import Error as MySQLError
from werkzeug.security import check_password_hash, generate_password_hash

from db import get_db_cursor
from utils.validators import (
    is_valid_email,
    serialize_row,
    student_login_required,
    validate_required_fields,
)

student_auth_bp = Blueprint("student_auth", __name__, url_prefix="/api/student/auth")

STUDENT_PUBLIC_FIELDS = """
    s.id,
    s.student_code,
    s.full_name,
    s.email,
    s.cohort,
    s.classroom_id,
    s.seat_label,
    s.attendance_rate,
    s.standing,
    c.course_code,
    c.course_name,
    c.department,
    c.building,
    c.room_number,
    c.modality,
    c.schedule_label,
    t.full_name AS teacher_name
"""


@student_auth_bp.route("/activate", methods=["POST"])
def activate_student_account():
    """
    Activate portal login for an EXISTING student record in MySQL by matching
    student_code + email and setting a salted Werkzeug password_hash.
    Does not create duplicate student rows.
    """
    data = request.get_json(silent=True) or {}
    missing = validate_required_fields(data, ["student_code", "email", "password"])
    if missing:
        return jsonify({
            "error": "Validation error",
            "message": f"Missing required fields: {', '.join(missing)}"
        }), 400

    student_code = data["student_code"].strip().upper()
    email = data["email"].strip().lower()
    password = str(data["password"])

    if not is_valid_email(email):
        return jsonify({"error": "Validation error", "message": "Please enter a valid email address."}), 400
    if len(password) < 8:
        return jsonify({"error": "Validation error", "message": "Password must be at least 8 characters."}), 400

    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute(
                """
                SELECT id, student_code, full_name, email, password_hash
                FROM students
                WHERE UPPER(student_code) = %s AND LOWER(email) = %s
                """,
                (student_code, email),
            )
            student = cursor.fetchone()

            if not student:
                return jsonify({
                    "error": "Student record not found",
                    "message": "No existing student record matches that Student ID and Email. Ask your instructor to add you to the roster."
                }), 404

            if student["password_hash"]:
                return jsonify({
                    "error": "Already activated",
                    "message": "This student account is already activated. Please sign in."
                }), 409

            pw_hash = generate_password_hash(password)
            cursor.execute(
                "UPDATE students SET password_hash = %s WHERE id = %s",
                (pw_hash, student["id"]),
            )

        return jsonify({
            "message": "Student account activated successfully. You can now sign in.",
            "student_code": student["student_code"],
            "email": student["email"],
        }), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Unable to activate student account.",
            "detail": str(exc),
        }), 500


@student_auth_bp.route("/login", methods=["POST"])
def login_student():
    """
    Authenticate a student by email (or student_code) + password.
    Establishes a student-scoped Flask session cookie.
    """
    data = request.get_json(silent=True) or {}
    identifier = (data.get("identifier") or data.get("email") or data.get("student_code") or "").strip()
    password = str(data.get("password") or "")
    remember_me = bool(data.get("remember_me", False))

    if not identifier or not password:
        return jsonify({
            "error": "Validation error",
            "message": "Student email (or Student ID) and password are required."
        }), 400

    try:
        with get_db_cursor() as cursor:
            cursor.execute(
                f"""
                SELECT
                    {STUDENT_PUBLIC_FIELDS},
                    s.password_hash
                FROM students s
                LEFT JOIN classrooms c ON s.classroom_id = c.id
                LEFT JOIN teachers t ON c.teacher_id = t.id
                WHERE LOWER(s.email) = %s OR UPPER(s.student_code) = %s
                """,
                (identifier.lower(), identifier.upper()),
            )
            student = cursor.fetchone()

        if not student:
            return jsonify({
                "error": "Invalid credentials",
                "message": "Incorrect student email/ID or password."
            }), 401

        if not student.get("password_hash"):
            return jsonify({
                "error": "Account not activated",
                "message": "Your student portal password is not set yet. Use 'Activate Student Account' with your Student ID and Email."
            }), 403

        if not check_password_hash(student["password_hash"], password):
            return jsonify({
                "error": "Invalid credentials",
                "message": "Incorrect student email/ID or password."
            }), 401

        session.clear()
        session["user_type"] = "student"
        session["student_id"] = student["id"]
        session["student_code"] = student["student_code"]
        session["student_email"] = student["email"]
        session.permanent = remember_me

        student.pop("password_hash", None)

        return jsonify({
            "message": "Student login successful.",
            "student": serialize_row(student),
        }), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Unable to verify student credentials.",
            "detail": str(exc),
        }), 500


@student_auth_bp.route("/logout", methods=["POST"])
def logout_student():
    """Clear the authenticated student session."""
    session.clear()
    return jsonify({"message": "Student logged out successfully."}), 200


@student_auth_bp.route("/me", methods=["GET"])
@student_login_required
def get_current_student():
    """Return ONLY the authenticated student's own profile and assigned classroom."""
    student_id = session.get("student_id")
    try:
        with get_db_cursor() as cursor:
            cursor.execute(
                f"""
                SELECT {STUDENT_PUBLIC_FIELDS}
                FROM students s
                LEFT JOIN classrooms c ON s.classroom_id = c.id
                LEFT JOIN teachers t ON c.teacher_id = t.id
                WHERE s.id = %s
                """,
                (student_id,),
            )
            student = cursor.fetchone()

        if not student:
            session.clear()
            return jsonify({"authenticated": False, "student": None}), 401

        return jsonify({
            "authenticated": True,
            "student": serialize_row(student),
        }), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Unable to load student profile.",
            "detail": str(exc),
        }), 500
