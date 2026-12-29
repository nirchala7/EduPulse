"""
Live Polling Routes Blueprint (Teacher Management + Student Submission)
Provides real MySQL-backed poll creation, launch, close, response submission,
duplicate-prevention, and aggregate response statistics.
"""

from flask import Blueprint, jsonify, request, session
from mysql.connector import Error as MySQLError, IntegrityError

from db import get_db_cursor
from utils.validators import (
    login_required,
    serialize_row,
    serialize_rows,
    student_login_required,
    validate_required_fields,
)

poll_bp = Blueprint("polls", __name__, url_prefix="/api")


def _fetch_poll_detail(cursor, poll_id: int):
    """Fetch a poll with its options, response counts, percentages, and responses."""
    cursor.execute(
        """
        SELECT
            p.*,
            c.course_code,
            c.course_name,
            t.full_name AS teacher_name
        FROM polls p
        JOIN classrooms c ON p.classroom_id = c.id
        JOIN teachers t ON p.teacher_id = t.id
        WHERE p.id = %s
        """,
        (poll_id,),
    )
    poll = cursor.fetchone()
    if not poll:
        return None

    cursor.execute(
        """
        SELECT
            po.id,
            po.poll_id,
            po.option_text,
            po.option_order,
            COUNT(pr.id) AS response_count
        FROM poll_options po
        LEFT JOIN poll_responses pr ON pr.option_id = po.id
        WHERE po.poll_id = %s
        GROUP BY po.id, po.poll_id, po.option_text, po.option_order
        ORDER BY po.option_order ASC, po.id ASC
        """,
        (poll_id,),
    )
    options = serialize_rows(cursor.fetchall())
    total_responses = sum(int(o["response_count"]) for o in options)
    for o in options:
        cnt = int(o["response_count"])
        o["percentage"] = round((cnt / total_responses) * 100, 1) if total_responses > 0 else 0.0

    cursor.execute(
        """
        SELECT
            pr.id,
            pr.option_id,
            po.option_text,
            pr.student_id,
            s.student_code,
            s.full_name AS student_name,
            pr.submitted_at
        FROM poll_responses pr
        JOIN poll_options po ON pr.option_id = po.id
        JOIN students s ON pr.student_id = s.id
        WHERE pr.poll_id = %s
        ORDER BY pr.submitted_at DESC
        """,
        (poll_id,),
    )
    responses = serialize_rows(cursor.fetchall())

    result = serialize_row(poll)
    result["allow_resubmission"] = bool(result.get("allow_resubmission"))
    result["total_responses"] = total_responses
    result["options"] = options
    result["responses"] = responses
    return result


# ==========================================================================
# TEACHER POLL MANAGEMENT ENDPOINTS
# ==========================================================================

@poll_bp.route("/polls", methods=["GET"])
@login_required
def list_teacher_polls():
    """List polls with classroom metadata and actual MySQL response counts."""
    classroom_id = request.args.get("classroom_id", type=int)
    status = (request.args.get("status") or "").strip().lower()

    sql = """
        SELECT
            p.*,
            c.course_code,
            c.course_name,
            t.full_name AS teacher_name,
            COUNT(DISTINCT pr.id) AS total_responses
        FROM polls p
        JOIN classrooms c ON p.classroom_id = c.id
        JOIN teachers t ON p.teacher_id = t.id
        LEFT JOIN poll_responses pr ON pr.poll_id = p.id
        WHERE 1=1
    """
    params = []

    if classroom_id is not None:
        sql += " AND p.classroom_id = %s"
        params.append(classroom_id)
    if status:
        sql += " AND p.status = %s"
        params.append(status)

    sql += """
        GROUP BY p.id, c.course_code, c.course_name, t.full_name
        ORDER BY p.created_at DESC
    """

    try:
        with get_db_cursor() as cursor:
            cursor.execute(sql, tuple(params))
            polls = serialize_rows(cursor.fetchall())

            for p in polls:
                p["allow_resubmission"] = bool(p.get("allow_resubmission"))
                cursor.execute(
                    """
                    SELECT
                        po.id,
                        po.option_text,
                        po.option_order,
                        COUNT(pr.id) AS response_count
                    FROM poll_options po
                    LEFT JOIN poll_responses pr ON pr.option_id = po.id
                    WHERE po.poll_id = %s
                    GROUP BY po.id, po.option_text, po.option_order
                    ORDER BY po.option_order ASC, po.id ASC
                    """,
                    (p["id"],),
                )
                opts = serialize_rows(cursor.fetchall())
                total = int(p.get("total_responses") or 0)
                for o in opts:
                    o["percentage"] = round((int(o["response_count"]) / total) * 100, 1) if total > 0 else 0.0
                p["options"] = opts

        return jsonify({"count": len(polls), "polls": polls}), 200
    except MySQLError as exc:
        return jsonify({"error": "Database error", "message": "Failed to load polls.", "detail": str(exc)}), 500


