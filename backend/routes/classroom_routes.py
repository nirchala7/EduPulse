"""
Classroom & Monitoring Session Routes Blueprint
Manages classrooms and classroom monitoring session lifecycle (create, start, stop, history).
"""

from flask import Blueprint, jsonify, request, session
from mysql.connector import Error as MySQLError, IntegrityError

from db import get_db_cursor
from utils.validators import (
    login_required,
    serialize_row,
    serialize_rows,
    validate_required_fields,
)

classroom_bp = Blueprint("classroom", __name__, url_prefix="/api")


@classroom_bp.route("/classrooms", methods=["GET"])
@login_required
def list_classrooms():
    """Retrieve all configured classrooms with enrolled student count and active session info."""
    try:
        with get_db_cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    c.id,
                    c.course_code,
                    c.course_name,
                    c.department,
                    c.building,
                    c.room_number,
                    c.capacity,
                    c.modality,
                    c.schedule_label,
                    c.teacher_id,
                    t.full_name AS teacher_name,
                    COUNT(DISTINCT s.id) AS enrolled_count,
                    GREATEST(0, CAST(c.capacity AS SIGNED) - COUNT(DISTINCT s.id)) AS available_seats,
                    (
                        SELECT ms.id
                        FROM monitoring_sessions ms
                        WHERE ms.classroom_id = c.id AND ms.status = 'active'
                        ORDER BY ms.started_at DESC
                        LIMIT 1
                    ) AS active_session_id,
                    c.created_at,
                    c.updated_at
                FROM classrooms c
                LEFT JOIN teachers t ON c.teacher_id = t.id
                LEFT JOIN students s ON s.classroom_id = c.id
                GROUP BY
                    c.id, c.course_code, c.course_name, c.department, c.building,
                    c.room_number, c.capacity, c.modality, c.schedule_label,
                    c.teacher_id, t.full_name, c.created_at, c.updated_at
                ORDER BY c.course_code ASC
                """
            )
            rows = serialize_rows(cursor.fetchall())

        return jsonify({"count": len(rows), "classrooms": rows}), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to load classrooms.",
            "detail": str(exc),
        }), 500


@classroom_bp.route("/classrooms/<int:classroom_id>", methods=["GET"])
@login_required
def get_classroom(classroom_id: int):
    """Retrieve a single classroom with enrolled students and recent sessions."""
    try:
        with get_db_cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    c.*,
                    t.full_name AS teacher_name,
                    COUNT(DISTINCT s.id) AS enrolled_count,
                    GREATEST(0, CAST(c.capacity AS SIGNED) - COUNT(DISTINCT s.id)) AS available_seats
                FROM classrooms c
                LEFT JOIN teachers t ON c.teacher_id = t.id
                LEFT JOIN students s ON s.classroom_id = c.id
                WHERE c.id = %s
                GROUP BY c.id, t.full_name
                """,
                (classroom_id,),
            )
            classroom = cursor.fetchone()
            if not classroom:
                return jsonify({"error": "Not found", "message": "Classroom not found."}), 404

            cursor.execute(
                """
                SELECT id, student_code, full_name, email, cohort, seat_label, attendance_rate, standing
                FROM students
                WHERE classroom_id = %s
                ORDER BY full_name ASC
                """,
                (classroom_id,),
            )
            students = serialize_rows(cursor.fetchall())

        return jsonify({
            "classroom": serialize_row(classroom),
            "students": students,
        }), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to load classroom details.",
            "detail": str(exc),
        }), 500


