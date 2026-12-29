/* ==========================================================================
   EduPulse — Student Portal Dashboard Controller
   ========================================================================== */

document.addEventListener('DOMContentLoaded', async () => {
  const App = window.EduPulseApp;
  const API = window.EduPulseAPI;

  // Mobile sidebar controls
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  const openBtn = document.getElementById('mobileMenuBtn');
  const closeBtn = document.getElementById('sidebarCloseBtn');
  function toggleSidebar(open) {
    if (!sidebar || !backdrop) return;
    sidebar.classList.toggle('open', open);
    backdrop.classList.toggle('open', open);
  }
  if (openBtn) openBtn.addEventListener('click', () => toggleSidebar(true));
  if (closeBtn) closeBtn.addEventListener('click', () => toggleSidebar(false));
  if (backdrop) backdrop.addEventListener('click', () => toggleSidebar(false));

  // Sidebar smooth highlight
  document.querySelectorAll('.nav-link[data-stu-nav]').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.nav-link[data-stu-nav]').forEach((l) => l.classList.remove('active'));
      link.classList.add('active');
      toggleSidebar(false);
    });
  });

  // Logout
  document.getElementById('studentLogoutBtn').addEventListener('click', async () => {
    try {
      await API.studentLogout();
    } catch (_) {}
    sessionStorage.removeItem('edupulse_student');
    window.location.href = 'student-login.html';
  });

  // Authenticate student session
  let student = null;
  try {
    const meRes = await API.studentMe();
    if (!meRes || !meRes.authenticated || !meRes.student) {
      window.location.href = 'student-login.html?auth=required';
      return;
    }
    student = meRes.student;
  } catch (err) {
    if (err.status === 401) {
      window.location.href = 'student-login.html?auth=required';
      return;
    }
    App.showToast(err.message || 'Unable to verify student session.', 'warning');
    return;
  }

  function renderProfile(s) {
    document.getElementById('stuAvatar').textContent = App.initials(s.full_name);
    document.getElementById('stuTopName').textContent = s.full_name;
    document.getElementById('stuTopCode').textContent = s.student_code;

    document.getElementById('cardStuName').textContent = s.full_name;
    document.getElementById('cardStuCode').textContent = s.student_code;
    document.getElementById('cardStuCohort').textContent = `${s.cohort} • Seat ${s.seat_label || '—'}`;

    document.getElementById('cardClassroomCode').textContent = s.course_code || 'Unassigned';
    document.getElementById('cardClassroomName').textContent = s.course_name || 'No classroom assigned yet';

    const infoGrid = document.getElementById('stuClassroomInfoGrid');
    if (!s.classroom_id) {
      infoGrid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">You are not assigned to a classroom yet. Contact your instructor.</div>`;
      return;
    }

    infoGrid.innerHTML = `
      <div class="room-info-item"><div class="room-info-label">Course</div><div class="room-info-value">${s.course_code} — ${s.course_name}</div></div>
      <div class="room-info-item"><div class="room-info-label">Instructor</div><div class="room-info-value">${s.teacher_name || 'Assigned Faculty'}</div></div>
      <div class="room-info-item"><div class="room-info-label">Location</div><div class="room-info-value">${s.building} • ${s.room_number}</div></div>
      <div class="room-info-item"><div class="room-info-label">Schedule &amp; Mode</div><div class="room-info-value">${s.schedule_label || 'Scheduled'} • ${s.modality}</div></div>
    `;
  }

  async function loadPolls() {
    const activeContainer = document.getElementById('activePollsContainer');
    const submittedBody = document.getElementById('submittedPollsBody');

    activeContainer.innerHTML = '<div class="empty-state">Loading active polls...</div>';

    try {
      const res = await API.listStudentPolls();
      const polls = res.polls || [];

      const activePolls = polls.filter((p) => p.status === 'active');
      const submittedPolls = polls.filter((p) => p.has_submitted);

      document.getElementById('cardActivePollCount').textContent = activePolls.length;
      document.getElementById('cardSubmittedCount').textContent = submittedPolls.length;
      document.getElementById('stuActiveBadge').textContent = activePolls.length;

      if (!activePolls.length) {
        activeContainer.innerHTML = `
          <div class="empty-state">
            No active polls in your classroom right now. Click <strong>Refresh Polls</strong> when your instructor launches a poll.
          </div>`;
      } else {
        activeContainer.innerHTML = activePolls
          .map((p) => {
            const alreadySubmitted = p.has_submitted;
            const locked = alreadySubmitted && !p.allow_resubmission;
            return `
            <div class="card" style="margin-bottom:14px;box-shadow:none;background:var(--bg-app);">
              <div class="card-header" style="background:#ffffff;">
                <div>
                  <span class="code-tag">${p.course_code}</span>
                  <strong style="font-size:15px;margin-left:6px;color:var(--navy);">${p.question}</strong>
                  <div class="text-muted text-sm" style="margin-top:3px;">
                    Instructor: ${p.teacher_name} ${p.allow_resubmission ? '• Resubmission enabled' : '• Single submission'}
                  </div>
                </div>
                ${
                  alreadySubmitted
                    ? '<span class="badge badge-success">Submitted</span>'
                    : '<span class="badge badge-info">Open for Response</span>'
                }
              </div>
              <div class="card-body">
                <form class="stu-poll-form" data-poll-id="${p.id}">
                  <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">
                    ${p.options
                      .map((opt) => {
                        const checked = Number(p.my_option_id) === Number(opt.id) ? 'checked' : '';
                        const disabled = locked ? 'disabled' : '';
                        return `
                          <label style="display:flex;align-items:center;gap:10px;padding:10px 12px;background:#ffffff;border:1px solid var(--border);border-radius:var(--radius-md);cursor:${locked ? 'default' : 'pointer'};">
                            <input type="radio" name="poll_option_${p.id}" value="${opt.id}" ${checked} ${disabled} />
                            <span style="font-weight:500;">${opt.option_text}</span>
                          </label>`;
                      })
                      .join('')}
                  </div>
                  ${
                    locked
                      ? `<div class="demo-auth-notice" style="background:var(--success-bg);border-color:#bbf7d0;color:var(--success-text);">
                           <strong>Response recorded:</strong> Your answer was saved on ${new Date(p.my_submitted_at).toLocaleString()}.
                         </div>`
                      : `<button type="submit" class="btn btn-primary">${alreadySubmitted ? 'Update Response' : 'Submit Answer'}</button>`
                  }
                </form>
              </div>
            </div>`;
          })
          .join('');

        activeContainer.querySelectorAll('.stu-poll-form').forEach((form) => {
          form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const pollId = Number(form.dataset.pollId);
            const selected = form.querySelector(`input[name="poll_option_${pollId}"]:checked`);
            if (!selected) {
              App.showToast('Please select an answer option before submitting.', 'warning');
              return;
            }
            const btn = form.querySelector('button[type="submit"]');
            if (btn) btn.disabled = true;

            try {
              const submitRes = await API.respondToPoll(pollId, Number(selected.value));
              App.showToast(submitRes.message || 'Response saved!', 'success');
              await loadPolls();
            } catch (err) {
              App.showToast(err.message || 'Unable to submit poll response.', 'warning');
            } finally {
              if (btn) btn.disabled = false;
            }
          });
        });
      }

      if (!submittedPolls.length) {
        submittedBody.innerHTML = `<tr><td colspan="4"><div class="empty-state">You have not submitted any poll responses yet.</div></td></tr>`;
      } else {
        submittedBody.innerHTML = submittedPolls
          .map((p) => {
            const chosen = (p.options || []).find((o) => Number(o.id) === Number(p.my_option_id));
            const statusBadge =
              p.status === 'active'
                ? '<span class="badge badge-success">Active</span>'
                : '<span class="badge badge-neutral">Closed</span>';
            const timeStr = p.my_submitted_at ? new Date(p.my_submitted_at).toLocaleString() : '—';
            return `
              <tr>
                <td><span class="code-tag">${p.course_code}</span> <strong>${p.question}</strong></td>
                <td><span class="badge badge-info">${chosen ? chosen.option_text : 'Recorded'}</span></td>
                <td>${statusBadge}</td>
                <td class="mono" style="font-size:12px;">${timeStr}</td>
              </tr>`;
          })
          .join('');
      }
    } catch (err) {
      activeContainer.innerHTML = `<div class="empty-state">${err.message || 'Unable to load polls.'}</div>`;
    }
  }

  document.getElementById('refreshPollsBtn').addEventListener('click', loadPolls);

  renderProfile(student);
  await loadPolls();
});
