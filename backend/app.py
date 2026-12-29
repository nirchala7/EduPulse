
"""
EduPulse — Student Engagement Monitoring System (Backend API)
Main Flask application entrypoint and blueprint registration.
"""

from flask import Flask, jsonify
from flask_cors import CORS

from config import Config
from db import check_db_health

from routes.auth_routes import auth_bp
from routes.student_routes import student_bp
from routes.classroom_routes import classroom_bp
from routes.engagement_routes import engagement_bp
from routes.analytics_routes import analytics_bp
from routes.ml_routes import ml_bp
from routes.report_routes import report_bp
from routes.student_auth_routes import student_auth_bp
from routes.poll_routes import poll_bp


def create_app() -> Flask:
    """Create and configure the Flask application instance."""

    app = Flask(__name__)
    app.config.from_object(Config)

    # Existing allowed origins
    allowed_origins = list(Config.CORS_ORIGINS or [])

    # Allow local EduPulse frontend ports
    additional_origins = [
        "http://127.0.0.1:5500",
        "http://localhost:5500",
        "http://127.0.0.1:5501",
        "http://localhost:5501",
    ]

    for origin in additional_origins:
        if origin not in allowed_origins:
            allowed_origins.append(origin)

    # Enable CORS with credentials
    CORS(
        app,
        origins=allowed_origins,
        supports_credentials=True,
    )

    # Register feature blueprints
    app.register_blueprint(auth_bp)
    app.register_blueprint(student_bp)
    app.register_blueprint(classroom_bp)
    app.register_blueprint(engagement_bp)
    app.register_blueprint(analytics_bp)
    app.register_blueprint(ml_bp)
    app.register_blueprint(report_bp)
    app.register_blueprint(student_auth_bp)
    app.register_blueprint(poll_bp)

    # Health check
    @app.route("/api/health", methods=["GET"])
    def health_check():
        db_ok = check_db_health()

        status_code = 200 if db_ok else 503

        return jsonify({
            "service": "EduPulse Backend API",
            "status": "ok" if db_ok else "degraded",
            "database": "connected" if db_ok else "unreachable",
        }), status_code

    # Global JSON error handlers
    @app.errorhandler(400)
    def bad_request(err):
        return jsonify({
            "error": "Bad request",
            "message": str(err)
        }), 400

    @app.errorhandler(404)
    def not_found(err):
        return jsonify({
            "error": "Not found",
            "message": "Requested endpoint does not exist."
        }), 404

    @app.errorhandler(405)
    def method_not_allowed(err):
        return jsonify({
            "error": "Method not allowed",
            "message": "HTTP method not allowed for this route."
        }), 405

    @app.errorhandler(500)
    def internal_error(err):
        return jsonify({
            "error": "Internal server error",
            "message": "An unexpected error occurred."
        }), 500

    return app


app = create_app()


if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=Config.PORT,
        debug=Config.DEBUG
    )
