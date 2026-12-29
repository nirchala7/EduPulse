"""
Complete End-to-End Integration Test Suite for EduPulse
Tests Teacher Portal, Student Portal, Live Polling, RBAC, Reports,
ONNX CNN Inference, and MySQL Persistence.
"""

import io
import os
import sys
import unittest
import uuid

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from app import create_app


class EduPulseCompleteE2ETest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.app.testing = True
        cls.teacher_client = cls.app.test_client()
        cls.student_client = cls.app.test_client()
        cls.unique = uuid.uuid4().hex[:6]

    def test_full_teacher_student_polling_and_portal_workflow(self):
        # 1. Teacher Login (seeded account)
        t_login = self.teacher_client.post("/api/auth/login", json={
            "email": "e.vance@northbridge.edu",
            "password": "demo-access-2026"
        })
        self.assertEqual(t_login.status_code, 200)

        # 2. Teacher Analytics & Existing Dashboard APIs
        ov = self.teacher_client.get("/api/analytics/overview")
        self.assertEqual(ov.status_code, 200)
        self.assertIn("classroom_breakdown", ov.get_json())

        # 3. Create Classroom & Student
        cls_res = self.teacher_client.post("/api/classrooms", json={
            "course_code": f"E2E-{self.unique.upper()}",
            "course_name": "E2E Polling Integration",
            "department": "Computer Science",
            "building": "Turing Hall",
            "room_number": "E-201",
            "capacity": 25,
            "modality": "In-Person"
        })
        self.assertEqual(cls_res.status_code, 201)
        classroom_id = cls_res.get_json()["classroom"]["id"]

        stu_code = f"E2E-STU-{self.unique.upper()}"
        stu_email = f"e2e.stu.{self.unique}@northbridge.edu"
        stu_res = self.teacher_client.post("/api/students", json={
            "student_code": stu_code,
            "full_name": "E2E Student",
            "email": stu_email,
            "cohort": "Sophomore",
            "classroom_id": classroom_id,
            "seat_label": "A1",
            "attendance_rate": 96,
            "standing": "High"
        })
        self.assertEqual(stu_res.status_code, 201)
        student_id = stu_res.get_json()["student"]["id"]
        self.assertNotIn("password_hash", stu_res.get_json()["student"])

        # 4. Monitoring Session Start & Stop
        sess_res = self.teacher_client.post("/api/monitoring/sessions", json={
            "classroom_id": classroom_id,
            "lecture_topic": "E2E Session Lifecycle",
            "auto_start": True
        })
        self.assertEqual(sess_res.status_code, 201)
        session_id = sess_res.get_json()["session"]["id"]
        self.assertEqual(self.teacher_client.post(f"/api/monitoring/sessions/{session_id}/stop").status_code, 200)

        # 5. Teacher Creates & Launches a Poll
        poll_res = self.teacher_client.post("/api/polls", json={
            "classroom_id": classroom_id,
            "question": f"E2E Poll {self.unique}: Which data structure uses FIFO?",
            "options": ["Stack", "Queue", "Binary Tree"],
            "allow_resubmission": False,
            "auto_launch": False
        })
        self.assertEqual(poll_res.status_code, 201)
        poll_id = poll_res.get_json()["poll"]["id"]
        options = poll_res.get_json()["poll"]["options"]
        self.assertEqual(len(options), 3)
        queue_option_id = options[1]["id"]

        launch_res = self.teacher_client.post(f"/api/polls/{poll_id}/launch")
        self.assertEqual(launch_res.status_code, 200)
        self.assertEqual(launch_res.get_json()["poll"]["status"], "active")

        # 6. Student Account Activation & Login
        act_res = self.student_client.post("/api/student/auth/activate", json={
            "student_code": stu_code,
            "email": stu_email,
            "password": "StudentPass123!"
        })
        self.assertEqual(act_res.status_code, 200)

        s_login = self.student_client.post("/api/student/auth/login", json={
            "identifier": stu_email,
            "password": "StudentPass123!"
        })
        self.assertEqual(s_login.status_code, 200)

        # 7. RBAC: Student cannot access teacher-only endpoints
        self.assertEqual(self.student_client.get("/api/students").status_code, 401)
        self.assertEqual(self.student_client.get("/api/polls").status_code, 401)

        # 8. Student sees assigned classroom & active poll
        s_me = self.student_client.get("/api/student/auth/me")
        self.assertEqual(s_me.status_code, 200)
        self.assertEqual(s_me.get_json()["student"]["classroom_id"], classroom_id)

        s_polls = self.student_client.get("/api/student/polls")
        self.assertEqual(s_polls.status_code, 200)
        visible_ids = [p["id"] for p in s_polls.get_json()["polls"]]
        self.assertIn(poll_id, visible_ids)

        # 9. Student submits poll answer
        resp1 = self.student_client.post(f"/api/student/polls/{poll_id}/respond", json={
            "option_id": queue_option_id
        })
        self.assertEqual(resp1.status_code, 201)

        # 10. Duplicate submission prevented (409)
        resp_dup = self.student_client.post(f"/api/student/polls/{poll_id}/respond", json={
            "option_id": options[0]["id"]
        })
        self.assertEqual(resp_dup.status_code, 409)

        # 11. Teacher sees actual response count & percentage
        t_poll = self.teacher_client.get(f"/api/polls/{poll_id}")
        self.assertEqual(t_poll.status_code, 200)
        poll_data = t_poll.get_json()["poll"]
        self.assertEqual(poll_data["total_responses"], 1)
        queue_opt = next(o for o in poll_data["options"] if o["id"] == queue_option_id)
        self.assertEqual(queue_opt["response_count"], 1)
        self.assertEqual(queue_opt["percentage"], 100.0)

        # 12. Teacher closes poll -> closed poll rejects new submissions
        close_res = self.teacher_client.post(f"/api/polls/{poll_id}/close")
        self.assertEqual(close_res.status_code, 200)
        closed_resp = self.student_client.post(f"/api/student/polls/{poll_id}/respond", json={
            "option_id": queue_option_id
        })
        self.assertEqual(closed_resp.status_code, 400)

        # 13. Reports API create, get, delete
        rep_code = f"RPT-E2E-{self.unique.upper()}"
        rep_res = self.teacher_client.post("/api/reports", json={
            "report_code": rep_code,
            "report_title": "E2E Verification Report",
            "report_type": "Executive Overview",
            "course_scope": "all",
            "date_range": "All Time",
            "aggregate_metric": 90.0,
            "report_data": {"total_students": 1}
        })
        self.assertEqual(rep_res.status_code, 201)
        rep_id = rep_res.get_json()["id"]
        self.assertEqual(self.teacher_client.get(f"/api/reports/{rep_id}").status_code, 200)
        self.assertEqual(self.teacher_client.delete(f"/api/reports/{rep_id}").status_code, 200)

        # 14. CNN ONNX Prediction on real FER-2013 image
        img_dir = os.path.join(BASE_DIR, "ml", "FER-2013", "test", "happy")
        img_file = next(f for f in os.listdir(img_dir) if f.lower().endswith((".jpg", ".png")))
        with open(os.path.join(img_dir, img_file), "rb") as f:
            ml_res = self.teacher_client.post(
                "/api/ml/analyze-frame",
                data={"consent_granted": "true", "frame": (io.BytesIO(f.read()), img_file)},
                content_type="multipart/form-data",
            )
        self.assertEqual(ml_res.status_code, 200)
        ml_json = ml_res.get_json()
        self.assertGreaterEqual(ml_json["faces_detected"], 1)
        self.assertFalse(ml_json["image_stored"])

        # 15. Student & Teacher Logout
        self.assertEqual(self.student_client.post("/api/student/auth/logout").status_code, 200)
        self.assertEqual(self.student_client.get("/api/student/auth/me").status_code, 401)
        self.assertEqual(self.teacher_client.post("/api/auth/logout").status_code, 200)
        self.assertEqual(self.teacher_client.get("/api/auth/me").status_code, 401)

        # 16. Cleanup test records (re-login teacher briefly)
        self.teacher_client.post("/api/auth/login", json={
            "email": "e.vance@northbridge.edu",
            "password": "demo-access-2026"
        })
        self.assertEqual(self.teacher_client.delete(f"/api/polls/{poll_id}").status_code, 200)
        self.assertEqual(self.teacher_client.delete(f"/api/students/{student_id}").status_code, 200)
        self.assertEqual(self.teacher_client.delete(f"/api/classrooms/{classroom_id}").status_code, 200)


if __name__ == "__main__":
    unittest.main(verbosity=2)
