
"""
Engagement Records & Statistics Routes Blueprint

Stores session-level and student-level engagement observations.
Unmeasured attention and participation scores are stored as NULL.
Retrieves engagement history and calculates aggregate statistics from MySQL.
"""

from datetime import datetime

from flask import Blueprint, jsonify, request
from mysql.connector import Error as MySQLError

from db import get_db_cursor
from utils.validators import (
    login_required,
    serialize_row,
    serialize_rows,
    validate_percentage,
    validate_required_fields,
)

engagement_bp = Blueprint(
    "engagement",
    __name__,
    url_prefix="/api/engagement"
)

ALLOWED_STATES = {"focused", "active", "distracted", "away"}


def _parse_iso_datetime(value: str):
    """Parse an ISO-8601 datetime string."""
    if not value:
        return None

    cleaned = value.strip().replace("Z", "")
    return datetime.fromisoformat(cleaned)


def _validate_optional_percentage(value, field_name):
    """
    Validate a percentage only when a value is provided.
    Missing or null values remain None in the database.
    """
    if value is None or value == "":
        return None, None

    return validate_percentage(value, field_name)


@engagement_bp.route("/records", methods=["POST"])
@login_required
def create_engagement_record():
    """
    Create an engagement observation.

    attention_score and participation_score are optional.
    Unmeasured values are stored as NULL, not zero.

    engagement_state is a categorical observation and should
    be explicitly supplied when recording a state.
    """

    data = request.get_json(silent=True) or {}

    missing = validate_required_fields(data, ["session_id"])

    if missing:
        return jsonify({
            "error": "Validation error",
            "message": f"Missing required fields: {', '.join(missing)}"
        }), 400

    try:
        session_id = int(data["session_id"])

        if session_id <= 0:
            raise ValueError()

        student_id = data.get("student_id")

        if student_id is not None:
            student_id = int(student_id)
            if student_id <= 0:
                raise ValueError()

    except (TypeError, ValueError):
        return jsonify({
            "error": "Validation error",
            "message": "session_id and student_id must be positive integers."
        }), 400

    # Optional attention score
    attention_score, err = _validate_optional_percentage(
        data.get("attention_score"),
        "attention_score"
    )

    if err:
        return jsonify({
            "error": "Validation error",
            "message": err
        }), 400

    # Optional participation score
    participation_score, err = _validate_optional_percentage(
        data.get("participation_score"),
        "participation_score"
    )

    if err:
        return jsonify({
            "error": "Validation error",
            "message": err
        }), 400

    # Do not infer a state from attendance or an unmeasured score.
    # The database enum requires a value, so use active as the
    # generic event category when no state was explicitly supplied.
    engagement_state = (
        data.get("engagement_state") or "active"
    ).strip().lower()

    if engagement_state not in ALLOWED_STATES:
        return jsonify({
            "error": "Validation error",
            "message": (
                "engagement_state must be one of: "
                f"{', '.join(sorted(ALLOWED_STATES))}."
            )
        }), 400

    # Validate observation counts
    try:
        focused_count = int(data.get("focused_count", 0))
        distracted_count = int(data.get("distracted_count", 0))
        away_count = int(data.get("away_count", 0))

        if min(
            focused_count,
            distracted_count,
            away_count
        ) < 0:
            raise ValueError()

    except (TypeError, ValueError):
        return jsonify({
            "error": "Validation error",
            "message": (
                "focused_count, distracted_count, and away_count "
                "must be non-negative integers."
            )
        }), 400

    source_type = (
        data.get("source_type") or "manual"
    ).strip()[:40]

    notes = (
        data.get("notes") or ""
    ).strip()[:255] or None

    recorded_at = None

    if data.get("recorded_at"):
        try:
            recorded_at = _parse_iso_datetime(
                str(data["recorded_at"])
            )
        except (ValueError, TypeError):
            return jsonify({
                "error": "Validation error",
                "message": (
                    "recorded_at must be a valid ISO-8601 datetime string."
                )
            }), 400

    try:
        with get_db_cursor(commit=True) as cursor:

            # Verify monitoring session
            cursor.execute(
                "SELECT id FROM monitoring_sessions WHERE id = %s",
                (session_id,)
            )

            if not cursor.fetchone():
                return jsonify({
                    "error": "Not found",
                    "message": "Monitoring session not found."
                }), 404

            # Verify student when supplied
            if student_id is not None:
                cursor.execute(
                    "SELECT id FROM students WHERE id = %s",
                    (student_id,)
                )

                if not cursor.fetchone():
                    return jsonify({
                        "error": "Not found",
                        "message": "Student not found."
                    }), 404

            insert_sql = """
                INSERT INTO engagement_records (
                    session_id,
                    student_id,
                    attention_score,
                    participation_score,
                    engagement_state,
                    focused_count,
                    distracted_count,
                    away_count,
                    source_type,
                    notes,
                    recorded_at
                )
                VALUES (
                    %s, %s, %s, %s, %s,
                    %s, %s, %s, %s, %s,
                    COALESCE(%s, CURRENT_TIMESTAMP)
                )
            """

            cursor.execute(
                insert_sql,
                (
                    session_id,
                    student_id,
                    attention_score,
                    participation_score,
                    engagement_state,
                    focused_count,
                    distracted_count,
                    away_count,
                    source_type,
                    notes,
                    recorded_at
                )
            )

            record_id = cursor.lastrowid

            cursor.execute(
                """
                SELECT *
                FROM engagement_records
                WHERE id = %s
                """,
                (record_id,)
            )

            record = serialize_row(cursor.fetchone())

        return jsonify({
            "message": "Engagement record stored successfully.",
            "record": record
        }), 201

    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to store engagement record.",
            "detail": str(exc)
        }), 500


