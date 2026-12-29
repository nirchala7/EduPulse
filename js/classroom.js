
/* ==========================================================================
   EduPulse — Classroom Monitoring Center Controller
   Flask + MySQL + ML
   No fabricated scores or attendance-based attention estimates.
   ========================================================================== */

document.addEventListener('DOMContentLoaded', async () => {
  const App = window.EduPulseApp;
  const API = window.EduPulseAPI;
  const Charts = window.EduPulseCharts;

  if (!App || !API || !Charts) {
    console.error('EduPulse App, API, or Charts is unavailable.');
    return;
  }

  App.initShell('classroom');

  const user = await App.requireAuth();
  if (!user) return;

  const $ = id => document.getElementById(id);

  const courseSelect = $('classroomCourseSelect');
  const roomQuickTabs = $('roomQuickTabs');
  const roomInfoGrid = $('roomInfoGrid');
  const gridEl = $('classroomGrid');
  const eventLogEl = $('classroomEventLog');
  const sessionHistoryBody = $('sessionHistoryBody');
  const toggleBtn = $('toggleMonitorBtn');
  const launchPollBtn = $('launchPollBtn');
  const liveBadge = $('sessionLiveBadge');
  const timerEl = $('sessionTimerVal');

  const stateButtons = document.querySelectorAll('.segmented-btn[data-state]');
  const viewButtons = document.querySelectorAll('.segmented-btn[data-view]');

  let classrooms = [];
  let students = [];
  let sessions = [];
  let engagementRecords = [];

  let selectedCourse = 'all';
  let selectedState = 'all';
  let viewMode = 'table';
  let currentSession = null;

  const paramCourse = new URLSearchParams(location.search).get('course');

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[char]);
  }

  function numericScore(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function recordTime(record) {
    const value = new Date(record?.recorded_at || '').getTime();
    return Number.isFinite(value) ? value : 0;
  }

  function formatDuration(startedAt) {
    if (!startedAt) return '00:00';

    const start = new Date(startedAt).getTime();
    if (!Number.isFinite(start)) return '00:00';

    const seconds = Math.max(0, Math.floor((Date.now() - start) / 1000));

    return (
      String(Math.floor(seconds / 60)).padStart(2, '0') +
      ':' +
      String(seconds % 60).padStart(2, '0')
    );
  }

  function stateLabel(state) {
    const labels = {
      focused: ['Teacher-observed focused', 'badge-success'],
      active: ['Participation recorded', 'badge-primary'],
      distracted: ['Teacher-observed distracted', 'badge-warning'],
      away: ['Teacher-observed away', 'badge-danger']
    };

    const item = labels[state];

    return item
      ? { text: item[0], cls: item[1] }
      : { text: 'No observation', cls: 'badge-neutral' };
  }

  function getSelectedClassroom() {
    return classrooms.find(c => c.course_code === selectedCourse) || null;
  }

  // Get the latest record for a student, regardless of whether its score is NULL.
  function getLatestStudentRecord(studentId) {
    return engagementRecords
      .filter(record =>
        record.student_id != null &&
        Number(record.student_id) === Number(studentId)
      )
      .sort((a, b) => recordTime(b) - recordTime(a))[0] || null;
  }

  // Keep the latest observation separate from the last available measured score.
  function getStudentObservation(student) {
    const studentRecords = engagementRecords
      .filter(record =>
        record.student_id != null &&
        Number(record.student_id) === Number(student.id)
      )
      .sort((a, b) => recordTime(b) - recordTime(a));

    const latestRecord = studentRecords[0] || null;

    const scoreRecord = studentRecords.find(record =>
      numericScore(record.attention_score) !== null
    ) || null;

    return {
      record: latestRecord,
      state: latestRecord?.engagement_state || null,
      score: numericScore(scoreRecord?.attention_score),
      scoreRecordedAt: scoreRecord?.recorded_at || null,
      participation: numericScore(latestRecord?.participation_score)
    };
  }

  function getLatestClassroomRecord(classroomId) {
    return engagementRecords
      .filter(record =>
        record.student_id == null &&
        Number(record.classroom_id) === Number(classroomId)
      )
      .sort((a, b) => recordTime(b) - recordTime(a))[0] || null;
  }

  // ------------------------------------------------------------------------
  // Course selectors
  // ------------------------------------------------------------------------

  function populateCourseSelectors() {
    if (!courseSelect) return;

    courseSelect.innerHTML = '<option value="all">All Classrooms</option>';

    const sessionSelect = $('sessClassroomSelect');
    if (sessionSelect) sessionSelect.innerHTML = '';

    classrooms.forEach(classroom => {
      const option = document.createElement('option');
      option.value = classroom.course_code;
      option.textContent =
        `${classroom.course_code} — ${classroom.course_name} ` +
        `(${classroom.building} ${classroom.room_number})`;

      courseSelect.appendChild(option);

      if (sessionSelect) {
        const sessionOption = document.createElement('option');
        sessionOption.value = String(classroom.id);
        sessionOption.textContent =
          `${classroom.course_code} — ${classroom.course_name}`;

        sessionSelect.appendChild(sessionOption);
      }
    });

    if (paramCourse && classrooms.some(c => c.course_code === paramCourse)) {
      selectedCourse = paramCourse;
    } else if (
      selectedCourse !== 'all' &&
      !classrooms.some(c => c.course_code === selectedCourse)
    ) {
      selectedCourse = classrooms[0]?.course_code || 'all';
    } else if (selectedCourse === 'all' && classrooms.length && !paramCourse) {
      selectedCourse = classrooms[0].course_code;
    }

    courseSelect.value = selectedCourse;

    const selected = getSelectedClassroom();

    if (sessionSelect && selected) {
      sessionSelect.value = String(selected.id);
    }
  }

  // ------------------------------------------------------------------------
  // Classroom quick tabs
  // ------------------------------------------------------------------------

  function renderRoomQuickTabs() {
    if (!roomQuickTabs) return;

    const tabs = [
      ...classrooms.slice(0, 4),
      {
        course_code: 'all',
        building: 'All',
        room_number: 'Rooms'
      }
    ];

    roomQuickTabs.innerHTML = tabs.map(classroom => {
      const active = classroom.course_code === selectedCourse;
      const isLive =
        Number(classroom.has_active_session) === 1 ||
        Boolean(classroom.active_session_id);

      return `
        <button type="button"
          class="room-tab ${active ? 'active' : ''}"
          data-course="${escapeHTML(classroom.course_code)}">

          <div style="display:flex;align-items:center;gap:6px;
                      width:100%;justify-content:space-between;">

            <span class="mono" style="font-weight:700;font-size:12px;">
              ${escapeHTML(classroom.course_code === 'all'
                ? 'ALL'
                : classroom.course_code)}
            </span>

            ${isLive ? '<span class="badge badge-success">Live</span>' : ''}
          </div>

          <span style="font-size:11.5px;color:#5e6e85;margin-top:2px;">
            ${escapeHTML(classroom.building)}
            ${escapeHTML(classroom.room_number)}
          </span>
        </button>
      `;
    }).join('');

    roomQuickTabs.querySelectorAll('.room-tab').forEach(button => {
      button.addEventListener('click', async () => {
        selectedCourse = button.dataset.course;
        courseSelect.value = selectedCourse;
        await refreshRoomScope();
      });
    });
  }

  // ------------------------------------------------------------------------
  // Classroom information
  // ------------------------------------------------------------------------

  function renderRoomInfo(classroom) {
    if (!roomInfoGrid) return;

    if (!classroom) {
      const capacity = classrooms.reduce(
        (sum, c) => sum + Number(c.capacity || 0), 0
      );

      const enrolled = classrooms.reduce(
        (sum, c) => sum + Number(c.enrolled_count || 0), 0
      );

      const activeCount = sessions.filter(
        s => s.status === 'active'
      ).length;

      roomInfoGrid.innerHTML = `
        <div class="room-info-item">
          <div class="room-info-label">Scope</div>
          <div class="room-info-value">${classrooms.length} Campus Classrooms</div>
        </div>

        <div class="room-info-item">
          <div class="room-info-label">Total Occupancy</div>
          <div class="room-info-value mono">${enrolled} / ${capacity} Capacity</div>
        </div>

        <div class="room-info-item">
          <div class="room-info-label">Active Sessions</div>
          <div class="room-info-value">${activeCount}</div>
        </div>

        <div class="room-info-item">
          <div class="room-info-label">Data Source</div>
          <div class="room-info-value">Flask + MySQL REST API</div>
        </div>
      `;

      if ($('roomWindowLabel')) {
        $('roomWindowLabel').textContent = 'All sections';
      }

      return;
    }

    roomInfoGrid.innerHTML = `
      <div class="room-info-item">
        <div class="room-info-label">Building &amp; Room</div>
        <div class="room-info-value">
          ${escapeHTML(classroom.building)} • ${escapeHTML(classroom.room_number)}
        </div>
      </div>

      <div class="room-info-item">
        <div class="room-info-label">Instructor</div>
        <div class="room-info-value">
          ${escapeHTML(classroom.teacher_name || 'Unassigned')}
        </div>
      </div>

      <div class="room-info-item">
        <div class="room-info-label">Current Session</div>
        <div class="room-info-value">
          ${escapeHTML(currentSession?.lecture_topic || 'No active session')}
        </div>
      </div>

      <div class="room-info-item">
        <div class="room-info-label">Enrolled / Capacity</div>
        <div class="room-info-value mono">
          ${Number(classroom.enrolled_count || 0)}/${Number(classroom.capacity || 0)}
          (${Number(classroom.available_seats || 0)} open)
        </div>
      </div>

      <div class="room-info-item">
        <div class="room-info-label">Modality</div>
        <div class="room-info-value">${escapeHTML(classroom.modality || '—')}</div>
      </div>

      <div class="room-info-item">
        <div class="room-info-label">Schedule</div>
        <div class="room-info-value">
          ${escapeHTML(classroom.schedule_label || 'Flexible')}
        </div>
      </div>
    `;

    if ($('roomWindowLabel')) {
      $('roomWindowLabel').textContent =
        classroom.schedule_label || 'Session block';
    }
  }

  // ------------------------------------------------------------------------
  // Session controls
  // ------------------------------------------------------------------------

  function updateSessionControls() {
    if (!toggleBtn || !liveBadge || !timerEl) return;

    if (currentSession?.status === 'active') {
      toggleBtn.textContent = 'Stop Active Session';
      toggleBtn.className = 'btn btn-danger-soft';

      liveBadge.innerHTML = '<span class="live-dot"></span>Session Active';
      liveBadge.style.background = 'var(--success-bg)';
      liveBadge.style.color = 'var(--success-text)';

      timerEl.textContent = formatDuration(currentSession.started_at);

    } else if (currentSession?.status === 'scheduled') {
      toggleBtn.textContent = 'Start Scheduled Session';
      toggleBtn.className = 'btn btn-primary';

      liveBadge.textContent = 'Scheduled';
      liveBadge.style.background = 'var(--warning-bg)';
      liveBadge.style.color = 'var(--warning-text)';

      timerEl.textContent = '00:00';

    } else {
      toggleBtn.textContent = 'Start New Session';
      toggleBtn.className = 'btn btn-primary';

      liveBadge.textContent = 'Idle';
      liveBadge.style.background = 'var(--bg-subtle)';
      liveBadge.style.color = 'var(--text-secondary)';

      timerEl.textContent = '00:00';
    }
  }

  // ------------------------------------------------------------------------
  // Timeline chart
  // ------------------------------------------------------------------------

  function renderTimelineChart() {
    if (!Charts) return;

    const ordered = engagementRecords.slice().sort(
      (a, b) => recordTime(a) - recordTime(b)
    );

    const labels = ordered.length
      ? ordered.map(record => {
          const date = new Date(record.recorded_at);

          return Number.isNaN(date.getTime())
            ? String(record.recorded_at || '')
            : date.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit'
              });
        })
      : ['No Records'];

    Charts.renderLineChart('classroomTimelineChart', {
      labels,
      min: 0,
      max: 100,
      series: [
        {
          name: 'Recorded Attention Score',
          data: ordered.length
            ? ordered.map(r => numericScore(r.attention_score))
            : [null],
          color: '#2563eb',
          fill: 'rgba(37, 99, 235, 0.12)'
        },
        {
          name: 'Recorded Participation Score',
          data: ordered.length
            ? ordered.map(r => numericScore(r.participation_score))
            : [null],
          color: '#16a34a'
        }
      ]
    });
  }

  // ------------------------------------------------------------------------
  // Event log
  // ------------------------------------------------------------------------

  function renderEventLog() {
    if (!eventLogEl) return;

    if (!engagementRecords.length) {
      eventLogEl.innerHTML = `
        <div class="empty-state">
          No observations have been recorded for this classroom.
        </div>
      `;
      return;
    }

    eventLogEl.innerHTML = engagementRecords
      .slice()
      .sort((a, b) => recordTime(b) - recordTime(a))
      .slice(0, 6)
      .map(record => {
        const state = stateLabel(record.engagement_state);
        const attention = numericScore(record.attention_score);
        const participation = numericScore(record.participation_score);

        return `
          <div class="feed-item">
            <span class="badge ${state.cls}">•</span>

            <div>
              <div style="font-size:12px;color:#0f1b2d;font-weight:500;">
                ${record.student_name
                  ? `<strong>${escapeHTML(record.student_name)}</strong>: `
                  : ''}

                ${escapeHTML(record.course_code || '')} —
                Attention: ${attention === null ? 'Not measured' : attention + '%'},
                Participation: ${participation === null
                  ? 'Not measured'
                  : participation + '%'}
              </div>

              <div class="feed-time mono">
                ${escapeHTML(record.recorded_at || '')}
                • ${escapeHTML(record.source_type || 'manual')}
                • ${escapeHTML(record.notes || '')}
              </div>
            </div>
          </div>
        `;
      }).join('');
  }

  // ------------------------------------------------------------------------
  // Session history
  // ------------------------------------------------------------------------

  function renderSessionHistory() {
    if (!sessionHistoryBody) return;

    if (!sessions.length) {
      sessionHistoryBody.innerHTML = `
        <tr>
          <td colspan="4">
            <div class="empty-state">No monitoring sessions found.</div>
          </td>
        </tr>
      `;
      return;
    }

    sessionHistoryBody.innerHTML = sessions.slice(0, 8).map(session => {
      const started = session.started_at
        ? new Date(session.started_at).toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          })
        : '—';

      const ended = session.ended_at
        ? new Date(session.ended_at).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit'
          })
        : '—';

      let action = '';

      if (session.status === 'scheduled') {
        action = `
          <button class="btn btn-primary btn-sm sess-start-btn"
            data-id="${Number(session.id)}" type="button">Start</button>
        `;
      } else if (session.status === 'active') {
        action = `
          <button class="btn btn-danger-soft btn-sm sess-stop-btn"
            data-id="${Number(session.id)}" type="button">Stop</button>
        `;
      } else {
        action = `
          <span class="text-muted mono">
            ${Number(session.duration_minutes || 0)}m
          </span>
        `;
      }

      return `
        <tr>
          <td>
            <div>
              <span class="code-tag">${escapeHTML(session.course_code)}</span>
              <strong>${escapeHTML(session.lecture_topic)}</strong>
            </div>
            <div class="text-muted" style="font-size:11.5px;">
              ${escapeHTML(session.teacher_name || '')}
            </div>
          </td>

          <td>${App.badgeForStatus(session.status)}</td>

          <td class="mono" style="font-size:11.5px;">
            ${escapeHTML(started)} &rarr; ${escapeHTML(ended)}
          </td>

          <td style="text-align:right;">${action}</td>
        </tr>
      `;
    }).join('');

    sessionHistoryBody.querySelectorAll('.sess-start-btn').forEach(button => {
      button.addEventListener('click', async () => {
        try {
          await API.startSession(button.dataset.id);
          App.showToast('Monitoring session started.', 'success');
          await refreshRoomScope();
        } catch (error) {
          App.showToast(error.message, 'warning');
        }
      });
    });

    sessionHistoryBody.querySelectorAll('.sess-stop-btn').forEach(button => {
      button.addEventListener('click', async () => {
        try {
          await API.stopSession(button.dataset.id);
          App.showToast('Monitoring session stopped.', 'info');
          await refreshRoomScope();
        } catch (error) {
          App.showToast(error.message, 'warning');
        }
      });
    });
  }

  // ------------------------------------------------------------------------
  // Student matrix
  // ------------------------------------------------------------------------

  function renderStudentsMatrix() {
    if (!gridEl) return;

    const classroom = getSelectedClassroom();

    const roomStudents = classroom
      ? students.filter(s =>
          Number(s.classroom_id) === Number(classroom.id)
        )
      : students;

    const enriched = roomStudents.map(student => ({
      ...student,
      observation: getStudentObservation(student)
    }));

    const aggregate = classroom
      ? getLatestClassroomRecord(classroom.id)
      : null;

    const focused = Number(aggregate?.focused_count || 0);
    const distracted = Number(aggregate?.distracted_count || 0);
    const away = Number(aggregate?.away_count || 0);

    const hasAggregateCounts =
      Boolean(aggregate) && focused + distracted + away > 0;

    const scores = engagementRecords
      .map(record => numericScore(record.attention_score))
      .filter(score => score !== null);

    const average = scores.length
      ? scores.reduce((sum, score) => sum + score, 0) / scores.length
      : null;

    if ($('roomFocusVal')) {
      $('roomFocusVal').textContent =
        average === null ? 'No data' : `${average.toFixed(1)}%`;
    }

    if ($('roomFocusedCount')) {
      $('roomFocusedCount').textContent =
        hasAggregateCounts ? focused : 'No data';
    }

    if ($('roomDistractedCount')) {
      $('roomDistractedCount').textContent =
        hasAggregateCounts ? distracted + away : 'No data';
    }

    const distBar = $('attentionDistBar');

    if (distBar) {
      if (hasAggregateCounts) {
        const total = focused + distracted + away;

        distBar.innerHTML = `
          <div style="width:${focused / total * 100}%;background:#0f9d6e;"
            title="Teacher-observed focused: ${focused}"></div>

          <div style="width:${distracted / total * 100}%;background:#d97706;"
            title="Teacher-observed distracted: ${distracted}"></div>

          <div style="width:${away / total * 100}%;background:#dc2626;"
            title="Teacher-observed away: ${away}"></div>
        `;
      } else {
        distBar.innerHTML = '';
      }
    }

    const visible = selectedState === 'all'
      ? enriched
      : enriched.filter(student =>
          student.observation.state === selectedState
        );

    if (!visible.length) {
      gridEl.className = '';
      gridEl.innerHTML = `
        <div class="empty-state">
          ${selectedState === 'all'
            ? 'No students found in this classroom.'
            : 'No recorded observations match this filter.'}
        </div>
      `;
      return;
    }

    if (viewMode === 'table') {
      gridEl.className = 'table-responsive';

      gridEl.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              <th>Seat</th>
              <th>Student</th>
              <th>Course</th>
              <th>Latest Recorded Observation</th>
              <th>Last Recorded Attention Score</th>
              <th style="text-align:right;">Teacher Actions</th>
            </tr>
          </thead>

          <tbody>
            ${visible.map(student => {
              const state = stateLabel(student.observation.state);
              const score = student.observation.score;
              const scoreDate = student.observation.scoreRecordedAt
                ? new Date(student.observation.scoreRecordedAt).toLocaleString()
                : '';

              return `
                <tr>
                  <td>
                    <span class="code-tag">
                      ${escapeHTML(student.seat_label || '—')}
                    </span>
                  </td>

                  <td>
                    <div class="student-cell">
                      <div class="avatar">
                        ${escapeHTML(App.initials(student.full_name))}
                      </div>

                      <div>
                        <div class="student-name">
                          ${escapeHTML(student.full_name)}
                        </div>

                        <div class="student-email mono">
                          ${escapeHTML(student.student_code || '')}
                          • ${escapeHTML(student.cohort || '')}
                        </div>
                      </div>
                    </div>
                  </td>

                  <td>
                    <span class="code-tag">
                      ${escapeHTML(student.course_code || '—')}
                    </span>
                  </td>

                  <td>
                    <span class="badge ${state.cls}">
                      ${state.text}
                    </span>
                  </td>

                  <td class="mono">
                    ${score === null
                      ? 'Not measured'
                      : `${score.toFixed(1)}%`}
                    ${scoreDate
                      ? `<div class="text-muted" style="font-size:10px;margin-top:3px;">
                          Last recorded: ${escapeHTML(scoreDate)}
                        </div>`
                      : ''}
                  </td>

                  <td style="text-align:right;white-space:nowrap;">
                    <button type="button"
                      class="btn btn-secondary btn-sm log-participate-btn"
                      data-id="${Number(student.id)}" data-state="active">
                      Log Q&amp;A
                    </button>

                    <button type="button"
                      class="btn btn-ghost btn-sm log-participate-btn"
                      data-id="${Number(student.id)}" data-state="focused">
                      Log Observation
                    </button>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      `;
    } else {
      gridEl.className = 'classroom-grid';

      gridEl.innerHTML = visible.map(student => {
        const state = stateLabel(student.observation.state);
        const score = student.observation.score;
        const scoreDate = student.observation.scoreRecordedAt
          ? new Date(student.observation.scoreRecordedAt).toLocaleString()
          : '';

        return `
          <div class="seat-card">
            <div style="display:flex;justify-content:space-between;
                        align-items:flex-start;gap:8px;">

              <div class="student-cell">
                <div class="avatar">
                  ${escapeHTML(App.initials(student.full_name))}
                </div>

                <div>
                  <div class="student-name" style="font-size:13px;">
                    ${escapeHTML(student.full_name)}
                  </div>

                  <div class="text-muted mono" style="font-size:11px;">
                    Seat ${escapeHTML(student.seat_label || '—')}
                  </div>
                </div>
              </div>

              <span class="badge ${state.cls}">${state.text}</span>
            </div>

            <div>
              <div class="seat-meta-row">
                <span>Last Recorded Attention Score</span>
                <strong class="mono">
                  ${score === null ? 'Not measured' : score.toFixed(1) + '%'}
                </strong>
              </div>

              <div class="progress-bar">
                <div class="progress-fill"
                  style="width:${score === null ? 0 : score}%;"></div>
              </div>

              ${scoreDate
                ? `<div class="text-muted" style="font-size:10px;margin-top:5px;">
                    Last recorded: ${escapeHTML(scoreDate)}
                  </div>`
                : ''}
            </div>

            <div class="seat-actions">
              <button type="button"
                class="btn btn-secondary btn-sm log-participate-btn"
                data-id="${Number(student.id)}" data-state="active">
                Log Q&amp;A
              </button>

              <button type="button"
                class="btn btn-ghost btn-sm log-participate-btn"
                data-id="${Number(student.id)}" data-state="focused">
                Log Observation
              </button>
            </div>
          </div>
        `;
      }).join('');
    }

    gridEl.querySelectorAll('.log-participate-btn').forEach(button => {
      button.addEventListener('click', async () => {
        const student = students.find(
          item => Number(item.id) === Number(button.dataset.id)
        );

        if (!student) return;

        const targetSession =
          currentSession ||
          sessions.find(session =>
            Number(session.classroom_id) === Number(student.classroom_id)
          );

        if (!targetSession) {
          App.showToast(
            'Create or start a monitoring session first.',
            'warning'
          );
          return;
        }

        const targetState = button.dataset.state;

        try {
          await API.createEngagementRecord({
            session_id: targetSession.id,
            student_id: student.id,
            attention_score: null,
            participation_score: null,
            engagement_state: targetState,
            source_type: 'manual',
            notes: targetState === 'active'
              ? 'Instructor recorded a student participation event.'
              : 'Instructor manually recorded a categorical classroom observation.'
          });

          App.showToast(
            `Observation recorded for ${student.full_name}.`,
            'success'
          );

          await refreshRoomScope();

        } catch (error) {
          App.showToast(error.message, 'warning');
        }
      });
    });
  }

  // ------------------------------------------------------------------------
  // Refresh classroom data
  // ------------------------------------------------------------------------

  async function refreshRoomScope() {
    try {
      const [classroomResponse, studentResponse] = await Promise.all([
        API.listClassrooms(),
        API.listStudents()
      ]);

      classrooms = classroomResponse.classrooms || [];
      students = studentResponse.students || [];

      populateCourseSelectors();

      const classroom = getSelectedClassroom();

      const sessionParams = classroom
        ? { classroom_id: classroom.id }
        : {};

      const recordParams = classroom
        ? { classroom_id: classroom.id, limit: 30 }
        : { limit: 30 };

      const [sessionResponse, recordResponse] = await Promise.all([
        API.listSessions(sessionParams),
        API.listEngagementRecords(recordParams)
      ]);

      sessions = sessionResponse.sessions || [];
      engagementRecords = recordResponse.records || [];

      currentSession =
        sessions.find(s => s.status === 'active') ||
        sessions.find(s => s.status === 'scheduled') ||
        null;

      renderRoomQuickTabs();
      renderRoomInfo(classroom);
      updateSessionControls();
      renderTimelineChart();
      renderEventLog();
      renderSessionHistory();
      renderStudentsMatrix();

    } catch (error) {
      console.error('Classroom refresh error:', error);

      App.showToast(
        error.message || 'Failed to load classroom monitoring data.',
        'warning'
      );
    }
  }

  // ------------------------------------------------------------------------
  // Classroom selector and filters
  // ------------------------------------------------------------------------

  if (courseSelect) {
    courseSelect.addEventListener('change', async () => {
      selectedCourse = courseSelect.value;
      await refreshRoomScope();
    });
  }

  stateButtons.forEach(button => {
    button.addEventListener('click', () => {
      stateButtons.forEach(item => item.classList.remove('active'));
      button.classList.add('active');

      selectedState = button.dataset.state;
      renderStudentsMatrix();
    });
  });

  viewButtons.forEach(button => {
    button.addEventListener('click', () => {
      viewButtons.forEach(item => item.classList.remove('active'));
      button.classList.add('active');

      viewMode = button.dataset.view;
      renderStudentsMatrix();
    });
  });

  // ------------------------------------------------------------------------
  // Start / Stop monitoring
  // ------------------------------------------------------------------------

  if (toggleBtn) {
    toggleBtn.addEventListener('click', async () => {
      try {
        if (currentSession?.status === 'active') {
          await API.stopSession(currentSession.id);
          App.showToast('Monitoring session stopped.', 'info');
          await refreshRoomScope();

        } else if (currentSession?.status === 'scheduled') {
          await API.startSession(currentSession.id);
          App.showToast('Scheduled monitoring session started.', 'success');
          await refreshRoomScope();

        } else {
          $('newSessionModal')?.classList.add('open');
        }
      } catch (error) {
        App.showToast(error.message, 'warning');
      }
    });
  }

  // ------------------------------------------------------------------------
  // Poll button — no fake poll values are stored
  // ------------------------------------------------------------------------

  if (launchPollBtn) {
    launchPollBtn.addEventListener('click', () => {
      App.showToast(
        'Poll recording is not connected to actual student responses. No scores or counts were saved.',
        'info'
      );
    });
  }

  // ------------------------------------------------------------------------
  // Manage classrooms
  // ------------------------------------------------------------------------

  const manageModal = $('manageClassroomsModal');
  const classroomForm = $('classroomForm');
  const editClsId = $('editClassroomId');

  function renderManageClassroomsTable() {
    const tbody = $('manageClassroomsBody');
    if (!tbody) return;

    tbody.innerHTML = classrooms.map(classroom => `
      <tr>
        <td>
          <span class="code-tag">${escapeHTML(classroom.course_code)}</span>
          <strong>${escapeHTML(classroom.course_name)}</strong>

          <div class="text-muted" style="font-size:11.5px;">
            ${escapeHTML(classroom.department || '')}
          </div>
        </td>

        <td>
          ${escapeHTML(classroom.building)} • ${escapeHTML(classroom.room_number)}
        </td>

        <td class="mono">
          ${Number(classroom.enrolled_count || 0)}/${Number(classroom.capacity || 0)}
        </td>

        <td>${escapeHTML(classroom.modality || '')}</td>

        <td style="text-align:right;white-space:nowrap;">
          <button type="button"
            class="btn btn-secondary btn-sm cls-edit-btn"
            data-id="${Number(classroom.id)}">Edit</button>

          <button type="button"
            class="btn btn-danger-soft btn-sm cls-del-btn"
            data-id="${Number(classroom.id)}">Delete</button>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('.cls-edit-btn').forEach(button => {
      button.addEventListener('click', () => {
        const classroom = classrooms.find(
          item => Number(item.id) === Number(button.dataset.id)
        );

        if (!classroom) return;

        editClsId.value = String(classroom.id);

        $('clsCode').value = classroom.course_code || '';
        $('clsName').value = classroom.course_name || '';
        $('clsDept').value = classroom.department || '';
        $('clsBuilding').value = classroom.building || '';
        $('clsRoom').value = classroom.room_number || '';
        $('clsCapacity').value = classroom.capacity || 40;
        $('clsModality').value = classroom.modality || 'In-Person';
      });
    });

    tbody.querySelectorAll('.cls-del-btn').forEach(button => {
      button.addEventListener('click', async () => {
        const classroom = classrooms.find(
          item => Number(item.id) === Number(button.dataset.id)
        );

        if (
          !classroom ||
          !window.confirm(`Delete classroom ${classroom.course_code}?`)
        ) return;

        try {
          await API.deleteClassroom(classroom.id);

          App.showToast(
            `Deleted classroom ${classroom.course_code}.`,
            'success'
          );

          await refreshRoomScope();
          renderManageClassroomsTable();

        } catch (error) {
          App.showToast(error.message, 'warning');
        }
      });
    });
  }

  $('manageClassroomsBtn')?.addEventListener('click', () => {
    renderManageClassroomsTable();
    manageModal?.classList.add('open');
  });

  $('closeClassroomsModal')?.addEventListener('click', () => {
    manageModal?.classList.remove('open');
  });

  $('resetClassroomFormBtn')?.addEventListener('click', () => {
    if (editClsId) editClsId.value = '';
    classroomForm?.reset();

    if ($('clsCapacity')) $('clsCapacity').value = 40;
    if ($('clsModality')) $('clsModality').value = 'In-Person';
  });

  if (classroomForm) {
    classroomForm.addEventListener('submit', async event => {
      event.preventDefault();

      const payload = {
        course_code: $('clsCode').value.trim().toUpperCase(),
        course_name: $('clsName').value.trim(),
        department: $('clsDept').value.trim(),
        building: $('clsBuilding').value.trim(),
        room_number: $('clsRoom').value.trim(),
        capacity: Number($('clsCapacity').value),
        modality: $('clsModality').value.trim()
      };

      try {
        if (editClsId.value) {
          await API.updateClassroom(editClsId.value, payload);
          App.showToast(`Updated classroom ${payload.course_code}.`, 'success');
        } else {
          await API.createClassroom(payload);
          App.showToast(`Created classroom ${payload.course_code}.`, 'success');
        }

        editClsId.value = '';
        classroomForm.reset();

        await refreshRoomScope();
        renderManageClassroomsTable();

      } catch (error) {
        App.showToast(error.message, 'warning');
      }
    });
  }

  // ------------------------------------------------------------------------
  // New monitoring session
  // ------------------------------------------------------------------------

  const newSessionModal = $('newSessionModal');

  $('newSessionBtn')?.addEventListener('click', () => {
    newSessionModal?.classList.add('open');
  });

  $('closeSessionModal')?.addEventListener('click', () => {
    newSessionModal?.classList.remove('open');
  });

  $('cancelSessionModal')?.addEventListener('click', () => {
    newSessionModal?.classList.remove('open');
  });

  $('newSessionForm')?.addEventListener('submit', async event => {
    event.preventDefault();

    try {
      await API.createSession({
        classroom_id: Number($('sessClassroomSelect').value),
        lecture_topic: $('sessTopicInput').value.trim(),
        notes: $('sessNotesInput').value.trim(),
        auto_start: $('sessAutoStart').checked
      });

      newSessionModal?.classList.remove('open');
      $('newSessionForm').reset();

      App.showToast('Monitoring session saved to MySQL.', 'success');
      await refreshRoomScope();

    } catch (error) {
      App.showToast(error.message, 'warning');
    }
  });

  // ------------------------------------------------------------------------
  // ML model status
  // ------------------------------------------------------------------------

  async function loadMlStatus() {
    const badge = $('mlModelBadge');
    if (!badge) return;

    try {
      const status = await API.getMlStatus();

      badge.textContent = status.trained_on_fer2013
        ? 'FER-2013 Trained'
        : 'Baseline CNN Ready';

      badge.className = status.trained_on_fer2013
        ? 'badge badge-success'
        : 'badge badge-info';

    } catch (error) {
      badge.textContent = 'ML Offline';
      badge.className = 'badge badge-neutral';
    }
  }

  // ------------------------------------------------------------------------
  // Voluntary facial-expression estimation
  // ------------------------------------------------------------------------

  $('mlAnalyzeForm')?.addEventListener('submit', async event => {
    event.preventDefault();

    const consent = $('mlConsentCheckbox')?.checked;
    const fileInput = $('mlFrameInput');
    const resultBox = $('mlResultBox');

    if (!consent) {
      App.showToast(
        'Voluntary participant consent must be checked first.',
        'warning'
      );
      return;
    }

    if (!fileInput?.files?.[0]) {
      App.showToast('Select a PNG or JPEG image frame.', 'warning');
      return;
    }

    const formData = new FormData();
    formData.append('consent_granted', 'true');
    formData.append('frame', fileInput.files[0]);

    try {
      const result = await API.analyzeFrame(formData);

      if (!result.faces_detected) {
        resultBox.innerHTML = `
          <div class="feed-item">
            <div>
              <strong>No faces detected</strong> in the submitted frame.
              ${escapeHTML(result.disclaimer || '')}
            </div>
          </div>
        `;
        return;
      }

      resultBox.innerHTML = `
        <div class="feed-list">
          ${(result.estimates || []).map(estimate => `
            <div class="feed-item">
              <div style="flex:1;">
                <div>
                  <strong>
                    Anonymous Face #${Number(estimate.anonymous_region_index)}
                  </strong>:

                  Estimated expression:
                  <strong>${escapeHTML(estimate.estimated_expression)}</strong>

                  (${Math.round(Number(estimate.confidence) * 100)}%)
                </div>

                <div class="text-muted" style="font-size:11.5px;margin-top:2px;">
                  ${escapeHTML(estimate.uncertainty_note || '')}
                </div>
              </div>
            </div>
          `).join('')}

          <div class="text-muted" style="font-size:11.5px;">
            In-memory only: ${escapeHTML(result.in_memory_only)}
            • Image stored: ${escapeHTML(result.image_stored)}
            • Facial recognition: ${escapeHTML(result.facial_recognition_performed)}
          </div>

          <div class="text-muted" style="font-size:11.5px;margin-top:6px;">
            Facial-expression estimates do not establish attention,
            understanding, learning, or engagement.
          </div>
        </div>
      `;

    } catch (error) {
      App.showToast(error.message, 'warning');
    }
  });

  // ------------------------------------------------------------------------
  // Session timer
  // ------------------------------------------------------------------------

  setInterval(() => {
    if (currentSession?.status === 'active' && timerEl) {
      timerEl.textContent = formatDuration(currentSession.started_at);
    }
  }, 1000);

  // ------------------------------------------------------------------------
  // Live Classroom Polls (Teacher Management + Actual MySQL Responses)
  // ------------------------------------------------------------------------

  const pollsBody = document.getElementById('teacherPollsBody');
  const createPollModal = document.getElementById('createPollModal');
  const createPollForm = document.getElementById('createPollForm');
  const pollClassroomSelect = document.getElementById('pollClassroomSelect');
  const pollOptionsInputs = document.getElementById('pollOptionsInputs');
  const pollResultsModal = document.getElementById('pollResultsModal');

  function syncPollClassroomDropdown() {
    if (!pollClassroomSelect) return;
    pollClassroomSelect.innerHTML = '';
    classrooms.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = String(c.id);
      opt.textContent = `${c.course_code} — ${c.course_name}`;
      pollClassroomSelect.appendChild(opt);
    });
    const currentCls = getSelectedClassroom();
    if (currentCls) {
      pollClassroomSelect.value = String(currentCls.id);
    }
  }

  async function loadTeacherPolls() {
    if (!pollsBody) return;
    try {
      const currentCls = getSelectedClassroom();
      const params = currentCls ? { classroom_id: currentCls.id } : {};
      const res = await API.listPolls(params);
      const polls = res.polls || [];

      if (!polls.length) {
        pollsBody.innerHTML = `
          <tr>
            <td colspan="5">
              <div class="empty-state">No polls created for this classroom yet. Click <strong>+ Create Poll</strong> to start.</div>
            </td>
          </tr>`;
        return;
      }

      pollsBody.innerHTML = polls
        .map((p) => {
          const statusBadge =
            p.status === 'active'
              ? '<span class="badge badge-success">Active</span>'
              : p.status === 'closed'
              ? '<span class="badge badge-neutral">Closed</span>'
              : '<span class="badge badge-warning">Draft</span>';

          const actionBtns = [];
          if (p.status === 'draft') {
            actionBtns.push(`<button type="button" class="btn btn-primary btn-sm poll-launch-btn" data-id="${p.id}">Launch</button>`);
          } else if (p.status === 'active') {
            actionBtns.push(`<button type="button" class="btn btn-secondary btn-sm poll-close-btn" data-id="${p.id}">Close</button>`);
          }
          actionBtns.push(`<button type="button" class="btn btn-secondary btn-sm poll-results-btn" data-id="${p.id}">Results</button>`);
          actionBtns.push(`<button type="button" class="btn btn-danger-soft btn-sm poll-delete-btn" data-id="${p.id}">Delete</button>`);

          return `
            <tr>
              <td>
                <div><span class="code-tag">${escapeHTML(p.course_code)}</span> <strong>${escapeHTML(p.question)}</strong></div>
                <div class="text-muted" style="font-size:11.5px;margin-top:2px;">${(p.options || []).length} options • Created by ${escapeHTML(p.teacher_name)}</div>
              </td>
              <td>${statusBadge}</td>
              <td class="mono"><strong>${Number(p.total_responses || 0)}</strong></td>
              <td>${p.allow_resubmission ? 'Allowed' : 'Single'}</td>
              <td style="text-align:right;white-space:nowrap;">${actionBtns.join(' ')}</td>
            </tr>`;
        })
        .join('');

      pollsBody.querySelectorAll('.poll-launch-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await API.launchPoll(btn.dataset.id);
            App.showToast('Poll launched to students!', 'success');
            await loadTeacherPolls();
          } catch (err) {
            App.showToast(err.message, 'warning');
          }
        });
      });

      pollsBody.querySelectorAll('.poll-close-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await API.closePoll(btn.dataset.id);
            App.showToast('Poll closed.', 'info');
            await loadTeacherPolls();
          } catch (err) {
            App.showToast(err.message, 'warning');
          }
        });
      });

      pollsBody.querySelectorAll('.poll-delete-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!window.confirm('Delete this poll and all its recorded responses?')) return;
          try {
            await API.deletePoll(btn.dataset.id);
            App.showToast('Poll deleted.', 'info');
            await loadTeacherPolls();
          } catch (err) {
            App.showToast(err.message, 'warning');
          }
        });
      });

      pollsBody.querySelectorAll('.poll-results-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const detailRes = await API.getPoll(btn.dataset.id);
            openPollResultsModal(detailRes.poll);
          } catch (err) {
            App.showToast(err.message, 'warning');
          }
        });
      });
    } catch (err) {
      pollsBody.innerHTML = `<tr><td colspan="5"><div class="empty-state">${escapeHTML(err.message)}</div></td></tr>`;
    }
  }

  function openPollResultsModal(poll) {
    if (!poll || !pollResultsModal) return;
    document.getElementById('pollResultsTitle').textContent = poll.question;
    document.getElementById('pollResultsMeta').textContent =
      `${poll.course_code} • ${poll.status.toUpperCase()} • ${poll.total_responses} total response(s) in MySQL`;

    const opts = poll.options || [];
    Charts.renderBarChart('pollResultsChart', {
      labels: opts.map((o) => o.option_text),
      max: Math.max(5, ...opts.map((o) => Number(o.response_count || 0))),
      unit: '',
      series: [
        {
          name: 'Responses',
          data: opts.map((o) => Number(o.response_count || 0)),
          color: '#2563eb'
        }
      ]
    });

    document.getElementById('pollResultsBreakdown').innerHTML = opts
      .map(
        (o) => `
        <div class="progress-wrap">
          <span style="min-width:140px;font-weight:500;">${escapeHTML(o.option_text)}</span>
          <div class="progress-bar"><div class="progress-fill primary" style="width:${Number(o.percentage || 0)}%;"></div></div>
          <span class="mono" style="min-width:90px;text-align:right;">${o.response_count} (${o.percentage}%)</span>
        </div>`
      )
      .join('');

    const subBody = document.getElementById('pollSubmissionsBody');
    const subs = poll.responses || [];
    subBody.innerHTML = subs.length
      ? subs
          .map(
            (r) => `
            <tr>
              <td class="mono">${escapeHTML(r.student_code)}</td>
              <td><strong>${escapeHTML(r.student_name)}</strong></td>
              <td><span class="badge badge-info">${escapeHTML(r.option_text)}</span></td>
              <td class="mono" style="font-size:12px;">${escapeHTML(r.submitted_at)}</td>
            </tr>`
          )
          .join('')
      : `<tr><td colspan="4"><div class="empty-state">No student responses submitted yet.</div></td></tr>`;

    pollResultsModal.classList.add('open');
  }

  function openCreatePoll() {
    syncPollClassroomDropdown();
    if (createPollModal) createPollModal.classList.add('open');
  }

  document.getElementById('openCreatePollBtn')?.addEventListener('click', openCreatePoll);
  document.getElementById('openCreatePollBtn2')?.addEventListener('click', openCreatePoll);
  document.getElementById('refreshTeacherPollsBtn')?.addEventListener('click', loadTeacherPolls);
  document.getElementById('closeCreatePollModal')?.addEventListener('click', () => createPollModal?.classList.remove('open'));
  document.getElementById('cancelCreatePollModal')?.addEventListener('click', () => createPollModal?.classList.remove('open'));
  document.getElementById('closePollResultsModal')?.addEventListener('click', () => pollResultsModal?.classList.remove('open'));
  document.getElementById('closePollResultsFooter')?.addEventListener('click', () => pollResultsModal?.classList.remove('open'));

  document.getElementById('addPollOptionBtn')?.addEventListener('click', () => {
    if (!pollOptionsInputs) return;
    const count = pollOptionsInputs.querySelectorAll('.poll-option-input').length;
    if (count >= 8) {
      App.showToast('Maximum 8 options per poll.', 'warning');
      return;
    }
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'input poll-option-input';
    inp.placeholder = `Option ${count + 1}`;
    pollOptionsInputs.appendChild(inp);
  });

  createPollForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const classroomId = Number(pollClassroomSelect.value);
    const question = document.getElementById('pollQuestionInput').value.trim();
    const options = Array.from(document.querySelectorAll('.poll-option-input'))
      .map((el) => el.value.trim())
      .filter(Boolean);
    const allowResubmission = document.getElementById('pollAllowResubmit').checked;
    const autoLaunch = document.getElementById('pollAutoLaunch').checked;

    if (options.length < 2) {
      App.showToast('Please enter at least 2 answer options.', 'warning');
      return;
    }

    try {
      await API.createPoll({
        classroom_id: classroomId,
        question,
        options,
        allow_resubmission: allowResubmission,
        auto_launch: autoLaunch
      });
      createPollModal.classList.remove('open');
      createPollForm.reset();
      pollOptionsInputs.innerHTML = `
        <input class="input poll-option-input" type="text" placeholder="Option 1" required />
        <input class="input poll-option-input" type="text" placeholder="Option 2" required />
      `;
      App.showToast(autoLaunch ? 'Poll created and launched!' : 'Poll saved as draft.', 'success');
      await loadTeacherPolls();
    } catch (err) {
      App.showToast(err.message, 'warning');
    }
  });

  courseSelect?.addEventListener('change', loadTeacherPolls);

  // ------------------------------------------------------------------------
  // Initial loading
  // ------------------------------------------------------------------------

  await Promise.all([
    refreshRoomScope(),
    loadMlStatus()
  ]);
  await loadTeacherPolls();
});
