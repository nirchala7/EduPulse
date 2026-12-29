"""
ML Facial Expression Estimation Routes Blueprint
Exposes privacy-preserving FER-2013 CNN inference & model status endpoints.
"""

import base64
from flask import Blueprint, jsonify, request

from services.engagement_analyzer import analyzer_service
from utils.validators import login_required

ml_bp = Blueprint("ml", __name__, url_prefix="/api/ml")


@ml_bp.route("/status", methods=["GET"])
@login_required
def ml_status():
    """Return FER-2013 CNN model readiness and ethical safeguard metadata."""
    return jsonify(analyzer_service.get_status()), 200


@ml_bp.route("/analyze-frame", methods=["POST"])
@login_required
def analyze_frame():
    """
    Analyze a single voluntarily submitted image frame in-memory.
    Accepts either multipart/form-data (`frame` file + `consent_granted`)
    or JSON (`image_base64` + `consent_granted`).
    """
    frame_bytes = None
    consent_granted = False

    if request.content_type and "multipart/form-data" in request.content_type:
        consent_raw = (request.form.get("consent_granted") or "").strip().lower()
        consent_granted = consent_raw in {"true", "1", "yes", "on"}
        uploaded = request.files.get("frame")
        if uploaded:
            frame_bytes = uploaded.read()
    else:
        data = request.get_json(silent=True) or {}
        consent_granted = bool(data.get("consent_granted", False))
        b64 = data.get("image_base64") or ""
        if "," in b64:
            b64 = b64.split(",", 1)[1]
        if b64:
            try:
                frame_bytes = base64.b64decode(b64)
            except Exception:
                return jsonify({"error": "Validation error", "message": "Invalid base64 image payload."}), 400

    if not consent_granted:
        return jsonify({
            "error": "Consent required",
            "message": "Voluntary consent (consent_granted=true) is required to run facial-expression estimation."
        }), 403

    if not frame_bytes:
        return jsonify({
            "error": "Validation error",
            "message": "Please provide an image frame via 'frame' file upload or 'image_base64'."
        }), 400

    try:
        result = analyzer_service.analyze_frame(frame_bytes, consent_granted=True)
        return jsonify(result), 200
    except PermissionError as exc:
        return jsonify({"error": "Consent required", "message": str(exc)}), 403
    except ValueError as exc:
        return jsonify({"error": "Validation error", "message": str(exc)}), 400
    except Exception as exc:
        return jsonify({
            "error": "Inference error",
            "message": "Unable to process frame.",
            "detail": str(exc),
        }), 500
