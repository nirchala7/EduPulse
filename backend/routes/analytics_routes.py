"""
Analytics Dashboard Routes Blueprint
Provides aggregated student, classroom, attendance, and session statistics from MySQL.
Preserves NULL when no measurements exist.
"""

from flask import Blueprint, jsonify, request
from mysql.connector import Error as MySQLError

from db import get_db_cursor
from utils.validators import login_required, serialize_row, serialize_rows

analytics_bp = Blueprint("analytics", __name__, url_prefix="/api/analytics")


@analytics_bp.route("/overview", methods=["GET"])
@login_required
def get_analytics_overview():

    department = (request.args.get("department") or "").strip()

    dept_filter = ""
    dept_params = ()

    if department and department.lower() != "all":
        dept_filter = "WHERE c.department = %s"
        dept_params = (department,)

    student_where = "WHERE c.department = %s" if dept_params else ""

    try:
        with get_db_cursor() as cursor:

            # 1. Classroom summary
            cursor.execute(
                f"""
                SELECT
                    COUNT(DISTINCT c.id) AS total_classrooms,
                    COALESCE(SUM(c.capacity), 0) AS total_capacity
                FROM classrooms c
                {dept_filter}
                """,
                dept_params,
            )
            classroom_totals = serialize_row(cursor.fetchone())

            # 2. Student summary
            cursor.execute(
                f"""
                SELECT
                    COUNT(s.id) AS total_students,
                    ROUND(AVG(s.attendance_rate), 2) AS avg_attendance_rate,
                    SUM(CASE WHEN s.standing = 'High' THEN 1 ELSE 0 END) AS high_standing,
                    SUM(CASE WHEN s.standing = 'Moderate' THEN 1 ELSE 0 END) AS moderate_standing,
                    SUM(CASE WHEN s.standing = 'At Risk' THEN 1 ELSE 0 END) AS at_risk_standing
                FROM students s
                LEFT JOIN classrooms c ON s.classroom_id = c.id
                {student_where}
                """,
                dept_params,
            )
            student_totals = serialize_row(cursor.fetchone())

            # 3. Cohort breakdown
            cursor.execute(
                f"""
                SELECT
                    s.cohort,
                    COUNT(s.id) AS student_count,
                    ROUND(AVG(s.attendance_rate), 2) AS avg_attendance_rate
                FROM students s
                LEFT JOIN classrooms c ON s.classroom_id = c.id
                {student_where}
                GROUP BY s.cohort
                ORDER BY FIELD(
                    s.cohort,
                    'Freshman',
                    'Sophomore',
                    'Junior',
                    'Senior',
                    'Graduate'
                )
                """,
                dept_params,
            )
            cohort_breakdown = serialize_rows(cursor.fetchall())

            # 4. Monitoring sessions summary
            cursor.execute(
                f"""
                SELECT
                    COUNT(ms.id) AS total_sessions,
                    SUM(CASE WHEN ms.status = 'active' THEN 1 ELSE 0 END) AS active_sessions,
                    SUM(CASE WHEN ms.status = 'completed' THEN 1 ELSE 0 END) AS completed_sessions,
                    SUM(CASE WHEN ms.status = 'scheduled' THEN 1 ELSE 0 END) AS scheduled_sessions
                FROM monitoring_sessions ms
                JOIN classrooms c ON ms.classroom_id = c.id
                {dept_filter}
                """,
                dept_params,
            )
            session_totals = serialize_row(cursor.fetchone())

            # 5. Engagement records aggregate
            # AVG ignores NULL values and returns NULL if no scores exist.
            cursor.execute(
                f"""
                SELECT
                    COUNT(er.id) AS total_records,
                    ROUND(AVG(er.attention_score), 2) AS avg_attention_score,
                    ROUND(AVG(er.participation_score), 2) AS avg_participation_score
                FROM engagement_records er
                JOIN monitoring_sessions ms ON er.session_id = ms.id
                JOIN classrooms c ON ms.classroom_id = c.id
                {dept_filter}
                """,
                dept_params,
            )
            engagement_totals = serialize_row(cursor.fetchone())

            # 6. Per-classroom breakdown
            cursor.execute(
                f"""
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
                    t.full_name AS teacher_name,
                    COUNT(DISTINCT s.id) AS enrolled_count,
                    ROUND(AVG(s.attendance_rate), 2) AS avg_attendance_rate,
                    ROUND(AVG(er.attention_score), 2) AS avg_attention_score,
                    ROUND(AVG(er.participation_score), 2) AS avg_participation_score,
                    MAX(CASE WHEN ms.status = 'active' THEN 1 ELSE 0 END) AS has_active_session
                FROM classrooms c
                LEFT JOIN teachers t ON c.teacher_id = t.id
                LEFT JOIN students s ON s.classroom_id = c.id
                LEFT JOIN monitoring_sessions ms ON ms.classroom_id = c.id
                LEFT JOIN engagement_records er ON er.session_id = ms.id
                {dept_filter}
                GROUP BY
                    c.id, c.course_code, c.course_name, c.department,
                    c.building, c.room_number, c.capacity, c.modality,
                    c.schedule_label, t.full_name
                ORDER BY c.course_code ASC
                """,
                dept_params,
            )
            classroom_breakdown = serialize_rows(cursor.fetchall())

            # 7. Engagement timeline
            cursor.execute(
                f"""
                SELECT
                    DATE(er.recorded_at) AS record_date,
                    ROUND(AVG(er.attention_score), 2) AS avg_attention,
                    ROUND(AVG(er.participation_score), 2) AS avg_participation,
                    COUNT(er.id) AS record_count
                FROM engagement_records er
                JOIN monitoring_sessions ms ON er.session_id = ms.id
                JOIN classrooms c ON ms.classroom_id = c.id
                {dept_filter}
                GROUP BY DATE(er.recorded_at)
                ORDER BY record_date ASC
                """,
                dept_params,
            )
            timeline = serialize_rows(cursor.fetchall())

            # 8. Heatmap data grouped by weekday and hour
            cursor.execute(
                f"""
                SELECT
                    DAYOFWEEK(er.recorded_at) AS day_number,
                    DAYNAME(er.recorded_at) AS day_name,
                    HOUR(er.recorded_at) AS hour_slot,
                    COUNT(er.id) AS total_records,
                    ROUND(AVG(er.attention_score), 2) AS avg_attention
                FROM engagement_records er
                JOIN monitoring_sessions ms ON er.session_id = ms.id
                JOIN classrooms c ON ms.classroom_id = c.id
                {dept_filter}
                GROUP BY
                    DAYOFWEEK(er.recorded_at),
                    DAYNAME(er.recorded_at),
                    HOUR(er.recorded_at)
                ORDER BY day_number, hour_slot
                """,
                dept_params,
            )
            heatmap_data = serialize_rows(cursor.fetchall())

            # 9. Recent sessions
            cursor.execute(
                f"""
                SELECT
                    ms.id,
                    ms.lecture_topic,
                    ms.status,
                    ms.started_at,
                    ms.ended_at,
                    c.course_code,
                    c.course_name,
                    c.building,
                    c.room_number,
                    t.full_name AS teacher_name,
                    COUNT(er.id) AS record_count,
                    ROUND(AVG(er.attention_score), 2) AS avg_attention_score
                FROM monitoring_sessions ms
                JOIN classrooms c ON ms.classroom_id = c.id
                JOIN teachers t ON ms.teacher_id = t.id
                LEFT JOIN engagement_records er ON er.session_id = ms.id
                {dept_filter}
                GROUP BY
                    ms.id, ms.lecture_topic, ms.status,
                    ms.started_at, ms.ended_at,
                    c.course_code, c.course_name,
                    c.building, c.room_number, t.full_name
                ORDER BY COALESCE(ms.started_at, ms.created_at) DESC
                LIMIT 10
                """,
                dept_params,
            )
            recent_sessions = serialize_rows(cursor.fetchall())

        return jsonify({
            "department": department or "all",
            "classrooms": classroom_totals,
            "students": student_totals,
            "cohorts": cohort_breakdown,
            "sessions": session_totals,
            "engagement": engagement_totals,
            "classroom_breakdown": classroom_breakdown,
            "timeline": timeline,
            "heatmap_data": heatmap_data,
            "recent_sessions": recent_sessions,
        }), 200

    except MySQLError as exc:
        return jsonify({
            "error": "Database error",
            "message": "Failed to compute analytics overview.",
            "detail": str(exc),
        }), 500