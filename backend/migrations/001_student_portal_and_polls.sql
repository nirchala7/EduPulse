-- ============================================================================
-- EduPulse Migration 001: Student Portal Authentication & Live Polling Tables
-- Preserves all existing records in teachers, students, classrooms,
-- monitoring_sessions, engagement_records, and generated_reports.
-- ============================================================================

USE edupulse_db;

-- 1. Add password_hash column to existing students table (if not already present)
-- Note: Executed safely by run_migration.py with column existence check.
-- ALTER TABLE students ADD COLUMN password_hash VARCHAR(255) NULL DEFAULT NULL AFTER email;

-- 2. Polls table (created by teachers for a specific classroom)
CREATE TABLE IF NOT EXISTS polls (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  classroom_id INT UNSIGNED NOT NULL,
  teacher_id INT UNSIGNED NOT NULL,
  question VARCHAR(500) NOT NULL,
  status ENUM('draft', 'active', 'closed') NOT NULL DEFAULT 'draft',
  allow_resubmission TINYINT(1) NOT NULL DEFAULT 0,
  launched_at DATETIME DEFAULT NULL,
  closed_at DATETIME DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_polls_classroom
    FOREIGN KEY (classroom_id) REFERENCES classrooms(id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  CONSTRAINT fk_polls_teacher
    FOREIGN KEY (teacher_id) REFERENCES teachers(id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  INDEX idx_polls_classroom_status (classroom_id, status),
  INDEX idx_polls_teacher (teacher_id)
) ENGINE=InnoDB;

-- 3. Poll options table
CREATE TABLE IF NOT EXISTS poll_options (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  poll_id INT UNSIGNED NOT NULL,
  option_text VARCHAR(255) NOT NULL,
  option_order SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_poll_options_poll
    FOREIGN KEY (poll_id) REFERENCES polls(id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  INDEX idx_poll_options_poll (poll_id)
) ENGINE=InnoDB;

-- 4. Poll responses table (unique constraint prevents duplicate submissions)
CREATE TABLE IF NOT EXISTS poll_responses (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  poll_id INT UNSIGNED NOT NULL,
  option_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_poll_resp_poll
    FOREIGN KEY (poll_id) REFERENCES polls(id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  CONSTRAINT fk_poll_resp_option
    FOREIGN KEY (option_id) REFERENCES poll_options(id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  CONSTRAINT fk_poll_resp_student
    FOREIGN KEY (student_id) REFERENCES students(id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  UNIQUE KEY uq_poll_student_response (poll_id, student_id),
  INDEX idx_poll_resp_poll (poll_id),
  INDEX idx_poll_resp_student (student_id)
) ENGINE=InnoDB;
