/* ==========================================================================
   EduPulse — Student Portal Login & Activation Controller
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  const API = window.EduPulseAPI;

  const tabSignIn = document.getElementById('tabSignIn');
  const tabActivate = document.getElementById('tabActivate');
  const loginForm = document.getElementById('studentLoginForm');
  const activateForm = document.getElementById('studentActivateForm');
  const errBox = document.getElementById('stuAuthError');
  const successBox = document.getElementById('stuAuthSuccess');
  const successMsg = document.getElementById('stuAuthSuccessMsg');

  const stuIdentifier = document.getElementById('stuIdentifier');
  const stuPassword = document.getElementById('stuPassword');
  const stuRememberMe = document.getElementById('stuRememberMe');
  const toggleStuPwdBtn = document.getElementById('toggleStuPwdBtn');

  function clearBanners() {
    errBox.classList.remove('visible');
    errBox.textContent = '';
    successBox.classList.remove('visible');
    successMsg.textContent = '';
  }

  function showError(msg) {
    errBox.textContent = msg;
    errBox.classList.add('visible');
    successBox.classList.remove('visible');
  }

  function switchMode(mode) {
    clearBanners();
    if (mode === 'activate') {
      tabActivate.classList.add('active');
      tabSignIn.classList.remove('active');
      loginForm.style.display = 'none';
      activateForm.style.display = 'flex';
    } else {
      tabSignIn.classList.add('active');
      tabActivate.classList.remove('active');
      activateForm.style.display = 'none';
      loginForm.style.display = 'flex';
    }
  }

  tabSignIn.addEventListener('click', () => switchMode('signin'));
  tabActivate.addEventListener('click', () => switchMode('activate'));
  document.getElementById('goActivateHint').addEventListener('click', () => switchMode('activate'));

  const params = new URLSearchParams(window.location.search);
  if (params.get('auth') === 'required') {
    showError('Please sign in with your student account to access the Student Portal.');
  }

  if (toggleStuPwdBtn) {
    toggleStuPwdBtn.addEventListener('click', () => {
      stuPassword.type = stuPassword.type === 'password' ? 'text' : 'password';
    });
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearBanners();

    const identifier = stuIdentifier.value.trim();
    const password = stuPassword.value;
    if (!identifier || !password) {
      showError('Please enter your Student Email/ID and password.');
      return;
    }

    const btn = loginForm.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      const res = await API.studentLogin({
        identifier,
        password,
        remember_me: Boolean(stuRememberMe.checked)
      });
      if (res && res.student) {
        sessionStorage.setItem('edupulse_student', JSON.stringify(res.student));
      }
      window.location.href = 'student-dashboard.html';
    } catch (err) {
      showError(err.message || 'Student sign in failed.');
    } finally {
      btn.disabled = false;
    }
  });

  activateForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearBanners();

    const studentCode = document.getElementById('actStudentCode').value.trim().toUpperCase();
    const email = document.getElementById('actEmail').value.trim().toLowerCase();
    const password = document.getElementById('actPassword').value;
    const confirm = document.getElementById('actConfirmPassword').value;

    if (!studentCode || !email) {
      showError('Student ID and Institutional Email are required.');
      return;
    }
    if (password.length < 8) {
      showError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      showError('Passwords do not match.');
      return;
    }

    const btn = activateForm.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      const res = await API.studentActivate({
        student_code: studentCode,
        email,
        password
      });
      switchMode('signin');
      stuIdentifier.value = res.email || email;
      stuPassword.value = '';
      successMsg.textContent = res.message || 'Account activated! Please sign in.';
      successBox.classList.add('visible');
    } catch (err) {
      showError(err.message || 'Unable to activate student account.');
    } finally {
      btn.disabled = false;
    }
  });
});
