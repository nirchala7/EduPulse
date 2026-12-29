"""
Idempotent MySQL Seed Script for EduPulse
Populates initial faculty, classrooms, students, monitoring sessions,
and engagement records if the database is empty.
"""

import os
import sys
from datetime import datetime, timedelta
from werkzeug.security import generate_password_hash

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from db import get_db_cursor


def seed_database():
    with get_db_cursor(commit=True) as cursor:
        cursor.execute("SELECT COUNT(*) AS cnt FROM teachers")
        if cursor.fetchone()["cnt"] == 0:
            teachers = [
                ("Dr. Elena Vance", "e.vance@northbridge.edu", "Northbridge University", generate_password_hash("demo-access-2026"), "Academic Dean"),
                ("Prof. Marcus Reid", "m.reid@northbridge.edu", "Northbridge University", generate_password_hash("demo-access-2026"), "Senior Instructor"),
                ("Prof. Clara Morales", "c.morales@northbridge.edu", "Northbridge University", generate_password_hash("demo-access-2026"), "Academic Advisor"),
            ]
            cursor.executemany(
                "INSERT INTO teachers (full_name, email, institution_name, password_hash, role) VALUES (%s, %s, %s, %s, %s)",
                teachers,
            )

        cursor.execute("SELECT id, email FROM teachers")
        teacher_map = {r["email"]: r["id"] for r in cursor.fetchall()}
        default_tid = teacher_map.get("e.vance@northbridge.edu") or next(iter(teacher_map.values()))
        reid_tid = teacher_map.get("m.reid@northbridge.edu", default_tid)
        morales_tid = teacher_map.get("c.morales@northbridge.edu", default_tid)

        cursor.execute("SELECT COUNT(*) AS cnt FROM classrooms")
        if cursor.fetchone()["cnt"] == 0:
            classrooms = [
                ("CS-204", "Data Structures & Algorithms", "Computer Science", "Turing Hall", "B-204", 48, "In-Person + Capture", "Mon / Wed / Fri • 10:00 AM", reid_tid),
                ("BIO-112", "Cellular & Molecular Biology", "Biological Sciences", "Pasteur Science Center", "Lab 108", 40, "Hybrid Lab Seminar", "Tue / Thu • 11:30 AM", default_tid),
                ("ECON-301", "Macroeconomic Policy & Modeling", "Economics", "Founders Hall", "Room 302", 45, "Tiered Lecture", "Mon / Wed • 01:30 PM", default_tid),
                ("PSY-215", "Cognitive Psychology", "Psychology", "Alder Humanities", "Room 114", 50, "Interactive Seminar", "Tue / Thu • 02:00 PM", morales_tid),
                ("MATH-220", "Linear Algebra & Optimization", "Mathematics", "Newton Hall", "Room 405", 40, "In-Person Lecture", "Mon / Wed / Fri • 09:00 AM", default_tid),
                ("ENG-180", "Technical & Academic Rhetoric", "Humanities", "Liberal Arts Wing", "Room 209", 30, "Roundtable Workshop", "Tue / Thu • 09:30 AM", default_tid),
            ]
            cursor.executemany(
                """
                INSERT INTO classrooms
                    (course_code, course_name, department, building, room_number, capacity, modality, schedule_label, teacher_id)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                classrooms,
            )

        cursor.execute("SELECT id, course_code FROM classrooms")
        room_map = {r["course_code"]: r["id"] for r in cursor.fetchall()}

        cursor.execute("SELECT COUNT(*) AS cnt FROM students")
        if cursor.fetchone()["cnt"] == 0:
            students = [
                ("STU-1042", "Aarav Patel", "a.patel@northbridge.edu", "Sophomore", room_map["CS-204"], "A1", 98.0, "High"),
                ("STU-1048", "Maya Lin", "m.lin@northbridge.edu", "Junior", room_map["PSY-215"], "A2", 96.0, "High"),
                ("STU-1053", "Liam O'Connor", "l.oconnor@northbridge.edu", "Sophomore", room_map["CS-204"], "A3", 79.0, "At Risk"),
                ("STU-1061", "Sofia Rodriguez", "s.rodriguez@northbridge.edu", "Freshman", room_map["BIO-112"], "A4", 95.0, "High"),
                ("STU-1069", "Noah Takahashi", "n.takahashi@northbridge.edu", "Junior", room_map["ECON-301"], "B1", 88.0, "Moderate"),
                ("STU-1074", "Zara Al-Mansoor", "z.almansoor@northbridge.edu", "Senior", room_map["CS-204"], "B2", 100.0, "High"),
                ("STU-1081", "Ethan Brooks", "e.brooks@northbridge.edu", "Sophomore", room_map["MATH-220"], "B3", 74.0, "At Risk"),
                ("STU-1088", "Chloe Dubois", "c.dubois@northbridge.edu", "Junior", room_map["PSY-215"], "B4", 92.0, "High"),
                ("STU-1095", "Daniel Kim", "d.kim@northbridge.edu", "Sophomore", room_map["CS-204"], "C1", 90.0, "Moderate"),
                ("STU-1102", "Amara Nwosu", "a.nwosu@northbridge.edu", "Freshman", room_map["BIO-112"], "C2", 96.0, "High"),
                ("STU-1110", "Lucas Fernandez", "l.fernandez@northbridge.edu", "Senior", room_map["ECON-301"], "C3", 81.0, "At Risk"),
                ("STU-1118", "Hannah Becker", "h.becker@northbridge.edu", "Freshman", room_map["ENG-180"], "C4", 94.0, "High"),
                ("STU-1124", "Mateo Silva", "m.silva@northbridge.edu", "Junior", room_map["CS-204"], "D1", 86.0, "Moderate"),
                ("STU-1131", "Grace Chen", "g.chen@northbridge.edu", "Sophomore", room_map["MATH-220"], "D2", 95.0, "High"),
            ]
            cursor.executemany(
                """
                INSERT INTO students
                    (student_code, full_name, email, cohort, classroom_id, seat_label, attendance_rate, standing)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                students,
            )

        cursor.execute("SELECT COUNT(*) AS cnt FROM monitoring_sessions")
        if cursor.fetchone()["cnt"] == 0:
            now = datetime.now()
            sessions = [
                (room_map["CS-204"], reid_tid, "AVL Tree Rotations & Height Balance", "active", now - timedelta(minutes=34), None, "Live lecture capture + concept polls"),
                (room_map["BIO-112"], default_tid, "ATP Synthase & Oxidative Phosphorylation", "active", now - timedelta(minutes=22), None, "Hybrid lab seminar"),
                (room_map["PSY-215"], morales_tid, "Working Memory & Dual-Task Interference", "active", now - timedelta(minutes=18), None, "Interactive seminar polls"),
                (room_map["MATH-220"], default_tid, "Singular Value Decomposition Applications", "completed", now - timedelta(days=1, hours=2), now - timedelta(days=1, hours=1), "Morning lecture block"),
                (room_map["ENG-180"], default_tid, "Peer Critique of Empirical Abstracts", "completed", now - timedelta(days=2, hours=3), now - timedelta(days=2, hours=2), "Roundtable peer review"),
                (room_map["ECON-301"], default_tid, "IS-LM Monetary Transmission Channels", "scheduled", None, None, "Upcoming afternoon block"),
            ]
            cursor.executemany(
                """
                INSERT INTO monitoring_sessions
                    (classroom_id, teacher_id, lecture_topic, status, started_at, ended_at, notes)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                """,
                sessions,
            )

        cursor.execute("SELECT id, classroom_id FROM monitoring_sessions")
        session_rows = cursor.fetchall()
        cursor.execute("SELECT COUNT(*) AS cnt FROM engagement_records")
        if cursor.fetchone()["cnt"] == 0 and session_rows:
            now = datetime.now()
            records = []
            for idx, s in enumerate(session_rows):
                for day_offset in range(4):
                    att = round(78 + ((idx * 3 + day_offset * 4) % 18), 2)
                    part = round(72 + ((idx * 4 + day_offset * 3) % 20), 2)
                    state = "focused" if att >= 82 else "active" if att >= 75 else "distracted"
                    records.append((
                        s["id"],
                        None,
                        att,
                        part,
                        state,
                        28,
                        4,
                        2,
                        "manual",
                        "Initial classroom observation log",
                        now - timedelta(days=day_offset, minutes=10 * (idx + 1)),
                    ))
            cursor.executemany(
                """
                INSERT INTO engagement_records
                    (session_id, student_id, attention_score, participation_score, engagement_state,
                     focused_count, distracted_count, away_count, source_type, notes, recorded_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                records,
            )
    print("Database seed check complete.")


if __name__ == "__main__":
    seed_database()