@poll_bp.route("/polls", methods=["POST"])
@login_required
def create_poll():
    """Create a poll with multiple answer options for an existing classroom."""
    data = request.get_json(silent=True) or {}
    missing = validate_required_fields(data, ["classroom_id", "question"])
    if missing:
        return jsonify({
            "error": "Validation error",
            "message": f"Missing required fields: {', '.join(missing)}"
        }), 400

    classroom_id = data["classroom_id"]
    question = data["question"].strip()
    raw_options = data.get("options") or []
    options = [str(opt).strip() for opt in raw_options if str(opt).strip()]
    allow_resubmission = 1 if data.get("allow_resubmission") else 0
    auto_launch = bool(data.get("auto_launch", False))
    teacher_id = session.get("teacher_id")

    if len(question) < 3:
        return jsonify({"error": "Validation error", "message": "Poll question must be at least 3 characters."}), 400
    if len(options) < 2:
        return jsonify({"error": "Validation error", "message": "Please provide at least 2 non-empty answer options."}), 400
    if len(options) > 10:
        return jsonify({"error": "Validation error", "message": "Maximum 10 options allowed per poll."}), 400

    status = "active" if auto_launch else "draft"

    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute("SELECT id FROM classrooms WHERE id = %s", (classroom_id,))
            if not cursor.fetchone():
                return jsonify({"error": "Not found", "message": "Selected classroom does not exist."}), 404

            if auto_launch:
                cursor.execute(
                    """
                    INSERT INTO polls (classroom_id, teacher_id, question, status, allow_resubmission, launched_at)
                    VALUES (%s, %s, %s, %s, %s, NOW())
                    """,
                    (classroom_id, teacher_id, question, status, allow_resubmission),
                )
            else:
                cursor.execute(
                    """
                    INSERT INTO polls (classroom_id, teacher_id, question, status, allow_resubmission)
                    VALUES (%s, %s, %s, %s, %s)
                    """,
                    (classroom_id, teacher_id, question, status, allow_resubmission),
                )
            poll_id = cursor.lastrowid

            option_rows = [(poll_id, text, idx) for idx, text in enumerate(options, start=1)]
            cursor.executemany(
                "INSERT INTO poll_options (poll_id, option_text, option_order) VALUES (%s, %s, %s)",
                option_rows,
            )

            created = _fetch_poll_detail(cursor, poll_id)

        return jsonify({"message": "Poll created successfully.", "poll": created}), 201
    except MySQLError as exc:
        return jsonify({"error": "Database error", "message": "Failed to create poll.", "detail": str(exc)}), 500


@poll_bp.route("/polls/<int:poll_id>", methods=["GET"])
@login_required
def get_poll(poll_id: int):
    """Retrieve a single poll with actual response counts, percentages, and submissions."""
    try:
        with get_db_cursor() as cursor:
            poll = _fetch_poll_detail(cursor, poll_id)
        if not poll:
            return jsonify({"error": "Not found", "message": "Poll not found."}), 404
        return jsonify({"poll": poll}), 200
    except MySQLError as exc:
        return jsonify({"error": "Database error", "message": "Failed to load poll.", "detail": str(exc)}), 500


