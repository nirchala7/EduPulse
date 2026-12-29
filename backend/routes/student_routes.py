"""
Student Management Routes Blueprint
Provides CRUD and search REST APIs for the students table.
"""

from flask import Blueprint, jsonify, request
from mysql.connector import Error as MySQLError, IntegrityError

from db import get_db_cursor
from utils.validators import (
    is_valid_email,
    login_required,
    serialize_row,
    serialize_rows,
    validate_percentage,
    validate_required_fields,
)

student_bp = Blueprint("students", __name__, url_prefix="/api/students")

ALLOWED_COHORTS = {"Freshman", "Sophomore", "Junior", "Senior", "Graduate"}
ALLOWED_STANDINGS = {"High", "Moderate", "At Risk"}


@student_bp.route("", methods=["GET"])
@login_required
def list_students():
    """
    Retrieve all students with optional filtering by search query (q),
    classroom_id, cohort, or standing.
    """
    query_text = (request.args.get("q") or "").strip()
    classroom_id = request.args.get("classroom_id", type=int)
    cohort = (request.args.get("cohort") or "").strip()
    standing = (request.args.get("standing") or "").strip()

    sql = """
        SELECT
            s.id,
            s.student_code,
            s.full_name,
            s.email,
            s.cohort,
            s.classroom_id,
            c.course_code,
            c.course_name,
            s.seat_label,
            s.attendance_rate,
            s.standing,
            s.created_at,
            s.updated_at
        FROM students s
        LEFT JOIN classrooms c ON s.classroom_id = c.id
        WHERE 1=1
    """
    params = []

    if query_text:
        like_val = f"%{query_text}%"
        sql += " AND (s.full_name LIKE %s OR s.email LIKE %s OR s.student_code LIKE %s OR c.course_code LIKE %s)"
        params.extend([like_val, like_val, like_val, like_val])

    if classroom_id is not None:
        sql += " AND s.classroom_id = %s"
        params.append(classroom_id)

    if cohort:
        sql += " AND s.cohort = %s"
        params.append(cohort)

    if standing:
        sql += " AND s.standing = %s"
        params.append(standing)

    sql += " ORDER BY s.id DESC"

    try:
        with get_db_cursor() as cursor:
            cursor.execute(sql, tuple(params))
            rows = serialize_rows(cursor.fetchall())

        return jsonify({"count": len(rows), "students": rows}), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to retrieve students.",
            "detail": str(exc),
        }), 500


@student_bp.route("/search", methods=["GET"])
@login_required
def search_students():
    """Dedicated search endpoint matching name, email, student_code, or course_code."""
    query_text = (request.args.get("q") or "").strip()
    if not query_text:
        return jsonify({
            "error": "Validation error",
            "message": "Query parameter 'q' is required for search."
        }), 400

    like_val = f"%{query_text}%"
    try:
        with get_db_cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    s.id,
                    s.student_code,
                    s.full_name,
                    s.email,
                    s.cohort,
                    s.classroom_id,
                    c.course_code,
                    c.course_name,
                    s.seat_label,
                    s.attendance_rate,
                    s.standing,
                    s.created_at,
                    s.updated_at
                FROM students s
                LEFT JOIN classrooms c ON s.classroom_id = c.id
                WHERE s.full_name LIKE %s
                   OR s.email LIKE %s
                   OR s.student_code LIKE %s
                   OR c.course_code LIKE %s
                ORDER BY s.full_name ASC
                """,
                (like_val, like_val, like_val, like_val),
            )
            rows = serialize_rows(cursor.fetchall())

        return jsonify({"query": query_text, "count": len(rows), "students": rows}), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to search students.",
            "detail": str(exc),
        }), 500


@student_bp.route("/<int:student_id>", methods=["GET"])
@login_required
def get_student(student_id: int):
    """Retrieve a single student record by primary key."""
    try:
        with get_db_cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    s.id,
                    s.student_code,
                    s.full_name,
                    s.email,
                    s.cohort,
                    s.classroom_id,
                    c.course_code,
                    c.course_name,
                    s.seat_label,
                    s.attendance_rate,
                    s.standing,
                    s.created_at,
                    s.updated_at
                FROM students s
                LEFT JOIN classrooms c ON s.classroom_id = c.id
                WHERE s.id = %s
                """,
                (student_id,),
            )
            student = cursor.fetchone()

        if not student:
            return jsonify({"error": "Not found", "message": "Student not found."}), 404

        return jsonify({"student": serialize_row(student)}), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to fetch student details.",
            "detail": str(exc),
        }), 500


