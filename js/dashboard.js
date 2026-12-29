/* ==========================================================================
   EduPulse — Dashboard Page Controller (Flask + MySQL + Chart.js)
   ========================================================================== */

document.addEventListener('DOMContentLoaded', async () => {
  const App = window.EduPulseApp;
  const API = window.EduPulseAPI;
  const Charts = window.EduPulseCharts;

  App.initShell('dashboard');
  const user = await App.requireAuth();
  if (!user) return;

  const deptFilter = document.getElementById('dashboardDeptFilter');
  const rangeButtons = document.querySelectorAll('.segmented-btn[data-range]');
  let activeRange = '7d';
  let activeDept = 'all';
  let cachedOverview = null;
  let cachedStudents = [];
  let activeSpotlightId = null;

  function renderSpotlight(classrooms, recentSessions) {
    const titleEl = document.getElementById('spotlightCourseTitle');
    if (!titleEl) return;
    const rooms = classrooms || [];
    if (!rooms.length) {
      document.getElementById('spotlightCourseTitle').textContent = 'No Classrooms Configured';
      document.getElementById('spotlightMeta').innerHTML = '<span>Create a classroom in Classroom Monitor.</span>';
      document.getElementById('spotlightMetrics').innerHTML = '';
      return;
    }

    const liveRooms = rooms.filter((r) => Number(r.has_active_session) === 1);
    const tabRooms = liveRooms.length ? liveRooms : rooms.slice(0, 3);
    if (!activeSpotlightId || !rooms.some((r) => r.id === activeSpotlightId)) {
      activeSpotlightId = tabRooms[0].id;
    }

    const course = rooms.find((r) => r.id === activeSpotlightId) || rooms[0];
    const matchingSession = (recentSessions || []).find((s) => s.course_code === course.course_code);

    const tabsEl = document.getElementById('spotlightRoomTabs');
    tabsEl.innerHTML = tabRooms
      .map(
        (room) => `
        <button type="button" class="segmented-btn ${room.id === course.id ? 'active' : ''}"
          data-room-id="${room.id}"
          style="${room.id === course.id ? 'background:#ffffff;color:#0b1b30;' : 'color:#e2e8f0;'}">
          ${room.course_code}
        </button>`
      )
      .join('');

    tabsEl.querySelectorAll('button[data-room-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSpotlightId = Number(btn.dataset.roomId);
        renderSpotlight(rooms, recentSessions);
      });
    });

    document.getElementById('spotlightCourseTitle').textContent = `${course.course_code} — ${course.course_name}`;
    document.getElementById('spotlightMeta').innerHTML = `
      <span>${course.building} • ${course.room_number}</span>
      <span>${course.teacher_name || 'Assigned Faculty'}</span>
      <span>${matchingSession ? 'Topic: ' + matchingSession.lecture_topic : course.department}</span>
      <span>${course.modality}</span>
    `;
    document.getElementById('spotlightOpenMonitor').href = `classroom.html?course=${encodeURIComponent(course.course_code)}`;

    document.getElementById('spotlightMetrics').innerHTML = `
      <div class="spotlight-metric-box">
        <div class="spotlight-metric-val">${Math.round(course.avg_attention_score || 0)}%</div>
        <div class="spotlight-metric-lbl">Avg Attention</div>
      </div>
      <div class="spotlight-metric-box">
        <div class="spotlight-metric-val">${course.enrolled_count}/${course.capacity}</div>
        <div class="spotlight-metric-lbl">Enrolled / Cap</div>
      </div>
      <div class="spotlight-metric-box">
        <div class="spotlight-metric-val">${Math.round(course.avg_participation_score || 0)}%</div>
        <div class="spotlight-metric-lbl">Participation</div>
      </div>
      <div class="spotlight-metric-box">
        <div class="spotlight-metric-val" style="font-size:14px;line-height:1.35;">${Number(course.has_active_session) === 1 ? 'Active Session' : 'Ready'}</div>
        <div class="spotlight-metric-lbl">${course.schedule_label || 'Scheduled'}</div>
      </div>
    `;
  }

  function renderKPIs(overview) {
    const stu = overview.students || {};
    const eng = overview.engagement || {};
    const cls = overview.classrooms || {};

    document.getElementById('kpiEngagement').textContent = `${Number(eng.avg_attention_score || 0).toFixed(1)}%`;
    document.getElementById('kpiStudents').textContent = stu.total_students || 0;
    document.getElementById('kpiAttendance').textContent = `${Number(stu.avg_attendance_rate || 0).toFixed(1)}%`;
    document.getElementById('kpiAtRisk').textContent = stu.at_risk_standing || 0;

    const liveCount = (overview.sessions && overview.sessions.active_sessions) || 0;
    document.querySelectorAll('.live-pill').forEach((el) => {
      el.innerHTML = `<span class="live-dot"></span>${liveCount} Room${liveCount === 1 ? '' : 's'} Active`;
    });
    document.querySelectorAll('.nav-badge').forEach((el) => {
      el.textContent = `${liveCount} Live`;
    });

    if (cls.total_classrooms !== undefined && deptFilter.value === 'all') {
      const opt = deptFilter.querySelector('option[value="all"]');
      if (opt) opt.textContent = `All Departments (${cls.total_classrooms} Classrooms)`;
    }
  }

  function renderTrendChart(timeline) {
    const rows = timeline || [];
    if (!rows.length) {
      Charts.renderLineChart('dashTrendChart', {
        labels: ['No Records'],
        min: 0,
        max: 100,
        series: [{ name: 'Attention Score', data: [0], color: '#0f5c6e' }]
      });
      return;
    }

    const sliceCount = activeRange === '7d' ? 7 : activeRange === '30d' ? 14 : rows.length;
    const sliced = rows.slice(-sliceCount);
    const labels = sliced.map((r) => r.record_date);

    Charts.renderLineChart('dashTrendChart', {
      labels,
      min: 40,
      max: 100,
      series: [
        { name: 'Attention Score', data: sliced.map((r) => Number(r.avg_attention || 0)), color: '#2563eb', fill: 'rgba(37, 99, 235, 0.12)' },
        { name: 'Participation Score', data: sliced.map((r) => Number(r.avg_participation || 0)), color: '#16a34a' }
      ]
    });
  }

  function renderDonut(overview) {
    const stu = overview.students || {};
    const high = Number(stu.high_standing || 0);
    const moderate = Number(stu.moderate_standing || 0);
    const atRisk = Number(stu.at_risk_standing || 0);
    const avg = Math.round(Number(stu.avg_attendance_rate || 0));

    Charts.renderDonutChart('dashDonutChart', {
      centerValue: `${avg}%`,
      centerLabel: 'Avg Attendance',
      segments: [
        { label: 'High Standing', value: high, color: '#0f9d6e' },
        { label: 'Moderate', value: moderate, color: '#d97706' },
        { label: 'At Risk', value: atRisk, color: '#dc2626' }
      ]
    });
  }

  function renderCourses(classrooms) {
    const tbody = document.getElementById('dashCoursesBody');
    if (!classrooms || !classrooms.length) {
      tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state">No classrooms found in MySQL for this department.</div></td></tr>`;
      return;
    }

    tbody.innerHTML = classrooms
      .map((c) => {
        const score = Math.round(Number(c.avg_attention_score || 0));
        const status = Number(c.has_active_session) === 1 ? 'Live Now' : 'Scheduled';
        return `
        <tr>
          <td>
            <div style="display:flex;align-items:center;gap:7px;">
              <span class="code-tag">${c.course_code}</span>
              <span style="font-weight:700;color:#0f1b2d;">${c.course_name}</span>
            </div>
            <div style="font-size:11.5px;color:#5e6e85;margin-top:3px;">${c.department}</div>
          </td>
          <td>
            <div style="font-weight:600;">${c.building} • ${c.room_number}</div>
            <div style="font-size:11.5px;color:#5e6e85;">${c.teacher_name || 'Unassigned'} • ${c.modality}</div>
          </td>
          <td class="mono"><strong>${c.enrolled_count}/${c.capacity}</strong></td>
          <td>
            <div class="progress-wrap">
              <div class="progress-bar">
                <div class="progress-fill ${App.progressClass(score)}" style="width:${score}%;"></div>
              </div>
              <span class="mono" style="font-weight:600;min-width:34px;">${score}%</span>
            </div>
          </td>
          <td>${App.badgeForStatus(status)}</td>
          <td style="text-align:right;">
            <a href="classroom.html?course=${encodeURIComponent(c.course_code)}" class="btn btn-secondary btn-sm">Monitor</a>
          </td>
        </tr>`;
      })
      .join('');
  }

  function renderAlerts(students, classrooms) {
    const feed = document.getElementById('dashAlertsFeed');
    const allowedCodes = new Set((classrooms || []).map((c) => c.course_code));
    const flagged = (students || [])
      .filter((s) => (activeDept === 'all' || allowedCodes.has(s.course_code)) && (s.standing === 'At Risk' || Number(s.attendance_rate) < 82))
      .sort((a, b) => Number(a.attendance_rate) - Number(b.attendance_rate))
      .slice(0, 4);

    if (!flagged.length) {
      feed.innerHTML = `<div class="empty-state">No students currently flagged in this scope.</div>`;
      return;
    }

    feed.innerHTML = flagged
      .map(
        (s) => `
        <div class="feed-item">
          <div class="avatar" style="background:linear-gradient(135deg,#991b1b,#d97706);">${App.initials(s.full_name)}</div>
          <div style="flex:1;min-width:0;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <strong style="font-size:12.5px;">${s.full_name}</strong>
              <span class="badge badge-danger mono">${Math.round(Number(s.attendance_rate))}% Att</span>
            </div>
            <div style="font-size:11.5px;color:#3b4a60;margin-top:2px;">
              <span class="code-tag" style="padding:1px 5px;font-size:10.5px;">${s.course_code || 'Unassigned'}</span>
              ${s.standing} • ${s.cohort}
            </div>
            <div class="feed-time">Seat ${s.seat_label || '—'} • ${s.student_code}</div>
          </div>
          <a href="students.html?q=${encodeURIComponent(s.full_name)}" class="btn btn-secondary btn-sm">Review</a>
        </div>`
      )
      .join('');
  }

  async function loadDashboard() {
    try {
      const [overview, stuRes] = await Promise.all([
        API.getAnalyticsOverview(activeDept),
        API.listStudents()
      ]);
      cachedOverview = overview;
      cachedStudents = stuRes.students || [];

      renderSpotlight(overview.classroom_breakdown, overview.recent_sessions);
      renderKPIs(overview);
      renderTrendChart(overview.timeline);
      renderDonut(overview);
      renderCourses(overview.classroom_breakdown);
      renderAlerts(cachedStudents, overview.classroom_breakdown);
    } catch (err) {
      App.showToast(err.message || 'Failed to load dashboard data from MySQL.', 'warning');
    }
  }

  deptFilter.addEventListener('change', () => {
    activeDept = deptFilter.value;
    loadDashboard();
  });

  rangeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      rangeButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeRange = btn.dataset.range;
      if (cachedOverview) renderTrendChart(cachedOverview.timeline);
    });
  });

  await loadDashboard();
});