@poll_bp.route("/polls/<int:poll_id>/launch", methods=["POST"])
@login_required
def launch_poll(poll_id: int):
    """Launch a draft poll so eligible students in the classroom can respond."""
    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute("SELECT id, status FROM polls WHERE id = %s", (poll_id,))
            poll = cursor.fetchone()
            if not poll:
                return jsonify({"error": "Not found", "message": "Poll not found."}), 404
            if poll["status"] == "closed":
                return jsonify({"error": "Invalid state", "message": "Closed polls cannot be relaunched."}), 400

            cursor.execute(
                "UPDATE polls SET status = 'active', launched_at = COALESCE(launched_at, NOW()) WHERE id = %s",
                (poll_id,),
            )
            updated = _fetch_poll_detail(cursor, poll_id)

        return jsonify({"message": "Poll launched to classroom.", "poll": updated}), 200
    except MySQLError as exc:
        return jsonify({"error": "Database error", "message": "Failed to launch poll.", "detail": str(exc)}), 500


@poll_bp.route("/polls/<int:poll_id>/close", methods=["POST"])
@login_required
def close_poll(poll_id: int):
    """Close an active poll so no further student responses are accepted."""
    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute("SELECT id, status FROM polls WHERE id = %s", (poll_id,))
            poll = cursor.fetchone()
            if not poll:
                return jsonify({"error": "Not found", "message": "Poll not found."}), 404

            cursor.execute(
                "UPDATE polls SET status = 'closed', closed_at = COALESCE(closed_at, NOW()) WHERE id = %s",
                (poll_id,),
            )
            updated = _fetch_poll_detail(cursor, poll_id)

        return jsonify({"message": "Poll closed.", "poll": updated}), 200
    except MySQLError as exc:
        return jsonify({"error": "Database error", "message": "Failed to close poll.", "detail": str(exc)}), 500


@poll_bp.route("/polls/<int:poll_id>", methods=["DELETE"])
@login_required
def delete_poll(poll_id: int):
    """Delete a poll and its associated options/responses."""
    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute("DELETE FROM polls WHERE id = %s", (poll_id,))
            if cursor.rowcount == 0:
                return jsonify({"error": "Not found", "message": "Poll not found."}), 404
        return jsonify({"message": "Poll deleted.", "deleted_id": poll_id}), 200
    except MySQLError as exc:
        return jsonify({"error": "Database error", "message": "Failed to delete poll.", "detail": str(exc)}), 500


# ==========================================================================
# STUDENT POLL ACCESS & SUBMISSION ENDPOINTS
# ==========================================================================

@poll_bp.route("/student/polls", methods=["GET"])
@student_login_required
def list_student_polls():
    """
    Return active polls (and previously submitted polls) ONLY for the
    authenticated student's assigned classroom. Never exposes other students' responses.
    """
    student_id = session.get("student_id")
    try:
        with get_db_cursor() as cursor:
            cursor.execute("SELECT id, classroom_id FROM students WHERE id = %s", (student_id,))
            student = cursor.fetchone()
            if not student:
                return jsonify({"error": "Not found", "message": "Student account not found."}), 404

            if not student["classroom_id"]:
                return jsonify({"polls": [], "classroom_assigned": False}), 200

            cursor.execute(
                """
                SELECT
                    p.id,
                    p.classroom_id,
                    p.question,
                    p.status,
                    p.allow_resubmission,
                    p.launched_at,
                    p.closed_at,
                    c.course_code,
                    c.course_name,
                    t.full_name AS teacher_name,
                    pr.option_id AS my_option_id,
                    pr.submitted_at AS my_submitted_at
                FROM polls p
                JOIN classrooms c ON p.classroom_id = c.id
                JOIN teachers t ON p.teacher_id = t.id
                LEFT JOIN poll_responses pr
                    ON pr.poll_id = p.id AND pr.student_id = %s
                WHERE p.classroom_id = %s
                  AND (p.status = 'active' OR pr.id IS NOT NULL)
                ORDER BY FIELD(p.status, 'active', 'closed'), COALESCE(p.launched_at, p.created_at) DESC
                """,
                (student_id, student["classroom_id"]),
            )
            polls = serialize_rows(cursor.fetchall())

            for p in polls:
                p["allow_resubmission"] = bool(p.get("allow_resubmission"))
                p["has_submitted"] = p.get("my_option_id") is not None
                cursor.execute(
                    """
                    SELECT id, option_text, option_order
                    FROM poll_options
                    WHERE poll_id = %s
                    ORDER BY option_order ASC, id ASC
                    """,
                    (p["id"],),
                )
                p["options"] = serialize_rows(cursor.fetchall())

        return jsonify({"polls": polls, "classroom_assigned": True}), 200
    except MySQLError as exc:
        return jsonify({"error": "Database error", "message": "Failed to load classroom polls.", "detail": str(exc)}), 500


