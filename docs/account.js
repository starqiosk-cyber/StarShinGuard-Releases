const config = window.STARSHINGUARD_CONFIG || {};
const baseUrl = (config.supabaseUrl || '').replace(/\/$/, '');
const publicKey = config.publishableKey || '';
const state = { mode: 'login', session: null };
const form = document.querySelector('#account-form');
const authPanel = document.querySelector('#auth-panel');
const dashboard = document.querySelector('#dashboard');
const authMessage = document.querySelector('#auth-message');
const dashboardMessage = document.querySelector('#dashboard-message');

document.querySelector('#login-tab').addEventListener('click', () => setMode('login'));
document.querySelector('#register-tab').addEventListener('click', () => setMode('register'));
document.querySelector('#logout-button').addEventListener('click', logout);
document.querySelector('#download-button').addEventListener('click', downloadInstaller);
form.addEventListener('submit', submitAccountForm);

function setMode(mode) {
  state.mode = mode;
  document.querySelector('#login-tab').classList.toggle('is-active', mode === 'login');
  document.querySelector('#register-tab').classList.toggle('is-active', mode === 'register');
  document.querySelector('#submit-button').textContent = mode === 'login' ? 'Sign in' : 'Create account';
  document.querySelector('#password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  setMessage(authMessage, mode === 'register' ? 'Choose a username. You can sign in after a license is assigned to it.' : '', false);
}

function setMessage(element, message, error) {
  element.textContent = message;
  element.classList.toggle('is-error', Boolean(error));
}

function ready() {
  return Boolean(baseUrl && publicKey && !baseUrl.includes('YOUR_PROJECT_REF') && !publicKey.includes('YOUR_SUPABASE'));
}

async function requestFunction(name, body, token = '') {
  const headers = { apikey: publicKey, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}/functions/v1/${name}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
  return result;
}

async function submitAccountForm(event) {
  event.preventDefault();
  if (!ready()) return setMessage(authMessage, 'Account service is not configured yet.', true);
  const username = form.username.value.trim().toLowerCase();
  const password = form.password.value;
  if (!/^[a-z0-9_]{3,24}$/.test(username)) return setMessage(authMessage, 'Username must be 3–24 letters, numbers, or underscores.', true);
  if (password.length < 10) return setMessage(authMessage, 'Use a password with at least 10 characters.', true);
  const submit = document.querySelector('#submit-button');
  submit.disabled = true;
  try {
    if (state.mode === 'register') {
      setMessage(authMessage, 'Creating your account…', false);
      await requestFunction('register-starshinguard-account', { username, password });
      setMode('login');
      setMessage(authMessage, 'Account created. Sign in after a license is assigned to your username.', false);
      return;
    }
    setMessage(authMessage, 'Signing in…', false);
    let session;
    try {
      session = await requestFunction('starshinguard-account-login', { username, password });
    } catch (error) {
      throw error;
    }
    if (!session.access_token) throw new Error('invalid_credentials');
    state.session = session;
    await showDashboard(username);
  } catch (error) {
    state.session = null;
    setMessage(authMessage, readableError(error.message), true);
  } finally { submit.disabled = false; }
}

async function showDashboard(username) {
  const data = await requestFunction('starshinguard-account-licenses', {}, state.session.access_token);
  authPanel.hidden = true;
  dashboard.hidden = false;
  document.querySelector('#account-name').textContent = data.username || username;
  const list = document.querySelector('#license-list');
  list.replaceChildren();
  for (const license of data.licenses || []) {
    const row = document.createElement('div');
    row.className = 'license-row';
    const details = document.createElement('div');
    details.className = 'license-details';
    const code = document.createElement('code');
    code.textContent = license.license_code || `License ${String(license.license_id).slice(0, 8).toUpperCase()}`;
    const status = document.createElement('span');
    status.className = `license-state${license.status === 'used' ? ' used' : ''}`;
    status.textContent = license.status;
    details.append(code, status);
    row.append(details);
    if (license.license_code) {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'button button-quiet license-copy';
      copy.textContent = 'Copy code';
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(license.license_code);
          copy.textContent = 'Copied';
          setTimeout(() => { copy.textContent = 'Copy code'; }, 1400);
        } catch { setMessage(dashboardMessage, 'Could not copy code. Select and copy it manually.', true); }
      });
      row.append(copy);
    }
    list.append(row);
  }
  setMessage(dashboardMessage, `${list.childElementCount} license${list.childElementCount === 1 ? '' : 's'} assigned. Select Copy code to activate one on your device.`, false);
}

async function downloadInstaller() {
  if (!state.session) return;
  const button = document.querySelector('#download-button');
  button.disabled = true;
  try {
    const { file_name, parts } = await requestFunction('starshinguard-installer-link', {}, state.session.access_token);
    if (!Array.isArray(parts) || parts.length < 1) throw new Error('installer_unavailable');
    const chunks = [];
    for (let index = 0; index < parts.length; index++) {
      setMessage(dashboardMessage, `Downloading installer part ${index + 1} of ${parts.length}…`, false);
      const response = await fetch(parts[index].url);
      if (!response.ok) throw new Error('installer_unavailable');
      const chunk = await response.blob();
      if (chunk.size !== parts[index].bytes) throw new Error('download_integrity_failed');
      const digest = await crypto.subtle.digest('SHA-256', await chunk.arrayBuffer());
      const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
      if (hash !== parts[index].sha256) throw new Error('download_integrity_failed');
      chunks.push(chunk);
    }
    setMessage(dashboardMessage, 'Preparing installer…', false);
    const blob = new Blob(chunks, { type: 'application/vnd.microsoft.portable-executable' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = file_name || 'StarShinGuard.Setup.exe';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    setMessage(dashboardMessage, 'Installer downloaded and verified.', false);
  } catch (error) { setMessage(dashboardMessage, readableError(error.message), true); }
  finally { button.disabled = false; }
}

function logout() {
  state.session = null;
  dashboard.hidden = true;
  authPanel.hidden = false;
  form.reset();
  setMode('login');
}

function readableError(code) {
  const messages = {
    no_licenses_assigned: 'No license is assigned to that username. Contact the license issuer.',
    no_licenses_assigned: 'No license is assigned to this account yet. Contact the license issuer.',
    no_available_licenses: 'No license is assigned to this account yet. Contact the license issuer.',
    username_taken: 'That username is already registered.',
    username_taken_or_unavailable: 'That username is already registered or unavailable.',
    invalid_credentials_format: 'Check the username and use a password with at least 10 characters.',
    license_required: 'This account has no assigned licenses. Contact the license issuer.',
    invalid_credentials: 'Username or password was not accepted.',
    installer_unavailable: 'The installer is not available yet. Please try again later.',
    download_integrity_failed: 'The installer download did not pass its integrity check. Retry the download.',
  };
  return messages[code] || code.replaceAll('_', ' ');
}

if (!ready()) setMessage(authMessage, 'Setup pending: configure website/account-config.js with the public Supabase project URL and publishable key.', true);
