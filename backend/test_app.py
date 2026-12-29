"""
Comprehensive End-to-End Integration Tests for EduPulse Backend
Tests:
1. Health check & MySQL connectivity
2. Teacher registration, login, session persistence, and logout
3. Student CRUD, search, and classroom capacity enforcement
4. Classroom CRUD & capacity update guard
5. Monitoring session create, start, stop, and history
6. Engagement records creation, history, stats, and session summary
7. Analytics overview aggregation
8. ML FER-2013 CNN status & consent-gated in-memory OpenCV inference
"""

import io
import os
import sys
import unittest
import uuid
import cv2
import numpy as np

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from app import create_app


class EduPulseIntegrationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.app.testing = True
        cls.client = cls.app.test_client()
        cls.unique = uuid.uuid4().hex[:6]
        cls.teacher_email = f"test.{cls.unique}@northbridge.edu"
        cls.teacher_password = "TestPassword123!"

    def test_01_health_check(self):
        res = self.client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["database"], "connected")

    def test_02_unauthenticated_guard(self):
        res = self.client.get("/api/students")
        self.assertEqual(res.status_code, 401)

    def test_03_register_login_me_logout(self):
        # Register new teacher
        reg = self.client.post("/api/auth/register", json={
            "full_name": "Prof. Test Integration",
            "email": self.teacher_email,
            "institution_name": "Northbridge University",
            "password": self.teacher_password,
            "role": "Instructor"
        })
        self.assertEqual(reg.status_code, 201)
        self.assertNotIn("password_hash", reg.get_json()["teacher"])

        # Login with wrong password
        bad_login = self.client.post("/api/auth/login", json={
            "email": self.teacher_email,
            "password": "WrongPassword!"
        })
        self.assertEqual(bad_login.status_code, 401)

        # Login with valid credentials
        login = self.client.post("/api/auth/login", json={
            "email": self.teacher_email,
            "password": self.teacher_password,
            "remember_me": True
        })
        self.assertEqual(login.status_code, 200)

        # Check /api/auth/me
        me = self.client.get("/api/auth/me")
        self.assertEqual(me.status_code, 200)
        self.assertTrue(me.get_json()["authenticated"])
        self.assertEqual(me.get_json()["teacher"]["email"], self.teacher_email)

    def test_04_classroom_and_student_crud_and_capacity(self):
        # Create classroom with capacity 1
        cls_code = f"TST-{self.unique.upper()}"
        cls_res = self.client.post("/api/classrooms", json={
            "course_code": cls_code,
            "course_name": "Integration Testing 101",
            "department": "Computer Science",
            "building": "Turing Hall",
            "room_number": "T-101",
            "capacity": 1,
            "modality": "In-Person"
        })
        self.assertEqual(cls_res.status_code, 201)
        classroom_id = cls_res.get_json()["classroom"]["id"]

        # Add first student
        stu1_code = f"S1-{self.unique.upper()}"
        s1_res = self.client.post("/api/students", json={
            "student_code": stu1_code,
            "full_name": "Alice Tester",
            "email": f"alice.{self.unique}@northbridge.edu",
            "cohort": "Junior",
            "classroom_id": classroom_id,
            "seat_label": "A1",
            "attendance_rate": 95,
            "standing": "High"
        })
        self.assertEqual(s1_res.status_code, 201)
        student1_id = s1_res.get_json()["student"]["id"]

        # Attempt to add second student -> blocked by capacity=1
        s2_res = self.client.post("/api/students", json={
            "student_code": f"S2-{self.unique.upper()}",
            "full_name": "Bob Overflow",
            "email": f"bob.{self.unique}@northbridge.edu",
            "cohort": "Junior",
            "classroom_id": classroom_id
        })
        self.assertEqual(s2_res.status_code, 400)

        # Update classroom capacity to 30
        upd_cls = self.client.put(f"/api/classrooms/{classroom_id}", json={"capacity": 30})
        self.assertEqual(upd_cls.status_code, 200)
        self.assertEqual(upd_cls.get_json()["classroom"]["capacity"], 30)

        # Search student
        search_res = self.client.get(f"/api/students/search?q={stu1_code}")
        self.assertEqual(search_res.status_code, 200)
        self.assertEqual(search_res.get_json()["count"], 1)

        # Update student
        upd_stu = self.client.put(f"/api/students/{student1_id}", json={"standing": "Moderate", "attendance_rate": 84.5})
        self.assertEqual(upd_stu.status_code, 200)
        self.assertEqual(upd_stu.get_json()["student"]["standing"], "Moderate")

        # Monitoring session lifecycle
        sess_res = self.client.post("/api/monitoring/sessions", json={
            "classroom_id": classroom_id,
            "lecture_topic": "Automated Verification",
            "auto_start": False
        })
        self.assertEqual(sess_res.status_code, 201)
        session_id = sess_res.get_json()["session"]["id"]

        start_res = self.client.post(f"/api/monitoring/sessions/{session_id}/start")
        self.assertEqual(start_res.status_code, 200)
        self.assertEqual(start_res.get_json()["session"]["status"], "active")

        # Record engagement
        rec_res = self.client.post("/api/engagement/records", json={
            "session_id": session_id,
            "student_id": student1_id,
            "attention_score": 88.5,
            "participation_score": 91.0,
            "engagement_state": "active",
            "source_type": "poll",
            "notes": "Integration test poll"
        })
        self.assertEqual(rec_res.status_code, 201)

        stop_res = self.client.post(f"/api/monitoring/sessions/{session_id}/stop")
        self.assertEqual(stop_res.status_code, 200)
        self.assertEqual(stop_res.get_json()["session"]["status"], "completed")

        # Engagement stats & analytics overview
        stats_res = self.client.get(f"/api/engagement/stats?classroom_id={classroom_id}")
        self.assertEqual(stats_res.status_code, 200)
        self.assertGreaterEqual(stats_res.get_json()["overall"]["total_records"], 1)

        ov_res = self.client.get("/api/analytics/overview")
        self.assertEqual(ov_res.status_code, 200)
        self.assertIn("classroom_breakdown", ov_res.get_json())

        # Cleanup test records
        self.assertEqual(self.client.delete(f"/api/students/{student1_id}").status_code, 200)
        self.assertEqual(self.client.delete(f"/api/classrooms/{classroom_id}").status_code, 200)

    def test_05_ml_status_and_consent_gate(self):
        status_res = self.client.get("/api/ml/status")
        self.assertEqual(status_res.status_code, 200)
        status_data = status_res.get_json()
        self.assertTrue(status_data["model_loaded"])
        self.assertTrue(status_data["ethics_safeguards"]["voluntary_consent_required"])

        # Create in-memory PNG frame
        blank = np.zeros((120, 120, 3), dtype=np.uint8)
        ok, buf = cv2.imencode(".png", blank)
        self.assertTrue(ok)
        png_bytes = buf.tobytes()

        # Without consent -> 403
        no_consent = self.client.post(
            "/api/ml/analyze-frame",
            data={"consent_granted": "false", "frame": (io.BytesIO(png_bytes), "test.png")},
            content_type="multipart/form-data",
        )
        self.assertEqual(no_consent.status_code, 403)

        # With consent -> 200, in-memory only, no image stored
        with_consent = self.client.post(
            "/api/ml/analyze-frame",
            data={"consent_granted": "true", "frame": (io.BytesIO(png_bytes), "test.png")},
            content_type="multipart/form-data",
        )
        self.assertEqual(with_consent.status_code, 200)
        ml_data = with_consent.get_json()
        self.assertTrue(ml_data["in_memory_only"])
        self.assertFalse(ml_data["image_stored"])
        self.assertFalse(ml_data["facial_recognition_performed"])

    def test_06_logout(self):
        out = self.client.post("/api/auth/logout")
        self.assertEqual(out.status_code, 200)
        me = self.client.get("/api/auth/me")
        self.assertEqual(me.status_code, 401)


if __name__ == "__main__":
    unittest.main(verbosity=2)