@student_bp.route("", methods=["POST"])
@login_required
def add_student():
    """Add a new student to the database."""
    data = request.get_json(silent=True) or {}
    missing = validate_required_fields(data, ["student_code", "full_name", "email"])
    if missing:
        return jsonify({
            "error": "Validation error",
            "message": f"Missing required fields: {', '.join(missing)}"
        }), 400

    student_code = data["student_code"].strip().upper()
    full_name = data["full_name"].strip()
    email = data["email"].strip().lower()
    cohort = (data.get("cohort") or "Freshman").strip()
    standing = (data.get("standing") or "High").strip()
    seat_label = (data.get("seat_label") or "").strip() or None
    classroom_id = data.get("classroom_id")

    if not is_valid_email(email):
        return jsonify({"error": "Validation error", "message": "Invalid student email format."}), 400
    if cohort not in ALLOWED_COHORTS:
        return jsonify({"error": "Validation error", "message": f"Cohort must be one of: {', '.join(sorted(ALLOWED_COHORTS))}."}), 400
    if standing not in ALLOWED_STANDINGS:
        return jsonify({"error": "Validation error", "message": f"Standing must be one of: {', '.join(sorted(ALLOWED_STANDINGS))}."}), 400

    attendance_rate, err = validate_percentage(data.get("attendance_rate"), "attendance_rate", default=100.0)
    if err:
        return jsonify({"error": "Validation error", "message": err}), 400

    try:
        with get_db_cursor(commit=True) as cursor:
            if classroom_id is not None:
                cursor.execute(
                    """
                    SELECT c.id, c.capacity, COUNT(s.id) AS enrolled_count
                    FROM classrooms c
                    LEFT JOIN students s ON s.classroom_id = c.id
                    WHERE c.id = %s
                    GROUP BY c.id, c.capacity
                    """,
                    (classroom_id,),
                )
                room = cursor.fetchone()
                if not room:
                    return jsonify({"error": "Validation error", "message": "Referenced classroom_id does not exist."}), 400
                if room["enrolled_count"] >= room["capacity"]:
                    return jsonify({
                        "error": "Classroom full",
                        "message": f"Classroom has reached its maximum capacity of {room['capacity']} students."
                    }), 400

            cursor.execute(
                """
                INSERT INTO students
                    (student_code, full_name, email, cohort, classroom_id, seat_label, attendance_rate, standing)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (student_code, full_name, email, cohort, classroom_id, seat_label, attendance_rate, standing),
            )
            new_id = cursor.lastrowid
            cursor.execute("SELECT * FROM students WHERE id = %s", (new_id,))
            student = serialize_row(cursor.fetchone())
            if student:
                student.pop("password_hash", None)

        return jsonify({"message": "Student added successfully.", "student": student}), 201

    except IntegrityError:
        return jsonify({
            "error": "Duplicate student",
            "message": "A student with this student_code or email already exists."
        }), 409
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to add student.",
            "detail": str(exc),
        }), 500


@student_bp.route("/<int:student_id>", methods=["PUT", "PATCH"])
@login_required
def update_student(student_id: int):
    """Update one or more fields on an existing student record."""
    data = request.get_json(silent=True) or {}
    if not data:
        return jsonify({"error": "Validation error", "message": "Request body cannot be empty."}), 400

    updates = []
    params = []

    if "student_code" in data:
        val = str(data["student_code"]).strip().upper()
        if not val:
            return jsonify({"error": "Validation error", "message": "student_code cannot be empty."}), 400
        updates.append("student_code = %s")
        params.append(val)

    if "full_name" in data:
        val = str(data["full_name"]).strip()
        if len(val) < 2:
            return jsonify({"error": "Validation error", "message": "full_name must be at least 2 characters."}), 400
        updates.append("full_name = %s")
        params.append(val)

    if "email" in data:
        val = str(data["email"]).strip().lower()
        if not is_valid_email(val):
            return jsonify({"error": "Validation error", "message": "Invalid email format."}), 400
        updates.append("email = %s")
        params.append(val)

    if "cohort" in data:
        val = str(data["cohort"]).strip()
        if val not in ALLOWED_COHORTS:
            return jsonify({"error": "Validation error", "message": f"Invalid cohort value: {val}."}), 400
        updates.append("cohort = %s")
        params.append(val)

    if "standing" in data:
        val = str(data["standing"]).strip()
        if val not in ALLOWED_STANDINGS:
            return jsonify({"error": "Validation error", "message": f"Invalid standing value: {val}."}), 400
        updates.append("standing = %s")
        params.append(val)

    if "attendance_rate" in data:
        rate, err = validate_percentage(data["attendance_rate"], "attendance_rate")
        if err:
            return jsonify({"error": "Validation error", "message": err}), 400
        updates.append("attendance_rate = %s")
        params.append(rate)

    if "seat_label" in data:
        updates.append("seat_label = %s")
        params.append((data["seat_label"] or "").strip() or None)

    if "classroom_id" in data:
        updates.append("classroom_id = %s")
        params.append(data["classroom_id"])

    if not updates:
        return jsonify({"error": "Validation error", "message": "No valid updatable fields provided."}), 400

    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute("SELECT id FROM students WHERE id = %s", (student_id,))
            if not cursor.fetchone():
                return jsonify({"error": "Not found", "message": "Student not found."}), 404

            if data.get("classroom_id") is not None:
                cursor.execute("SELECT id FROM classrooms WHERE id = %s", (data["classroom_id"],))
                if not cursor.fetchone():
                    return jsonify({"error": "Validation error", "message": "Referenced classroom_id does not exist."}), 400

            params.append(student_id)
            cursor.execute(f"UPDATE students SET {', '.join(updates)} WHERE id = %s", tuple(params))

            cursor.execute("SELECT * FROM students WHERE id = %s", (student_id,))
            updated = serialize_row(cursor.fetchone())
            if updated:
                updated.pop("password_hash", None)

        return jsonify({"message": "Student updated successfully.", "student": updated}), 200

    except IntegrityError:
        return jsonify({
            "error": "Duplicate student",
            "message": "Another student already uses that student_code or email."
        }), 409
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to update student.",
            "detail": str(exc),
        }), 500


@student_bp.route("/<int:student_id>", methods=["DELETE"])
@login_required
def delete_student(student_id: int):
    """Delete a student record by primary key."""
    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute("DELETE FROM students WHERE id = %s", (student_id,))
            if cursor.rowcount == 0:
                return jsonify({"error": "Not found", "message": "Student not found."}), 404

        return jsonify({"message": "Student deleted successfully.", "deleted_id": student_id}), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to delete student.",
            "detail": str(exc),
        }), 500