@poll_bp.route("/student/polls/<int:poll_id>/respond", methods=["POST"])
@student_login_required
def submit_student_poll_response(poll_id: int):
    """
    Submit a poll response for the authenticated student.
    Enforces classroom membership, active poll status, valid option_id,
    and duplicate-submission prevention via MySQL UNIQUE constraint.
    """
    student_id = session.get("student_id")
    data = request.get_json(silent=True) or {}
    option_id = data.get("option_id")

    if not option_id:
        return jsonify({"error": "Validation error", "message": "Please select an answer option."}), 400

    try:
        option_id = int(option_id)
    except (TypeError, ValueError):
        return jsonify({"error": "Validation error", "message": "Invalid option_id."}), 400

    try:
        with get_db_cursor(commit=True) as cursor:
            cursor.execute("SELECT id, classroom_id FROM students WHERE id = %s", (student_id,))
            student = cursor.fetchone()
            if not student or not student["classroom_id"]:
                return jsonify({"error": "Forbidden", "message": "You are not assigned to a classroom."}), 403

            cursor.execute(
                "SELECT id, classroom_id, status, allow_resubmission FROM polls WHERE id = %s",
                (poll_id,),
            )
            poll = cursor.fetchone()
            if not poll:
                return jsonify({"error": "Not found", "message": "Poll not found."}), 404

            if poll["classroom_id"] != student["classroom_id"]:
                return jsonify({
                    "error": "Forbidden",
                    "message": "You can only respond to polls in your assigned classroom."
                }), 403

            if poll["status"] != "active":
                return jsonify({
                    "error": "Poll closed",
                    "message": "This poll is no longer accepting responses."
                }), 400

            cursor.execute(
                "SELECT id, option_text FROM poll_options WHERE id = %s AND poll_id = %s",
                (option_id, poll_id),
            )
            option = cursor.fetchone()
            if not option:
                return jsonify({
                    "error": "Validation error",
                    "message": "Selected option does not belong to this poll."
                }), 400

            if poll["allow_resubmission"]:
                cursor.execute(
                    """
                    INSERT INTO poll_responses (poll_id, option_id, student_id, submitted_at)
                    VALUES (%s, %s, %s, NOW())
                    ON DUPLICATE KEY UPDATE
                        option_id = VALUES(option_id),
                        submitted_at = NOW()
                    """,
                    (poll_id, option_id, student_id),
                )
            else:
                try:
                    cursor.execute(
                        """
                        INSERT INTO poll_responses (poll_id, option_id, student_id, submitted_at)
                        VALUES (%s, %s, %s, NOW())
                        """,
                        (poll_id, option_id, student_id),
                    )
                except IntegrityError:
                    return jsonify({
                        "error": "Duplicate submission",
                        "message": "You have already submitted a response to this poll."
                    }), 409

            cursor.execute(
                "SELECT id, poll_id, option_id, submitted_at FROM poll_responses WHERE poll_id = %s AND student_id = %s",
                (poll_id, student_id),
            )
            saved = serialize_row(cursor.fetchone())

        return jsonify({
            "message": "Your poll response has been recorded.",
            "response": saved,
            "selected_option": option["option_text"],
        }), 201
    except MySQLError as exc:
        return jsonify({"error": "Database error", "message": "Failed to submit poll response.", "detail": str(exc)}), 500
