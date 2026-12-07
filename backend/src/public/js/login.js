(function () {
  const form = document.getElementById('login-form');
  const alertEl = document.getElementById('alert');
  const googleBlock = document.getElementById('google-block');

  function showError(message) {
    alertEl.textContent = message;
    alertEl.classList.remove('hidden');
  }

  function hideError() {
    alertEl.classList.add('hidden');
    alertEl.textContent = '';
  }

  const params = new URLSearchParams(window.location.search);
  if (params.get('error') === 'google_denied') {
    showError('Google sign-in was cancelled or not allowed for this account.');
  } else if (params.get('error') === 'google_disabled') {
    showError('Google OAuth is not configured on this server.');
  }

  fetch('/auth/status', { credentials: 'same-origin' })
    .then((r) => r.json())
    .then((data) => {
      if (data.authenticated && data.user && data.user.role === 'admin') {
        const next = params.get('next') || '/admin';
        window.location.href = next.startsWith('/') ? next : '/admin';
        return;
      }
      if (data.googleOAuth) {
        googleBlock.classList.remove('hidden');
      }
    })
    .catch(() => {});

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideError();

    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    try {
      const res = await fetch('/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showError(data.error || 'Login failed.');
        return;
      }
      const next = params.get('next') || '/admin';
      window.location.href = next.startsWith('/') ? next : '/admin';
    } catch (err) {
      showError('Could not reach the server.');
    }
  });
})();
