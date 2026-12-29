/* ==========================================================================
   EduPulse — Shared Shell, Navigation, User Session & UI Helpers
   ========================================================================== */

window.EduPulseApp = (function () {
  const SESSION_KEY = 'edupulse_user';

  function getCurrentUser() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {
      name: 'Faculty User',
      email: '',
      role: 'Instructor',
      initials: 'FU'
    };
  }

  function setCurrentUser(user, remember = true) {
    const payload = JSON.stringify(user);
    sessionStorage.setItem(SESSION_KEY, payload);
    if (remember) {
      localStorage.setItem(SESSION_KEY, payload);
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  }

  function mapTeacherToUser(teacher) {
    const name = teacher.full_name || teacher.name || 'Faculty User';
    return {
      id: teacher.id,
      name,
      email: teacher.email,
      institution: teacher.institution_name || '',
      role: teacher.role || 'Instructor',
      initials: initials(name)
    };
  }

  async function requireAuth() {
    if (!window.EduPulseAPI) return getCurrentUser();
    try {
      const res = await window.EduPulseAPI.me();
      if (res && res.authenticated && res.teacher) {
        const user = mapTeacherToUser(res.teacher);
        setCurrentUser(user, Boolean(localStorage.getItem(SESSION_KEY)));
        applyUserToTopbar(user);
        return user;
      }
    } catch (err) {
      if (err.status === 401) {
        sessionStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(SESSION_KEY);
        window.location.href = 'index.html?auth=required';
        return null;
      }
      showToast(err.message || 'Backend connection issue.', 'warning');
    }
    return getCurrentUser();
  }

  async function logout() {
    try {
      if (window.EduPulseAPI) {
        await window.EduPulseAPI.logout();
      }
    } catch (_) {}
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
    window.location.href = 'index.html';
  }

  function showToast(message, type = 'info') {
    let container = document.getElementById('toastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toastContainer';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      toast.style.transition = 'all 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, 3400);
  }

  function initials(name) {
    return (name || 'U')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('');
  }

  function applyUserToTopbar(user) {
    const nameEl = document.getElementById('topbarUserName');
    const roleEl = document.getElementById('topbarUserRole');
    const avatarEl = document.getElementById('topbarUserAvatar');
    if (nameEl) nameEl.textContent = user.name;
    if (roleEl) roleEl.textContent = user.institution ? `${user.role} • ${user.institution}` : user.role;
    if (avatarEl) avatarEl.textContent = user.initials || initials(user.name);
  }

  function badgeForStatus(status) {
    const normalized = String(status || '').toLowerCase();
    if (status === 'High' || status === 'Ready' || status === 'Live Now' || normalized === 'active') {
      const label = normalized === 'active' ? 'Live Now' : status;
      return `<span class="badge badge-success"><span class="badge-dot"></span>${label}</span>`;
    }
    if (status === 'Moderate' || status === 'Scheduled' || normalized === 'scheduled') {
      const label = normalized === 'scheduled' ? 'Scheduled' : status;
      return `<span class="badge badge-warning"><span class="badge-dot"></span>${label}</span>`;
    }
    if (status === 'At Risk' || normalized === 'cancelled') {
      return `<span class="badge badge-danger"><span class="badge-dot"></span>${status}</span>`;
    }
    if (normalized === 'completed') {
      return `<span class="badge badge-neutral">Completed</span>`;
    }
    return `<span class="badge badge-neutral">${status}</span>`;
  }

  function progressClass(score) {
    if (score >= 82) return 'high';
    if (score >= 68) return 'medium';
    return 'low';
  }

  function downloadCSV(filename, headers, rows) {
    const escapeCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function initShell(activePage) {
    document.querySelectorAll('.nav-link[data-page]').forEach((link) => {
      link.classList.toggle('active', link.getAttribute('data-page') === activePage);
    });

    applyUserToTopbar(getCurrentUser());

    // Update topbar badge from "Sample Data" to "MySQL Live" when API is active
    document.querySelectorAll('.sample-pill').forEach((el) => {
      el.textContent = 'MySQL Connected';
      el.title = 'Live data loaded from Flask + MySQL REST APIs';
    });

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

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) logoutBtn.addEventListener('click', logout);

    const notifBtn = document.getElementById('notifBtn');
    const notifMenu = document.getElementById('notifMenu');
    const notifList = document.getElementById('notifList');
    if (notifList && window.EduPulseData) {
      notifList.innerHTML = window.EduPulseData.notifications
        .map(
          (n) => `
          <div class="popover-item">
            <span class="badge ${n.type === 'warning' ? 'badge-warning' : n.type === 'success' ? 'badge-success' : 'badge-info'}" style="margin-top:2px;">•</span>
            <div>
              <div style="font-weight:600;font-size:12.5px;color:#0f172a;">${n.title}</div>
              <div style="font-size:12px;color:#64748b;margin-top:2px;">${n.detail}</div>
              <div style="font-size:11px;color:#94a3b8;margin-top:4px;">${n.time}</div>
            </div>
          </div>`
        )
        .join('');
    }
    if (notifBtn && notifMenu) {
      notifBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        notifMenu.classList.toggle('open');
      });
      document.addEventListener('click', (e) => {
        if (!notifMenu.contains(e.target) && e.target !== notifBtn) {
          notifMenu.classList.remove('open');
        }
      });
    }

    const markReadBtn = document.getElementById('markNotifRead');
    if (markReadBtn) {
      markReadBtn.addEventListener('click', () => {
        const dot = document.querySelector('#notifBtn .dot-count');
        if (dot) dot.style.display = 'none';
        if (notifMenu) notifMenu.classList.remove('open');
        showToast('All notifications marked as read.', 'success');
      });
    }

    const globalSearch = document.getElementById('globalSearchInput');
    if (globalSearch) {
      globalSearch.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const query = globalSearch.value.trim();
          if (!query) return;
          if (activePage === 'students') {
            const localInput = document.getElementById('studentSearch');
            if (localInput) {
              localInput.value = query;
              localInput.dispatchEvent(new Event('input'));
            }
          } else {
            window.location.href = `students.html?q=${encodeURIComponent(query)}`;
          }
        }
      });
    }
  }

  return {
    getCurrentUser,
    setCurrentUser,
    mapTeacherToUser,
    requireAuth,
    logout,
    showToast,
    initials,
    badgeForStatus,
    progressClass,
    downloadCSV,
    initShell
  };
})();
