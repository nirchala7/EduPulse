"""
EduPulse — Generated Reports API
Stores and retrieves generated reports from MySQL.
"""

import json

from flask import Blueprint, jsonify, request
from mysql.connector import Error as MySQLError

from db import get_db_cursor
from utils.validators import login_required


report_bp = Blueprint(
    "reports",
    __name__,
    url_prefix="/api/reports"
)


# --------------------------------------------------
# SAVE GENERATED REPORT
# --------------------------------------------------

@report_bp.route("", methods=["POST"])
@login_required
def save_report():

    data = request.get_json(silent=True) or {}

    report_code = data.get("report_code")
    report_title = data.get("report_title")

    if not report_code or not report_title:
        return jsonify({
            "error": "Validation error",
            "message": "Report code and report title are required."
        }), 400

    try:
        aggregate_metric = data.get("aggregate_metric")

        if aggregate_metric is not None:
            aggregate_metric = float(aggregate_metric)

        report_data = data.get("report_data", {})

        if not isinstance(report_data, (dict, list)):
            return jsonify({
                "error": "Validation error",
                "message": "Report data must be a JSON object or array."
            }), 400

        with get_db_cursor(commit=True) as cursor:

            cursor.execute(
                """
                INSERT INTO generated_reports
                (
                    report_code,
                    report_title,
                    report_type,
                    course_scope,
                    date_range,
                    aggregate_metric,
                    report_data
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    report_code,
                    report_title,
                    data.get("report_type"),
                    data.get("course_scope"),
                    data.get("date_range"),
                    aggregate_metric,
                    json.dumps(report_data)
                )
            )

            report_id = cursor.lastrowid

        return jsonify({
            "message": "Report saved successfully.",
            "id": report_id,
            "report_code": report_code
        }), 201

    except MySQLError as exc:

        return jsonify({
            "error": "Database error",
            "message": str(exc)
        }), 500


# --------------------------------------------------
# GET ALL GENERATED REPORTS
# --------------------------------------------------

@report_bp.route("", methods=["GET"])
@login_required
def list_reports():

    try:
        with get_db_cursor() as cursor:

            cursor.execute(
                """
                SELECT
                    id,
                    report_code,
                    report_title,
                    report_type,
                    course_scope,
                    date_range,
                    aggregate_metric,
                    created_at
                FROM generated_reports
                ORDER BY created_at DESC
                """
            )

            reports = cursor.fetchall()

        for report in reports:
            if report.get("created_at"):
                report["created_at"] = report["created_at"].isoformat()

        return jsonify({
            "reports": reports,
            "total": len(reports)
        }), 200

    except MySQLError as exc:

        return jsonify({
            "error": "Database error",
            "message": str(exc)
        }), 500


# --------------------------------------------------
# GET ONE REPORT
# --------------------------------------------------

@report_bp.route("/<int:report_id>", methods=["GET"])
@login_required
def get_report(report_id):

    try:
        with get_db_cursor() as cursor:

            cursor.execute(
                """
                SELECT *
                FROM generated_reports
                WHERE id = %s
                """,
                (report_id,)
            )

            report = cursor.fetchone()

        if not report:
            return jsonify({
                "error": "Not found",
                "message": "Report does not exist."
            }), 404

        if isinstance(report.get("report_data"), str):
            report["report_data"] = json.loads(report["report_data"])

        if report.get("created_at"):
            report["created_at"] = report["created_at"].isoformat()

        return jsonify(report), 200

    except (MySQLError, ValueError) as exc:

        return jsonify({
            "error": "Database error",
            "message": str(exc)
        }), 500


# --------------------------------------------------
# DELETE REPORT
# --------------------------------------------------

@report_bp.route("/<int:report_id>", methods=["DELETE"])
@login_required
def delete_report(report_id):

    try:
        with get_db_cursor(commit=True) as cursor:

            cursor.execute(
                """
                DELETE FROM generated_reports
                WHERE id = %s
                """,
                (report_id,)
            )

            deleted = cursor.rowcount

        if deleted == 0:
            return jsonify({
                "error": "Not found",
                "message": "Report does not exist."
            }), 404

        return jsonify({
            "message": "Report deleted successfully."
        }), 200

    except MySQLError as exc:

        return jsonify({
            "error": "Database error",
            "message": str(exc)
        }), 500