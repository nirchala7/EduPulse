# EduPulse Backend (Python Flask + MySQL)

REST API backend for the **EduPulse – Student Engagement Monitoring System**.
All backend files live inside the `backend/` folder without modifying existing frontend files.

> **Important Scope Note:** Facial recognition and AI inference are not implemented in this build. Engagement indicators stored via `/api/engagement/records` reflect explicitly submitted observations (`manual`, `poll`, or future CV module inputs via `services/engagement_analyzer.py`).

---

## Project Structure

```text
backend/
├── app.py                          # Flask app factory, CORS, error handlers, health check
├── config.py                       # Environment-based configuration
├── db.py                           # MySQL connection pool & cursor context manager
├── schema.sql                      # MySQL tables, primary keys, and foreign keys
├── requirements.txt                # Python dependencies
├── .env.example                    # Environment variable template
├── routes/
│   ├── auth_routes.py              # Teacher register, login, logout, session check
│   ├── student_routes.py           # Student CRUD & search endpoints
│   ├── classroom_routes.py         # Classrooms & monitoring session start/stop/history
│   └── engagement_routes.py        # Store engagement records, history & aggregate stats
├── services/
│   └── engagement_analyzer.py      # Modular hook for future OpenCV / AI integration
└── utils/
    └── validators.py               # Input validation, serialization & @login_required
```

---

## Installation Instructions

### 1. Prerequisites
- **Python 3.10+**
- **MySQL Server 8.0+** (or MariaDB 10.6+)

### 2. Create the MySQL Database & Tables
Run `schema.sql` using your MySQL client:

```bash
mysql -u root -p < backend/schema.sql
```

*(On Windows PowerShell, you can run `Get-Content backend\schema.sql | mysql -u root -p` or execute `backend/schema.sql` inside MySQL Workbench.)*

This creates the `edupulse_db` database and the 5 relational tables:
- `teachers`
- `classrooms`
- `students`
- `monitoring_sessions`
- `engagement_records`

### 3. Set Up Python Virtual Environment & Dependencies
From the project root or `backend/` folder:

```bash
cd backend
python -m venv venv
```

Activate the virtual environment:
- **Windows PowerShell:** `.\venv\Scripts\Activate.ps1`
- **Windows CMD:** `venv\Scripts\activate.bat`
- **macOS / Linux:** `source venv/bin/activate`

Install dependencies:

```bash
pip install -r requirements.txt
```

### 4. Configure Environment Variables
Copy `.env.example` to `.env` inside `backend/`:

```bash
copy .env.example .env
```

Edit `backend/.env` with your MySQL credentials and a strong `SECRET_KEY`:

```ini
FLASK_ENV=development
FLASK_DEBUG=true
PORT=5000
SECRET_KEY=replace-with-a-random-secret-key

DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=edupulse_db
DB_POOL_SIZE=5

CORS_ORIGINS=http://127.0.0.1:5500,http://localhost:5500,http://127.0.0.1:8080,http://localhost:8080
```

### 5. Run the Flask Application
Inside `backend/` (with the virtual environment activated):

```bash
python app.py
```

The API server starts at `http://127.0.0.1:5000`.
Verify health at: `GET http://127.0.0.1:5000/api/health`

---

## REST API Endpoints

### Authentication (`/api/auth`)
- `POST /api/auth/register` — Register teacher (`full_name`, `email`, `institution_name`, `password`, optional `role`)
- `POST /api/auth/login` — Login (`email`, `password`, optional `remember_me`) -> sets signed HTTP-only session cookie
- `POST /api/auth/logout` — Clears active teacher session
- `GET /api/auth/me` — Returns current signed-in teacher profile

### Student Management (`/api/students`) *(requires login session)*
- `GET /api/students` — List all students (optional `?q=`, `?classroom_id=`, `?cohort=`, `?standing=`)
- `GET /api/students/search?q=...` — Search students by name, email, student code, or course code
- `GET /api/students/<id>` — Get student by ID
- `POST /api/students` — Add student (`student_code`, `full_name`, `email`, optional `cohort`, `classroom_id`, `seat_label`, `attendance_rate`, `standing`)
- `PUT / PATCH /api/students/<id>` — Update student fields
- `DELETE /api/students/<id>` — Delete student

### Classrooms & Monitoring Sessions (`/api`) *(requires login session)*
- `GET /api/classrooms` — List classrooms
- `POST /api/classrooms` — Create classroom (`course_code`, `course_name`, `department`, `building`, `room_number`, `capacity`, `modality`)
- `POST /api/monitoring/sessions` — Create session (`classroom_id`, `lecture_topic`, optional `auto_start: true`)
- `POST /api/monitoring/sessions/<id>/start` — Start session and record `started_at`
- `POST /api/monitoring/sessions/<id>/stop` — Stop session and record `ended_at`
- `GET /api/monitoring/sessions` — Retrieve session history (optional `?classroom_id=`, `?teacher_id=`, `?status=`)
- `GET /api/monitoring/sessions/<id>` — Retrieve single session details

### Engagement Records (`/api/engagement`) *(requires login session)*
- `POST /api/engagement/records` — Store engagement record (`session_id`, `attention_score`, optional `student_id`, `participation_score`, `engagement_state`, `focused_count`, `distracted_count`, `away_count`, `source_type`, `recorded_at`, `notes`)
- `GET /api/engagement/records` — Retrieve engagement history (optional `?session_id=`, `?student_id=`, `?classroom_id=`, `?from=`, `?to=`, `?limit=`)
- `GET /api/engagement/stats` — Aggregate engagement statistics overall and per classroom
- `GET /api/engagement/sessions/<id>/summary` — Aggregate engagement summary for one session

---

## Connecting the Existing Frontend

Serve the root frontend directory over HTTP (for example using VS Code **Live Server** on port `5500` or `python -m http.server 8080` from the project root) so browser cookies work across requests to `http://127.0.0.1:5000`.

In frontend `fetch()` calls, include `credentials: "include"` so Flask session cookies are sent automatically:

```javascript
const response = await fetch("http://127.0.0.1:5000/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  credentials: "include",
  body: JSON.stringify({ email, password, remember_me: true })
});
```