@classroom_bp.route("/classrooms", methods=["POST"])
@login_required
def create_classroom():
    """Create a new classroom / course section."""
    data = request.get_json(silent=True) or {}
    missing = validate_required_fields(
        data, ["course_code", "course_name", "department", "building", "room_number"]
    )
    if missing:
        return jsonify({
            "error": "Validation error",
            "message": f"Missing required fields: {', '.join(missing)}"
        }), 400

    course_code = data["course_code"].strip().upper()
    course_name = data["course_name"].strip()
    department = data["department"].strip()
    building = data["building"].strip()
    room_number = data["room_number"].strip()
    modality = (data.get("modality") or "In-Person").strip()
    schedule_label = (data.get("schedule_label") or "").strip() or None
    teacher_id = data.get("teacher_id") or session.get("teacher_id")

    try:
        capacity = int(data.get("capacity", 40))
        if capacity <= 0:
            raise ValueError()
    except (TypeError, ValueError):
        return jsonify({"error": "Validation error", "message": "capacity must be a positive integer."}), 400

    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute(
                """
                INSERT INTO classrooms
                    (course_code, course_name, department, building, room_number, capacity, modality, schedule_label, teacher_id)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (course_code, course_name, department, building, room_number, capacity, modality, schedule_label, teacher_id),
            )
            new_id = cursor.lastrowid
            cursor.execute("SELECT * FROM classrooms WHERE id = %s", (new_id,))
            classroom = serialize_row(cursor.fetchone())

        return jsonify({"message": "Classroom created successfully.", "classroom": classroom}), 201
    except IntegrityError:
        return jsonify({
            "error": "Duplicate classroom",
            "message": "A classroom with this course_code already exists."
        }), 409
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to create classroom.",
            "detail": str(exc),
        }), 500


@classroom_bp.route("/classrooms/<int:classroom_id>", methods=["PUT", "PATCH"])
@login_required
def update_classroom(classroom_id: int):
    """Update classroom details and enforce capacity >= enrolled student count."""
    data = request.get_json(silent=True) or {}
    if not data:
        return jsonify({"error": "Validation error", "message": "Request body cannot be empty."}), 400

    updates = []
    params = []

    if "course_code" in data:
        val = str(data["course_code"]).strip().upper()
        if not val:
            return jsonify({"error": "Validation error", "message": "course_code cannot be empty."}), 400
        updates.append("course_code = %s")
        params.append(val)

    for field in ["course_name", "department", "building", "room_number", "modality"]:
        if field in data:
            val = str(data[field]).strip()
            if not val:
                return jsonify({"error": "Validation error", "message": f"{field} cannot be empty."}), 400
            updates.append(f"{field} = %s")
            params.append(val)

    if "schedule_label" in data:
        updates.append("schedule_label = %s")
        params.append((data["schedule_label"] or "").strip() or None)

    if "teacher_id" in data:
        updates.append("teacher_id = %s")
        params.append(data["teacher_id"])

    requested_capacity = None
    if "capacity" in data:
        try:
            requested_capacity = int(data["capacity"])
            if requested_capacity <= 0:
                raise ValueError()
        except (TypeError, ValueError):
            return jsonify({"error": "Validation error", "message": "capacity must be a positive integer."}), 400
        updates.append("capacity = %s")
        params.append(requested_capacity)

    if not updates:
        return jsonify({"error": "Validation error", "message": "No valid updatable fields provided."}), 400

    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute("SELECT id FROM classrooms WHERE id = %s", (classroom_id,))
            if not cursor.fetchone():
                return jsonify({"error": "Not found", "message": "Classroom not found."}), 404

            if requested_capacity is not None:
                cursor.execute("SELECT COUNT(*) AS cnt FROM students WHERE classroom_id = %s", (classroom_id,))
                enrolled = cursor.fetchone()["cnt"]
                if requested_capacity < enrolled:
                    return jsonify({
                        "error": "Capacity conflict",
                        "message": f"Capacity ({requested_capacity}) cannot be less than currently enrolled students ({enrolled})."
                    }), 400

            params.append(classroom_id)
            cursor.execute(f"UPDATE classrooms SET {', '.join(updates)} WHERE id = %s", tuple(params))

            cursor.execute(
                """
                SELECT c.*, t.full_name AS teacher_name, COUNT(DISTINCT s.id) AS enrolled_count
                FROM classrooms c
                LEFT JOIN teachers t ON c.teacher_id = t.id
                LEFT JOIN students s ON s.classroom_id = c.id
                WHERE c.id = %s
                GROUP BY c.id, t.full_name
                """,
                (classroom_id,),
            )
            updated = serialize_row(cursor.fetchone())

        return jsonify({"message": "Classroom updated successfully.", "classroom": updated}), 200
    except IntegrityError:
        return jsonify({
            "error": "Duplicate classroom",
            "message": "Another classroom already uses that course_code."
        }), 409
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to update classroom.",
            "detail": str(exc),
        }), 500


@classroom_bp.route("/classrooms/<int:classroom_id>", methods=["DELETE"])
@login_required
def delete_classroom(classroom_id: int):
    """Delete a classroom record by ID (unassigns students via ON DELETE SET NULL)."""
    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute("DELETE FROM classrooms WHERE id = %s", (classroom_id,))
            if cursor.rowcount == 0:
                return jsonify({"error": "Not found", "message": "Classroom not found."}), 404

        return jsonify({"message": "Classroom deleted successfully.", "deleted_id": classroom_id}), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to delete classroom.",
            "detail": str(exc),
        }), 500


@classroom_bp.route("/monitoring/sessions", methods=["POST"])
@login_required
def create_monitoring_session():
    """
    Create a classroom monitoring session.
    Set auto_start=true in the request body to start immediately and record started_at.
    """
    data = request.get_json(silent=True) or {}
    missing = validate_required_fields(data, ["classroom_id", "lecture_topic"])
    if missing:
        return jsonify({
            "error": "Validation error",
            "message": f"Missing required fields: {', '.join(missing)}"
        }), 400

    classroom_id = data["classroom_id"]
    teacher_id = session.get("teacher_id")
    lecture_topic = data["lecture_topic"].strip()
    notes = (data.get("notes") or "").strip() or None
    auto_start = bool(data.get("auto_start", False))

    status = "active" if auto_start else "scheduled"

    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute("SELECT id FROM classrooms WHERE id = %s", (classroom_id,))
            if not cursor.fetchone():
                return jsonify({"error": "Not found", "message": "Classroom not found."}), 404

            if auto_start:
                cursor.execute(
                    """
                    INSERT INTO monitoring_sessions
                        (classroom_id, teacher_id, lecture_topic, status, started_at, notes)
                    VALUES (%s, %s, %s, %s, NOW(), %s)
                    """,
                    (classroom_id, teacher_id, lecture_topic, status, notes),
                )
            else:
                cursor.execute(
                    """
                    INSERT INTO monitoring_sessions
                        (classroom_id, teacher_id, lecture_topic, status, notes)
                    VALUES (%s, %s, %s, %s, %s)
                    """,
                    (classroom_id, teacher_id, lecture_topic, status, notes),
                )

            session_id = cursor.lastrowid
            cursor.execute(
                """
                SELECT ms.*, c.course_code, c.course_name, c.building, c.room_number, t.full_name AS teacher_name
                FROM monitoring_sessions ms
                JOIN classrooms c ON ms.classroom_id = c.id
                JOIN teachers t ON ms.teacher_id = t.id
                WHERE ms.id = %s
                """,
                (session_id,),
            )
            created = serialize_row(cursor.fetchone())

        return jsonify({
            "message": "Monitoring session created successfully.",
            "session": created,
        }), 201
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to create monitoring session.",
            "detail": str(exc),
        }), 500


@classroom_bp.route("/monitoring/sessions/<int:session_id>/start", methods=["POST"])
@login_required
def start_monitoring_session(session_id: int):
    """Start a scheduled monitoring session and store its start timestamp."""
    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute("SELECT id, status FROM monitoring_sessions WHERE id = %s", (session_id,))
            row = cursor.fetchone()
            if not row:
                return jsonify({"error": "Not found", "message": "Monitoring session not found."}), 404

            if row["status"] == "active":
                return jsonify({"error": "Invalid state", "message": "Monitoring session is already active."}), 400
            if row["status"] == "completed":
                return jsonify({"error": "Invalid state", "message": "Completed sessions cannot be restarted."}), 400

            cursor.execute(
                """
                UPDATE monitoring_sessions
                SET status = 'active', started_at = COALESCE(started_at, NOW())
                WHERE id = %s
                """,
                (session_id,),
            )
            cursor.execute("SELECT * FROM monitoring_sessions WHERE id = %s", (session_id,))
            updated = serialize_row(cursor.fetchone())

        return jsonify({"message": "Monitoring session started.", "session": updated}), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to start monitoring session.",
            "detail": str(exc),
        }), 500


@classroom_bp.route("/monitoring/sessions/<int:session_id>/stop", methods=["POST"])
@login_required
def stop_monitoring_session(session_id: int):
    """Stop an active monitoring session and store its end timestamp."""
    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute(
                "SELECT id, status, started_at FROM monitoring_sessions WHERE id = %s",
                (session_id,),
            )
            row = cursor.fetchone()
            if not row:
                return jsonify({"error": "Not found", "message": "Monitoring session not found."}), 404

            if row["status"] == "completed":
                return jsonify({"error": "Invalid state", "message": "Monitoring session is already completed."}), 400

            cursor.execute(
                """
                UPDATE monitoring_sessions
                SET status = 'completed',
                    started_at = COALESCE(started_at, NOW()),
                    ended_at = NOW()
                WHERE id = %s
                """,
                (session_id,),
            )
            cursor.execute(
                """
                SELECT
                    ms.*,
                    TIMESTAMPDIFF(MINUTE, ms.started_at, ms.ended_at) AS duration_minutes
                FROM monitoring_sessions ms
                WHERE ms.id = %s
                """,
                (session_id,),
            )
            updated = serialize_row(cursor.fetchone())

        return jsonify({"message": "Monitoring session stopped.", "session": updated}), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to stop monitoring session.",
            "detail": str(exc),
        }), 500


@classroom_bp.route("/monitoring/sessions", methods=["GET"])
@login_required
def list_monitoring_sessions():
    """Retrieve classroom monitoring session history with optional filters."""
    classroom_id = request.args.get("classroom_id", type=int)
    teacher_id = request.args.get("teacher_id", type=int)
    status = (request.args.get("status") or "").strip()

    sql = """
        SELECT
            ms.id,
            ms.classroom_id,
            c.course_code,
            c.course_name,
            c.building,
            c.room_number,
            ms.teacher_id,
            t.full_name AS teacher_name,
            ms.lecture_topic,
            ms.status,
            ms.started_at,
            ms.ended_at,
            TIMESTAMPDIFF(MINUTE, ms.started_at, COALESCE(ms.ended_at, NOW())) AS duration_minutes,
            ms.notes,
            ms.created_at
        FROM monitoring_sessions ms
        JOIN classrooms c ON ms.classroom_id = c.id
        JOIN teachers t ON ms.teacher_id = t.id
        WHERE 1=1
    """
    params = []

    if classroom_id is not None:
        sql += " AND ms.classroom_id = %s"
        params.append(classroom_id)
    if teacher_id is not None:
        sql += " AND ms.teacher_id = %s"
        params.append(teacher_id)
    if status:
        sql += " AND ms.status = %s"
        params.append(status)

    sql += " ORDER BY COALESCE(ms.started_at, ms.created_at) DESC"

    try:
        with get_db_cursor() as cursor:
            cursor.execute(sql, tuple(params))
            rows = serialize_rows(cursor.fetchall())

        return jsonify({"count": len(rows), "sessions": rows}), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to retrieve session history.",
            "detail": str(exc),
        }), 500


@classroom_bp.route("/monitoring/sessions/<int:session_id>", methods=["GET"])
@login_required
def get_monitoring_session(session_id: int):
    """Retrieve details for a single monitoring session."""
    try:
        with get_db_cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    ms.*,
                    c.course_code,
                    c.course_name,
                    c.building,
                    c.room_number,
                    t.full_name AS teacher_name,
                    TIMESTAMPDIFF(MINUTE, ms.started_at, COALESCE(ms.ended_at, NOW())) AS duration_minutes
                FROM monitoring_sessions ms
                JOIN classrooms c ON ms.classroom_id = c.id
                JOIN teachers t ON ms.teacher_id = t.id
                WHERE ms.id = %s
                """,
                (session_id,),
            )
            row = cursor.fetchone()

        if not row:
            return jsonify({"error": "Not found", "message": "Monitoring session not found."}), 404

        return jsonify({"session": serialize_row(row)}), 200
    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to load monitoring session.",
            "detail": str(exc),
        }), 500
