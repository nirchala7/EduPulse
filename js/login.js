/* ==========================================================================
   EduPulse — Login Page Controller (Flask + MySQL Session Authentication)
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  const App = window.EduPulseApp;
  const API = window.EduPulseAPI;

  const roleButtons = document.querySelectorAll('.role-option');
  const emailInput = document.getElementById('loginEmail');
  const passwordInput = document.getElementById('loginPassword');
  const rememberInput = document.getElementById('rememberMe');
  const togglePwdBtn = document.getElementById('togglePasswordBtn');
  const eyeShow = document.getElementById('eyeIconShow');
  const eyeHide = document.getElementById('eyeIconHide');
  const loginForm = document.getElementById('loginForm');
  const loginError = document.getElementById('loginError');
  const emailError = document.getElementById('loginEmailError');
  const passwordError = document.getElementById('loginPasswordError');
  const quickDemoBtn = document.getElementById('quickDemoBtn');

  // Forgot Password Modal Elements
  const forgotBtn = document.getElementById('forgotPasswordBtn');
  const forgotModal = document.getElementById('forgotModal');
  const closeForgotModal = document.getElementById('closeForgotModal');
  const cancelForgotBtn = document.getElementById('cancelForgotBtn');
  const forgotForm = document.getElementById('forgotForm');
  const resetEmailInput = document.getElementById('resetEmail');
  const resetEmailError = document.getElementById('resetEmailError');
  const resetFeedback = document.getElementById('resetFeedback');
  const resetTargetEmail = document.getElementById('resetTargetEmail');

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function setFieldError(inputEl, errEl, message) {
    if (message) {
      inputEl.classList.add('invalid');
      errEl.textContent = message;
      errEl.classList.add('visible');
    } else {
      inputEl.classList.remove('invalid');
      errEl.textContent = '';
      errEl.classList.remove('visible');
    }
  }

  function clearErrors() {
    loginError.classList.remove('visible');
    loginError.textContent = '';
    setFieldError(emailInput, emailError, '');
    setFieldError(passwordInput, passwordError, '');
  }

  const params = new URLSearchParams(window.location.search);
  const prefillEmail = params.get('email');
  if (prefillEmail) {
    emailInput.value = prefillEmail;
    roleButtons.forEach((b) => b.classList.remove('active'));
  }
  if (params.get('auth') === 'required') {
    loginError.textContent = 'Please sign in with your faculty account to access the workspace.';
    loginError.classList.add('visible');
  }

  roleButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      roleButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      emailInput.value = btn.dataset.email;
      passwordInput.value = 'demo-access-2026';
      clearErrors();
    });
  });

  emailInput.addEventListener('input', () => setFieldError(emailInput, emailError, ''));
  passwordInput.addEventListener('input', () => setFieldError(passwordInput, passwordError, ''));

  if (togglePwdBtn) {
    togglePwdBtn.addEventListener('click', () => {
      const show = passwordInput.type === 'password';
      passwordInput.type = show ? 'text' : 'password';
      togglePwdBtn.setAttribute('aria-pressed', String(show));
      togglePwdBtn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      if (eyeShow && eyeHide) {
        eyeShow.style.display = show ? 'none' : 'block';
        eyeHide.style.display = show ? 'block' : 'none';
      }
    });
  }

  function toggleForgotModal(open) {
    if (!forgotModal) return;
    forgotModal.classList.toggle('open', open);
    if (open) {
      resetEmailInput.value = emailInput.value.trim();
      setFieldError(resetEmailInput, resetEmailError, '');
      resetFeedback.classList.remove('visible');
    }
  }

  if (forgotBtn) forgotBtn.addEventListener('click', () => toggleForgotModal(true));
  if (closeForgotModal) closeForgotModal.addEventListener('click', () => toggleForgotModal(false));
  if (cancelForgotBtn) cancelForgotBtn.addEventListener('click', () => toggleForgotModal(false));
  if (forgotModal) {
    forgotModal.addEventListener('click', (e) => {
      if (e.target === forgotModal) toggleForgotModal(false);
    });
  }

  if (forgotForm) {
    forgotForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const target = resetEmailInput.value.trim();
      if (!emailRegex.test(target)) {
        setFieldError(resetEmailInput, resetEmailError, 'Please enter a valid institutional email.');
        return;
      }
      setFieldError(resetEmailInput, resetEmailError, '');
      resetTargetEmail.textContent = target;
      resetFeedback.classList.add('visible');
    });
  }

  async function performLogin(email, password) {
    const submitBtn = loginForm.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    try {
      const res = await API.login({
        email,
        password,
        remember_me: Boolean(rememberInput && rememberInput.checked)
      });
      const user = App.mapTeacherToUser(res.teacher);
      App.setCurrentUser(user, Boolean(rememberInput && rememberInput.checked));
      window.location.href = 'dashboard.html';
    } catch (err) {
      loginError.textContent = err.message || 'Sign in failed. Please check your credentials.';
      loginError.classList.add('visible');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  if (quickDemoBtn) {
    quickDemoBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      clearErrors();
      const email = emailInput.value.trim() || 'e.vance@northbridge.edu';
      const password = passwordInput.value || 'demo-access-2026';
      await performLogin(email, password);
    });
  }

  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErrors();

      const email = emailInput.value.trim();
      const password = passwordInput.value;
      let valid = true;

      if (!emailRegex.test(email)) {
        setFieldError(emailInput, emailError, 'Please enter a valid institutional email address.');
        valid = false;
      }

      if (!password || password.length < 6) {
        setFieldError(passwordInput, passwordError, 'Password must be at least 6 characters.');
        valid = false;
      }

      if (!valid) {
        loginError.textContent = 'Please correct the highlighted fields to sign in.';
        loginError.classList.add('visible');
        return;
      }

      await performLogin(email, password);
    });
  }
});
