/* ==========================================================================
   EduPulse — Analytics Page Controller (Flask + MySQL + Chart.js)
   Handles NULL values without displaying misleading zero percentages.
   ========================================================================== */

document.addEventListener('DOMContentLoaded', async () => {
  const App = window.EduPulseApp;
  const API = window.EduPulseAPI;
  const Charts = window.EduPulseCharts;

  if (!App || !API || !Charts) {
    console.error('EduPulse dependencies are missing.');
    return;
  }

  App.initShell('analytics');

  const user = await App.requireAuth();
  if (!user) return;

  const rangeButtons = document.querySelectorAll('.segmented-btn[data-range]');
  const metricSelect = document.getElementById('analyticsMetricSelect');
  const exportBtn = document.getElementById('exportAnalyticsBtn');

  let activeRange = '7d';
  let activeMetric = 'all';
  let overview = null;

  // Preserve missing values instead of converting NULL into zero.
  function numericValue(value) {
    if (value === null || value === undefined || value === '') {
      return null;
    }

    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function formatPercent(value, decimals = 1) {
    const number = numericValue(value);
    return number === null ? '—' : `${number.toFixed(decimals)}%`;
  }

  function chartValue(value) {
    return numericValue(value);
  }

  function renderTopStats(ov) {
    const cards = document.querySelectorAll('.kpi-grid .stat-card');
    if (!cards.length || !ov) return;

    const eng = ov.engagement || {};
    const stu = ov.students || {};
    const rooms = ov.classroom_breakdown || [];

    const validRooms = rooms.filter(
      room => numericValue(room.avg_attention_score) !== null
    );

    const topRoom = validRooms.sort(
      (a, b) =>
        numericValue(b.avg_attention_score) -
        numericValue(a.avg_attention_score)
    )[0];

    const values = [
      formatPercent(eng.avg_attention_score),
      topRoom ? topRoom.course_code : '—',
      formatPercent(eng.avg_participation_score),
      formatPercent(stu.avg_attendance_rate)
    ];

    cards.forEach((card, idx) => {
      const valEl = card.querySelector('.stat-value');
      if (valEl) valEl.textContent = values[idx];
    });
  }

  function renderTrend() {
    const rows = (overview && overview.timeline) || [];

    if (!rows.length) {
      Charts.renderLineChart('analyticsLineChart', {
        labels: ['No Records'],
        min: 0,
        max: 100,
        series: [
          { name: 'Attention', data: [null], color: '#2563eb' },
          { name: 'Participation', data: [null], color: '#16a34a' }
        ]
      });
      return;
    }

    const sliceCount =
      activeRange === '7d' ? 7 :
      activeRange === '30d' ? 14 :
      rows.length;

    const sliced = rows.slice(-sliceCount);

    Charts.renderLineChart('analyticsLineChart', {
      labels: sliced.map(row => row.record_date),
      min: 0,
      max: 100,
      series: [
        {
          name: 'Attention',
          data: sliced.map(row => chartValue(row.avg_attention)),
          color: '#2563eb',
          fill: 'rgba(37, 99, 235, 0.12)'
        },
        {
          name: 'Participation',
          data: sliced.map(row => chartValue(row.avg_participation)),
          color: '#16a34a'
        }
      ]
    });
  }

  function renderCourseComparison() {
    const rooms = (overview && overview.classroom_breakdown) || [];

    const labels = rooms.map(room => room.course_code);

    const allSeries = [
      {
        name: 'Attention',
        data: rooms.map(room => chartValue(room.avg_attention_score)),
        color: '#2563eb'
      },
      {
        name: 'Participation',
        data: rooms.map(room => chartValue(room.avg_participation_score)),
        color: '#ea580c'
      },
      {
        name: 'Attendance',
        data: rooms.map(room => chartValue(room.avg_attendance_rate)),
        color: '#16a34a'
      }
    ];

    let selectedSeries = allSeries;

    if (activeMetric === 'engagement') {
      selectedSeries = [allSeries[0]];
    }

    if (activeMetric === 'participation') {
      selectedSeries = [allSeries[1]];
    }

    const legend = document.getElementById('analyticsCourseLegend');

    if (legend) {
      legend.innerHTML = selectedSeries
        .map(series => `
          <span class="legend-item">
            <span class="legend-swatch"
                  style="background:${series.color};"></span>
            ${series.name}
          </span>
        `)
        .join('');
    }

    Charts.renderBarChart('analyticsBarChart', {
      labels,
      max: 100,
      series: selectedSeries
    });
  }

  function renderSummaryTable(rooms) {
    const tbody = document.getElementById('analyticsSummaryBody');
    if (!tbody) return;

    if (!rooms || !rooms.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6">
            <div class="empty-state">No classroom records found.</div>
          </td>
        </tr>`;
      return;
    }

    tbody.innerHTML = rooms.map(room => `
      <tr>
        <td>
          <span class="code-tag">${room.course_code || '—'}</span>
          <strong>${room.course_name || '—'}</strong>
        </td>
        <td>${room.department || '—'}</td>
        <td class="mono">
          ${room.enrolled_count ?? '—'}/${room.capacity ?? '—'}
        </td>
        <td class="mono">
          <strong>${formatPercent(room.avg_attention_score)}</strong>
        </td>
        <td class="mono">
          ${formatPercent(room.avg_participation_score)}
        </td>
        <td class="mono">
          ${formatPercent(room.avg_attendance_rate)}
        </td>
      </tr>
    `).join('');
  }

  function renderCohortCards(cohorts) {
    const grid = document.querySelector(
      'section.card:last-of-type .grid-3'
    );

    if (!grid) return;

    if (!cohorts || !cohorts.length) {
      grid.innerHTML = `
        <div class="empty-state">No cohort data available.</div>`;
      return;
    }

    grid.innerHTML = cohorts.slice(0, 3).map(cohort => {
      const attendance = numericValue(cohort.avg_attendance_rate);
      const width = attendance === null
        ? 0
        : Math.max(0, Math.min(100, attendance));

      const attendanceLabel = formatPercent(attendance, 0);

      return `
        <div class="card"
             style="padding:14px;box-shadow:none;background:var(--bg-app);">

          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>${cohort.cohort || 'Cohort'}</strong>
            <span class="badge badge-success">
              ${cohort.student_count ?? 0} Students
            </span>
          </div>

          <div class="progress-wrap mt-3">
            <span class="text-sm text-muted" style="width:86px;">
              Attendance
            </span>

            <div class="progress-bar">
              <div class="progress-fill ${attendance === null ? '' : App.progressClass(width)}"
                   style="width:${width}%;"></div>
            </div>

            <strong class="mono">${attendanceLabel}</strong>
          </div>
        </div>
      `;
    }).join('');
  }

  rangeButtons.forEach(button => {
    button.addEventListener('click', () => {
      rangeButtons.forEach(item => item.classList.remove('active'));

      button.classList.add('active');
      activeRange = button.dataset.range;

      renderTrend();
    });
  });

  if (metricSelect) {
    metricSelect.addEventListener('change', () => {
      activeMetric = metricSelect.value;
      renderCourseComparison();
    });
  }

  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
      const rooms = (overview && overview.classroom_breakdown) || [];

      const rows = rooms.map(room => [
        room.course_code || '',
        room.course_name || '',
        room.department || '',
        `${room.building || ''} ${room.room_number || ''}`.trim(),
        room.enrolled_count ?? '',
        numericValue(room.avg_attention_score) ?? '',
        numericValue(room.avg_participation_score) ?? '',
        numericValue(room.avg_attendance_rate) ?? ''
      ]);

      App.downloadCSV(
        'edupulse-course-analytics.csv',
        [
          'Course Code',
          'Course Name',
          'Department',
          'Room',
          'Enrolled',
          'Avg Attention',
          'Participation',
          'Attendance'
        ],
        rows
      );

      App.showToast(
        'Analytics summary exported as CSV.',
        'success'
      );
    });
  }

  try {
    overview = await API.getAnalyticsOverview('all');

    renderTopStats(overview);
    renderTrend();
    renderCourseComparison();
    renderSummaryTable(overview.classroom_breakdown || []);
    renderCohortCards(overview.cohorts || []);

  } catch (err) {
    console.error('Analytics loading error:', err);

    App.showToast(
      err.message || 'Failed to load analytics from MySQL.',
      'warning'
    );
  }
});