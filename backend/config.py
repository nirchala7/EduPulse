"""
EduPulse Backend Configuration
Loads all application and MySQL database settings from environment variables.
"""

import os
from datetime import timedelta
from dotenv import load_dotenv

# Load variables from backend/.env if present
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, ".env"))


class Config:
    """Centralized configuration loaded from environment variables."""

    SECRET_KEY = os.environ.get("SECRET_KEY", "dev-only-change-in-production")
    DEBUG = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
    PORT = int(os.environ.get("PORT", "5000"))

    # MySQL connection parameters
    DB_HOST = os.environ.get("DB_HOST", "127.0.0.1")
    DB_PORT = int(os.environ.get("DB_PORT", "3306"))
    DB_USER = os.environ.get("DB_USER", "root")
    DB_PASSWORD = os.environ.get("DB_PASSWORD", "")
    DB_NAME = os.environ.get("DB_NAME", "edupulse_db")
    DB_POOL_SIZE = int(os.environ.get("DB_POOL_SIZE", "5"))

    # Session cookie configuration for browser frontend integration
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SECURE = os.environ.get("SESSION_COOKIE_SECURE", "false").lower() == "true"
    SESSION_COOKIE_SAMESITE = os.environ.get("SESSION_COOKIE_SAMESITE", "Lax")
    PERMANENT_SESSION_LIFETIME = timedelta(hours=12)

    # Allowed frontend origins for Flask-CORS
    CORS_ORIGINS = [
        origin.strip()
        for origin in os.environ.get(
            "CORS_ORIGINS",
            "http://127.0.0.1:5500,http://localhost:5500,http://127.0.0.1:8080,http://localhost:8080",
        ).split(",")
        if origin.strip()
    ]
