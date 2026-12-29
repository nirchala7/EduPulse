# EduPulse Deployment Guide (Vercel Frontend + Hosted Flask Backend + External MySQL)

## Architecture Overview
- **Frontend (Static HTML/CSS/JS + Chart.js):** Deployed on **Vercel**.
- **Backend (Python Flask + OpenCV + ONNX CNN):** Deployed on a persistent Python host (e.g., **Render**, **Railway**, or a VPS) because OpenCV, ONNX models (`backend/models/edupulse_emotion_cnn.onnx`), and stateful Flask sessions exceed Vercel's stateless Python serverless bundle/runtime constraints.
- **Database (MySQL 8.0+):** Hosted externally (e.g., **Aiven for MySQL**, **Railway MySQL**, or **AWS RDS**).

---

## 1. External MySQL Setup
1. Provision a MySQL 8.0+ database (`edupulse_db`).
2. Run the base schema and migration:
   - `backend/schema.sql`
   - `backend/migrations/001_student_portal_and_polls.sql` (or `python backend/run_migration.py`)
3. Optionally seed initial accounts/classrooms via `python backend/seed_db.py`.

---

## 2. Backend Deployment (Render / Railway)
1. Set the root/working directory or use `backend/Procfile`:
   ```text
   web: gunicorn --chdir backend app:app --bind 0.0.0.0:$PORT --workers 2 --timeout 120
   ```
   *(Install `gunicorn` alongside `backend/requirements.txt`.)*
2. Configure these **Environment Variables** on your backend host:
   - `FLASK_ENV=production`
   - `FLASK_DEBUG=false`
   - `SECRET_KEY=<strong-random-64-char-secret>`
   - `DB_HOST=<external-mysql-host>`
   - `DB_PORT=<external-mysql-port>`
   - `DB_USER=<mysql-user>`
   - `DB_PASSWORD=<mysql-password>`
   - `DB_NAME=edupulse_db`
   - `DB_POOL_SIZE=5`
   - `SESSION_COOKIE_SECURE=true`
   - `SESSION_COOKIE_SAMESITE=Lax`
   - `CORS_ORIGINS=https://your-project.vercel.app`

---

## 3. Frontend Deployment (Vercel)
1. Open `vercel.json` and replace `https://YOUR-BACKEND-HOST.onrender.com` in the `/api/:path*` rewrite with your deployed Flask backend URL.
2. Because `js/api.js` automatically uses `/api` in non-localhost environments, all API requests go through Vercel's same-origin `/api/:path*` rewrite—keeping session cookies (`SameSite=Lax`) working reliably without exposing backend credentials.
3. Deploy to Vercel:
   ```bash
   npx vercel --prod
   ```
