/* ==========================================================================
   EduPulse — Student Management Controller (Flask + MySQL CRUD)
   ========================================================================== */

document.addEventListener('DOMContentLoaded', async () => {
  const App = window.EduPulseApp;
  const API = window.EduPulseAPI;
  const Charts = window.EduPulseCharts;

  App.initShell('students');
  const user = await App.requireAuth();
  if (!user) return;

  let students = [];
  let classrooms = [];
  let sortKey = 'attendance_rate';
  let sortDir = 'desc';
  let activeDrawerStudent = null;

  const searchInput = document.getElementById('studentSearch');
  const courseFilter = document.getElementById('courseFilter');
  const statusFilter = document.getElementById('statusFilter');
  const tableBody = document.getElementById('studentsTableBody');

  const addModal = document.getElementById('addStudentModal');
  const addForm = document.getElementById('addStudentForm');
  const editIdInput = document.getElementById('editStudentId');
  const newStuCode = document.getElementById('newStuCode');
  const newStuSeat = document.getElementById('newStuSeat');
  const newStuName = document.getElementById('newStuName');
  const newStuEmail = document.getElementById('newStuEmail');
  const newStuCourse = document.getElementById('newStuCourse');
  const newStuCohort = document.getElementById('newStuCohort');
  const newStuStanding = document.getElementById('newStuStanding');
  const newStuAttendance = document.getElementById('newStuAttendance');
  const modalTitle = document.getElementById('addStudentTitle');

  const params = new URLSearchParams(window.location.search);
  const initialQuery = params.get('q');
  if (initialQuery) searchInput.value = initialQuery;

  async function loadClassrooms() {
    const res = await API.listClassrooms();
    classrooms = res.classrooms || [];

    courseFilter.innerHTML = '<option value="all">All Classrooms</option>';
    newStuCourse.innerHTML = '<option value="">Unassigned</option>';

    classrooms.forEach((c) => {
      const filterOpt = document.createElement('option');
      filterOpt.value = String(c.id);
      filterOpt.textContent = `${c.course_code} — ${c.course_name}`;
      courseFilter.appendChild(filterOpt);

      const modalOpt = document.createElement('option');
      modalOpt.value = String(c.id);
      modalOpt.textContent = `${c.course_code} — ${c.course_name} (${c.enrolled_count}/${c.capacity})`;
      newStuCourse.appendChild(modalOpt);
    });
  }

  async function loadStudents() {
    try {
      const res = await API.listStudents({
        q: searchInput.value.trim(),
        classroom_id: courseFilter.value,
        standing: statusFilter.value
      });
      students = res.students || [];
      updateSummaryCards();
      renderTable();
    } catch (err) {
      App.showToast(err.message || 'Failed to load students from MySQL.', 'warning');
    }
  }

  function updateSummaryCards() {
    document.getElementById('stuTotalCount').textContent = students.length;
    document.getElementById('stuHighCount').textContent = students.filter((s) => s.standing === 'High').length;
    document.getElementById('stuModCount').textContent = students.filter((s) => s.standing === 'Moderate').length;
    document.getElementById('stuRiskCount').textContent = students.filter((s) => s.standing === 'At Risk').length;
  }

  function renderTable() {
    const sorted = [...students].sort((a, b) => {
      const va = a[sortKey] ?? '';
      const vb = b[sortKey] ?? '';
      if (typeof va === 'number' && typeof vb === 'number') {
        return sortDir === 'asc' ? va - vb : vb - va;
      }
      return sortDir === 'asc'
        ? String(va).localeCompare(String(vb))
        : String(vb).localeCompare(String(va));
    });

    if (!sorted.length) {
      tableBody.innerHTML = `<tr><td colspan="6"><div class="empty-state">No students match your current filter criteria in MySQL.</div></td></tr>`;
      return;
    }

    tableBody.innerHTML = sorted
      .map((s) => {
        const att = Number(s.attendance_rate || 0);
        return `
        <tr>
          <td>
            <div class="student-cell">
              <div class="avatar">${App.initials(s.full_name)}</div>
              <div>
                <div class="student-name">${s.full_name}</div>
                <div class="student-email mono">${s.student_code} • ${s.email}</div>
              </div>
            </div>
          </td>
          <td>
            <div style="font-weight:600;">${s.course_code ? `<span class="code-tag">${s.course_code}</span> ${s.course_name}` : 'Unassigned'}</div>
            <div class="text-muted" style="font-size:12px;margin-top:2px;">${s.cohort}</div>
          </td>
          <td><span class="code-tag">${s.seat_label || '—'}</span></td>
          <td>
            <div class="progress-wrap">
              <div class="progress-bar">
                <div class="progress-fill ${App.progressClass(att)}" style="width:${att}%;"></div>
              </div>
              <span class="mono" style="font-weight:700;min-width:42px;">${att.toFixed(0)}%</span>
            </div>
          </td>
          <td>${App.badgeForStatus(s.standing)}</td>
          <td style="text-align:right;white-space:nowrap;">
            <button type="button" class="btn btn-secondary btn-sm view-student-btn" data-id="${s.id}">View</button>
            <button type="button" class="btn btn-ghost btn-sm edit-student-btn" data-id="${s.id}">Edit</button>
            <button type="button" class="btn btn-danger-soft btn-sm delete-student-btn" data-id="${s.id}">Delete</button>
          </td>
        </tr>`;
      })
      .join('');

    tableBody.querySelectorAll('.view-student-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stu = students.find((s) => s.id === Number(btn.dataset.id));
        if (stu) openDrawer(stu);
      });
    });

    tableBody.querySelectorAll('.edit-student-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stu = students.find((s) => s.id === Number(btn.dataset.id));
        if (stu) openEditModal(stu);
      });
    });

    tableBody.querySelectorAll('.delete-student-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const stu = students.find((s) => s.id === Number(btn.dataset.id));
        if (!stu) return;
        if (!window.confirm(`Delete student ${stu.full_name} (${stu.student_code}) from MySQL?`)) return;
        try {
          await API.deleteStudent(stu.id);
          App.showToast(`Deleted ${stu.full_name}.`, 'success');
          await Promise.all([loadClassrooms(), loadStudents()]);
        } catch (err) {
          App.showToast(err.message || 'Failed to delete student.', 'warning');
        }
      });
    });
  }

  document.querySelectorAll('th.sortable').forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.dataset.sort;
      if (sortKey === key) {
        sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        sortKey = key;
        sortDir = key === 'attendance_rate' ? 'desc' : 'asc';
      }
      renderTable();
    });
  });

  let searchTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadStudents, 220);
  });
  courseFilter.addEventListener('change', loadStudents);
  statusFilter.addEventListener('change', loadStudents);

  document.getElementById('exportStudentsCsv').addEventListener('click', () => {
    const rows = students.map((s) => [
      s.student_code,
      s.full_name,
      s.email,
      s.course_code || 'Unassigned',
      s.cohort,
      s.seat_label || '',
      `${s.attendance_rate}%`,
      s.standing
    ]);
    App.downloadCSV(
      'edupulse-students.csv',
      ['Student Code', 'Full Name', 'Email', 'Course', 'Cohort', 'Seat', 'Attendance', 'Standing'],
      rows
    );
    App.showToast(`Exported ${rows.length} student records to CSV.`, 'success');
  });

  function toggleModal(open) {
    addModal.classList.toggle('open', open);
  }

  function openAddModal() {
    editIdInput.value = '';
    modalTitle.textContent = 'Add Student to Roster';
    addForm.reset();
    newStuCode.value = `STU-${1140 + students.length}`;
    newStuAttendance.value = 92;
    toggleModal(true);
  }

  function openEditModal(s) {
    editIdInput.value = String(s.id);
    modalTitle.textContent = `Edit ${s.full_name}`;
    newStuCode.value = s.student_code || '';
    newStuSeat.value = s.seat_label || '';
    newStuName.value = s.full_name || '';
    newStuEmail.value = s.email || '';
    newStuCourse.value = s.classroom_id ? String(s.classroom_id) : '';
    newStuCohort.value = s.cohort || 'Sophomore';
    newStuStanding.value = s.standing || 'High';
    newStuAttendance.value = s.attendance_rate ?? 90;
    toggleModal(true);
  }

  document.getElementById('openAddStudentBtn').addEventListener('click', openAddModal);
  document.getElementById('closeAddStudentModal').addEventListener('click', () => toggleModal(false));
  document.getElementById('cancelAddStudent').addEventListener('click', () => toggleModal(false));
  addModal.addEventListener('click', (e) => {
    if (e.target === addModal) toggleModal(false);
  });

  addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = editIdInput.value.trim();
    const payload = {
      student_code: newStuCode.value.trim().toUpperCase(),
      full_name: newStuName.value.trim(),
      email: newStuEmail.value.trim(),
      cohort: newStuCohort.value,
      classroom_id: newStuCourse.value ? Number(newStuCourse.value) : null,
      seat_label: newStuSeat.value.trim() || null,
      attendance_rate: Number(newStuAttendance.value),
      standing: newStuStanding.value
    };

    try {
      if (editId) {
        await API.updateStudent(editId, payload);
        App.showToast(`${payload.full_name} updated in MySQL.`, 'success');
      } else {
        await API.createStudent(payload);
        App.showToast(`${payload.full_name} added to MySQL.`, 'success');
      }
      toggleModal(false);
      await Promise.all([loadClassrooms(), loadStudents()]);
    } catch (err) {
      App.showToast(err.message || 'Unable to save student.', 'warning');
    }
  });

  const drawer = document.getElementById('studentDrawer');
  const closeDrawer = () => drawer.classList.remove('open');
  document.getElementById('closeDrawerBtn').addEventListener('click', closeDrawer);
  document.getElementById('drawerCloseFooter').addEventListener('click', closeDrawer);
  drawer.addEventListener('click', (e) => {
    if (e.target === drawer) closeDrawer();
  });

  document.getElementById('drawerNudgeBtn').addEventListener('click', () => {
    if (!activeDrawerStudent) return;
    closeDrawer();
    openEditModal(activeDrawerStudent);
  });

  async function openDrawer(s) {
    activeDrawerStudent = s;
    document.getElementById('drawerAvatar').textContent = App.initials(s.full_name);
    document.getElementById('drawerStudentName').textContent = s.full_name;
    document.getElementById('drawerStudentMeta').textContent = `${s.student_code} • ${s.course_code || 'Unassigned'} • ${s.cohort}`;

    let history = [];
    try {
      const recRes = await API.listEngagementRecords({ student_id: s.id, limit: 10 });
      history = recRes.records || [];
    } catch (_) {}

    const sparkValues = history.length
      ? history.slice().reverse().map((r) => Number(r.attention_score))
      : [Number(s.attendance_rate || 85)];

    document.getElementById('drawerBody').innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;background:var(--bg-app);padding:14px;border-radius:10px;border:1px solid var(--border);">
        <div>
          <div class="text-muted text-sm">Current Standing</div>
          <div style="margin-top:4px;">${App.badgeForStatus(s.standing)}</div>
        </div>
        <div style="text-align:right;">
          <div class="text-muted text-sm">Assigned Seat</div>
          <div class="mono" style="font-weight:700;margin-top:2px;">${s.seat_label || '—'}</div>
        </div>
      </div>

      <div class="grid-3" style="grid-template-columns:repeat(2,1fr);gap:10px;">
        <div class="card" style="padding:12px;box-shadow:none;">
          <div class="text-muted" style="font-size:11.5px;">Attendance Rate</div>
          <div class="mono" style="font-size:20px;font-weight:700;margin-top:4px;">${Number(s.attendance_rate).toFixed(1)}%</div>
        </div>
        <div class="card" style="padding:12px;box-shadow:none;">
          <div class="text-muted" style="font-size:11.5px;">Logged Records</div>
          <div class="mono" style="font-size:20px;font-weight:700;margin-top:4px;">${history.length}</div>
        </div>
      </div>

      <div class="card" style="padding:16px;box-shadow:none;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong style="font-size:13.5px;">Engagement Observation History</strong>
          <span class="badge badge-primary">MySQL</span>
        </div>
        <div id="drawerSparkline"></div>
      </div>

      <div class="card" style="padding:14px;box-shadow:none;">
        <strong style="font-size:13px;display:block;margin-bottom:8px;">Recent Database Records</strong>
        <div class="feed-list">
          ${
            history.length
              ? history
                  .slice(0, 4)
                  .map(
                    (r) => `
                <div class="feed-item">
                  <div style="flex:1;">
                    <div style="font-weight:600;font-size:12px;">${r.course_code || ''} — Attention ${r.attention_score}% • Participation ${r.participation_score}%</div>
                    <div class="text-muted" style="font-size:11.5px;">${r.notes || r.source_type} (${r.recorded_at})</div>
                  </div>
                </div>`
                  )
                  .join('')
              : `<div class="text-muted text-sm">No individual engagement records logged yet for this student.</div>`
          }
        </div>
      </div>
    `;

    const nudgeBtn = document.getElementById('drawerNudgeBtn');
    if (nudgeBtn) nudgeBtn.textContent = 'Edit Student';

    drawer.classList.add('open');
    Charts.renderSparkline('drawerSparkline', sparkValues, '#0f5c6e');
  }

  await Promise.all([loadClassrooms(), loadStudents()]);
});