@engagement_bp.route("/records", methods=["GET"])
@login_required
def list_engagement_records():
    """Retrieve engagement records with optional filters."""

    session_id = request.args.get("session_id", type=int)
    student_id = request.args.get("student_id", type=int)
    classroom_id = request.args.get("classroom_id", type=int)

    date_from = (request.args.get("from") or "").strip()
    date_to = (request.args.get("to") or "").strip()

    limit = min(
        500,
        max(1, request.args.get("limit", default=100, type=int))
    )

    sql = """
        SELECT
            er.id,
            er.session_id,
            ms.lecture_topic,
            ms.classroom_id,
            c.course_code,
            er.student_id,
            s.full_name AS student_name,
            s.student_code,
            er.attention_score,
            er.participation_score,
            er.engagement_state,
            er.focused_count,
            er.distracted_count,
            er.away_count,
            er.source_type,
            er.notes,
            er.recorded_at,
            er.created_at
        FROM engagement_records er
        JOIN monitoring_sessions ms
            ON er.session_id = ms.id
        JOIN classrooms c
            ON ms.classroom_id = c.id
        LEFT JOIN students s
            ON er.student_id = s.id
        WHERE 1=1
    """

    params = []

    if session_id is not None:
        sql += " AND er.session_id = %s"
        params.append(session_id)

    if student_id is not None:
        sql += " AND er.student_id = %s"
        params.append(student_id)

    if classroom_id is not None:
        sql += " AND ms.classroom_id = %s"
        params.append(classroom_id)

    if date_from:
        sql += " AND er.recorded_at >= %s"
        params.append(date_from)

    if date_to:
        sql += " AND er.recorded_at <= %s"
        params.append(date_to)

    sql += " ORDER BY er.recorded_at DESC LIMIT %s"
    params.append(limit)

    try:
        with get_db_cursor() as cursor:
            cursor.execute(sql, tuple(params))
            rows = serialize_rows(cursor.fetchall())

        return jsonify({
            "count": len(rows),
            "records": rows
        }), 200

    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to retrieve engagement history.",
            "detail": str(exc)
        }), 500


