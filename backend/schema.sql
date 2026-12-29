-- ============================================================================
-- EduPulse — Student Engagement Monitoring System
-- MySQL Relational Database Schema
-- ============================================================================

CREATE DATABASE IF NOT EXISTS edupulse_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE edupulse_db;

-- 1. Teachers / Faculty Accounts
CREATE TABLE IF NOT EXISTS teachers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  institution_name VARCHAR(180) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(60) NOT NULL DEFAULT 'Instructor',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_teachers_email (email)
) ENGINE=InnoDB;

-- 2. Classrooms / Course Sections
CREATE TABLE IF NOT EXISTS classrooms (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  course_code VARCHAR(32) NOT NULL UNIQUE,
  course_name VARCHAR(160) NOT NULL,
  department VARCHAR(100) NOT NULL,
  building VARCHAR(100) NOT NULL,
  room_number VARCHAR(40) NOT NULL,
  capacity SMALLINT UNSIGNED NOT NULL DEFAULT 40,
  modality VARCHAR(80) NOT NULL DEFAULT 'In-Person',
  schedule_label VARCHAR(120) DEFAULT NULL,
  teacher_id INT UNSIGNED DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_classrooms_teacher
    FOREIGN KEY (teacher_id) REFERENCES teachers(id)
    ON DELETE SET NULL
    ON UPDATE CASCADE,
  INDEX idx_classrooms_course_code (course_code),
  INDEX idx_classrooms_teacher (teacher_id)
) ENGINE=InnoDB;

-- 3. Students Roster
CREATE TABLE IF NOT EXISTS students (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_code VARCHAR(32) NOT NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  cohort ENUM('Freshman', 'Sophomore', 'Junior', 'Senior', 'Graduate') NOT NULL DEFAULT 'Freshman',
  classroom_id INT UNSIGNED DEFAULT NULL,
  seat_label VARCHAR(20) DEFAULT NULL,
  attendance_rate DECIMAL(5,2) NOT NULL DEFAULT 100.00,
  standing ENUM('High', 'Moderate', 'At Risk') NOT NULL DEFAULT 'High',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_students_classroom
    FOREIGN KEY (classroom_id) REFERENCES classrooms(id)
    ON DELETE SET NULL
    ON UPDATE CASCADE,
  INDEX idx_students_name (full_name),
  INDEX idx_students_classroom (classroom_id),
  INDEX idx_students_standing (standing)
) ENGINE=InnoDB;

-- 4. Classroom Monitoring Sessions
CREATE TABLE IF NOT EXISTS monitoring_sessions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  classroom_id INT UNSIGNED NOT NULL,
  teacher_id INT UNSIGNED NOT NULL,
  lecture_topic VARCHAR(200) NOT NULL,
  status ENUM('scheduled', 'active', 'completed', 'cancelled') NOT NULL DEFAULT 'scheduled',
  started_at DATETIME DEFAULT NULL,
  ended_at DATETIME DEFAULT NULL,
  notes TEXT DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_sessions_classroom
    FOREIGN KEY (classroom_id) REFERENCES classrooms(id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  CONSTRAINT fk_sessions_teacher
    FOREIGN KEY (teacher_id) REFERENCES teachers(id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  INDEX idx_sessions_classroom_status (classroom_id, status),
  INDEX idx_sessions_teacher (teacher_id),
  INDEX idx_sessions_started_at (started_at)
) ENGINE=InnoDB;

-- 5. Session & Student Engagement Records
CREATE TABLE IF NOT EXISTS engagement_records (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED DEFAULT NULL,
  attention_score DECIMAL(5,2) NOT NULL,
  participation_score DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  engagement_state ENUM('focused', 'active', 'distracted', 'away') NOT NULL DEFAULT 'focused',
  focused_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  distracted_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  away_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  source_type VARCHAR(40) NOT NULL DEFAULT 'manual',
  notes VARCHAR(255) DEFAULT NULL,
  recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_engagement_session
    FOREIGN KEY (session_id) REFERENCES monitoring_sessions(id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  CONSTRAINT fk_engagement_student
    FOREIGN KEY (student_id) REFERENCES students(id)
    ON DELETE SET NULL
    ON UPDATE CASCADE,
  INDEX idx_engagement_session_time (session_id, recorded_at),
  INDEX idx_engagement_student (student_id),
  INDEX idx_engagement_recorded_at (recorded_at)
) ENGINE=InnoDB;