@engagement_bp.route("/stats", methods=["GET"])
@login_required
def get_aggregate_stats():
    """Calculate aggregate statistics from stored observations."""

    classroom_id = request.args.get("classroom_id", type=int)
    session_id = request.args.get("session_id", type=int)

    where_clause = "WHERE 1=1"
    params = []

    if classroom_id is not None:
        where_clause += " AND ms.classroom_id = %s"
        params.append(classroom_id)

    if session_id is not None:
        where_clause += " AND er.session_id = %s"
        params.append(session_id)

    try:
        with get_db_cursor() as cursor:

            cursor.execute(
                f"""
                SELECT
                    COUNT(er.id) AS total_records,
                    COUNT(DISTINCT er.session_id) AS sessions_with_records,

                    ROUND(AVG(er.attention_score), 2)
                        AS avg_attention_score,

                    ROUND(AVG(er.participation_score), 2)
                        AS avg_participation_score,

                    MIN(er.attention_score) AS min_attention_score,
                    MAX(er.attention_score) AS max_attention_score,

                    SUM(
                        CASE WHEN er.engagement_state = 'focused'
                        THEN 1 ELSE 0 END
                    ) AS focused_records,

                    SUM(
                        CASE WHEN er.engagement_state = 'active'
                        THEN 1 ELSE 0 END
                    ) AS active_records,

                    SUM(
                        CASE WHEN er.engagement_state = 'distracted'
                        THEN 1 ELSE 0 END
                    ) AS distracted_records,

                    SUM(
                        CASE WHEN er.engagement_state = 'away'
                        THEN 1 ELSE 0 END
                    ) AS away_records

                FROM engagement_records er
                JOIN monitoring_sessions ms
                    ON er.session_id = ms.id

                {where_clause}
                """,
                tuple(params)
            )

            overall = serialize_row(cursor.fetchone())

            cursor.execute(
                f"""
                SELECT
                    c.id AS classroom_id,
                    c.course_code,
                    c.course_name,

                    COUNT(er.id) AS record_count,

                    ROUND(AVG(er.attention_score), 2)
                        AS avg_attention_score,

                    ROUND(AVG(er.participation_score), 2)
                        AS avg_participation_score

                FROM classrooms c

                LEFT JOIN monitoring_sessions ms
                    ON ms.classroom_id = c.id

                LEFT JOIN engagement_records er
                    ON er.session_id = ms.id

                {"WHERE c.id = %s" if classroom_id is not None else ""}

                GROUP BY
                    c.id,
                    c.course_code,
                    c.course_name

                ORDER BY c.course_code ASC
                """,
                (classroom_id,) if classroom_id is not None else ()
            )

            by_classroom = serialize_rows(cursor.fetchall())

        return jsonify({
            "overall": overall,
            "by_classroom": by_classroom
        }), 200

    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": (
                "Failed to calculate aggregate engagement statistics."
            ),
            "detail": str(exc)
        }), 500


@engagement_bp.route(
    "/sessions/<int:session_id>/summary",
    methods=["GET"]
)
@login_required
def get_session_summary(session_id: int):
    """Retrieve session metadata and aggregate metrics."""

    try:
        with get_db_cursor() as cursor:

            cursor.execute(
                """
                SELECT
                    ms.id,
                    ms.lecture_topic,
                    ms.status,
                    ms.started_at,
                    ms.ended_at,
                    c.course_code,
                    c.course_name

                FROM monitoring_sessions ms

                JOIN classrooms c
                    ON ms.classroom_id = c.id

                WHERE ms.id = %s
                """,
                (session_id,)
            )

            session = cursor.fetchone()

            if not session:
                return jsonify({
                    "error": "Not found",
                    "message": "Monitoring session not found."
                }), 404

            cursor.execute(
                """
                SELECT
                    COUNT(id) AS total_records,

                    ROUND(AVG(attention_score), 2)
                        AS avg_attention_score,

                    ROUND(AVG(participation_score), 2)
                        AS avg_participation_score,

                    MIN(attention_score) AS min_attention_score,
                    MAX(attention_score) AS max_attention_score,

                    SUM(focused_count)
                        AS total_focused_observations,

                    SUM(distracted_count)
                        AS total_distracted_observations,

                    SUM(away_count)
                        AS total_away_observations

                FROM engagement_records

                WHERE session_id = %s
                """,
                (session_id,)
            )

            summary = serialize_row(cursor.fetchone())

        return jsonify({
            "session": serialize_row(session),
            "summary": summary
        }), 200

    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to compute session engagement summary.",
            "detail": str(exc)
        }), 500
