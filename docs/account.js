const config = window.STARSHINGUARD_CONFIG || {};
const baseUrl = (config.supabaseUrl || '').replace(/\/$/, '');
const publicKey = config.publishableKey || '';
const SESSION_KEY = 'starshinguard.account.session.v1';
const state = { mode: 'login', session: null, username: '', licenses: [] };
const form = document.querySelector('#account-form');
const authPanel = document.querySelector('#auth-panel');
const authIntro = document.querySelector('#auth-intro');
const loadingPanel = document.querySelector('#account-loading');
const dashboard = document.querySelector('#dashboard');
const authMessage = document.querySelector('#auth-message');
const authPaymentHelp = document.querySelector('#auth-payment-help');
const dashboardMessage = document.querySelector('#dashboard-message');
const checkoutGate = document.querySelector('#checkout-gate');
const checkoutModal = document.querySelector('#checkout-modal');
const purchasePanel = document.querySelector('#purchase-panel');
const purchasePanelHome = purchasePanel.parentElement;
const purchasePanelNext = purchasePanel.nextSibling;
const automaticCheckout = config.automaticCheckout === true;
let currentCheckout = null;
let checkoutCompleted = false;
document.querySelector('#manual-purchase').hidden = automaticCheckout;
document.querySelector('#automatic-purchase').hidden = !automaticCheckout;
if (automaticCheckout) document.querySelector('#purchase-qr-link').hidden = true;
document.querySelector('#checkout-create').addEventListener('click', createCheckout);
document.querySelector('#checkout-verify').addEventListener('click', verifyCheckout);
document.querySelector('#checkout-go-login').addEventListener('click', () => {
  if (state.session) {
    showDashboardFrame();
    loadLicenses();
  } else {
    showAuth('Payment confirmed. Sign in to view your licenses.', false);
    form.elements.username.value = state.username;
    form.elements.password.focus();
  }
});
document.querySelector('#checkout-signout').addEventListener('click', logout);
document.querySelector('#checkout-modal-close').addEventListener('click', () => checkoutModal.close());
checkoutModal.addEventListener('close', () => {
  document.querySelector('#resume-checkout').hidden = !state.username || checkoutCompleted || Boolean(state.session);
  document.querySelector('#buy-licenses-button').setAttribute('aria-expanded', 'false');
});
document.querySelector('#resume-checkout').addEventListener('click', () => {
  document.querySelector('#checkout-modal-body').append(purchasePanel);
  purchasePanel.hidden = false;
  if (!checkoutModal.open) checkoutModal.showModal();
});

document.querySelector('#login-tab').addEventListener('click', () => setMode('login'));
document.querySelector('#register-tab').addEventListener('click', () => setMode('register'));
document.querySelector('#logout-button').addEventListener('click', logout);
document.querySelector('#account-logout-button').addEventListener('click', logout);
document.querySelector('#download-button').addEventListener('click', downloadInstaller);
document.querySelector('#buy-licenses-button').addEventListener('click', () => {
  const button = document.querySelector('#buy-licenses-button');
  const panel = document.querySelector('#purchase-panel');
  if (automaticCheckout && state.session) {
    checkoutCompleted = false;
    document.querySelector('.purchase-history').hidden = true;
    document.querySelector('#checkout-modal-body').append(panel);
    panel.hidden = false;
    restoreCheckout();
    if (!checkoutModal.open) checkoutModal.showModal();
    button.setAttribute('aria-expanded', 'true');
    return;
  }
  panel.hidden = !panel.hidden;
  button.setAttribute('aria-expanded', String(!panel.hidden));
});
document.querySelector('#submit-purchase-request').addEventListener('click', submitPurchaseRequest);
document.querySelector('#buy-licenses-button').addEventListener('click', () => {
  if (state.session && !automaticCheckout) {
    document.querySelector('#purchase-username').value = state.username;
    loadPurchaseRequests();
  }
});

function checkoutStorageKey() { return `starshinguard.checkout.v1.${state.username}`; }
function checkoutMessage(message, error = false) {
  const status = document.querySelector('#checkout-status');
  status.textContent = message;
  status.classList.toggle('is-error', error);
}
function showCheckout(order) {
  currentCheckout = order;
  document.querySelector('#checkout-modal-title').textContent = 'Get your license';
  document.querySelector('#checkout-modal-description').textContent = 'Complete your purchase to access your account.';
  document.querySelector('#checkout-success').hidden = true;
  document.querySelector('#automatic-purchase').hidden = false;
  const active = Boolean(order);
  document.querySelector('#checkout-payment').hidden = !active;
  document.querySelector('#purchase-qr-link').hidden = !active;
  document.querySelector('#checkout-package').hidden = active;
  document.querySelector('#checkout-create').parentElement.hidden = active;
  document.querySelector('#checkout-create').disabled = active;
  document.querySelector('#checkout-package').disabled = active;
  document.querySelector('#checkout-step-label').textContent = active ? 'BINANCE PAY' : 'CHOOSE YOUR PACKAGE';
  document.querySelector('#checkout-step-title').textContent = active ? 'Complete your payment' : 'Choose your licenses';
  document.querySelector('#checkout-step-description').textContent = active ? 'Scan the QR code with Binance Pay, then enter your transaction ID.' : 'Select a package to continue to Binance Pay.';
  if (active) {
    document.querySelector('#checkout-amount').textContent = `${order.amount_usdt} USDT`;
    document.querySelector('#checkout-instructions').textContent = `${order.quantity} licenses · Pay and submit your ID by ${new Date(order.expires_at).toLocaleString()}`;
  }
}
async function restoreCheckout() {
  try {
    const saved = JSON.parse(localStorage.getItem(checkoutStorageKey()) || 'null');
    if (saved && saved.id && saved.expires_at && saved.capability) {
      showCheckout(saved);
      if (Date.parse(saved.expires_at) <= Date.now()) checkoutMessage('This order has expired. If you paid, contact the issuer with your transaction ID before placing another order.', true);
      return;
    }
  } catch { /* Storage may be unavailable. */ }
  showCheckout(null);
}
async function confirmCheckoutUsername() {
  const dialog = document.querySelector('#checkout-confirm');
  document.querySelector('#checkout-confirm-name').textContent = state.username;
  dialog.returnValue = 'cancel';
  return await new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'proceed'), { once: true });
    dialog.showModal();
  });
}
async function createCheckout() {
  if (!await confirmCheckoutUsername()) return;
  const button = document.querySelector('#checkout-create');
  button.disabled = true;
  checkoutMessage('Creating order…');
  try {
    const result = await requestFunction('starshinguard-create-checkout', { username: state.username, package: document.querySelector('input[name="checkout-package"]:checked')?.value });
    if (!result.order?.id || !result.order?.expires_at || !result.capability) throw new Error('checkout_unavailable');
    const order = { ...result.order, capability: result.capability };
    try { localStorage.setItem(checkoutStorageKey(), JSON.stringify(order)); }
    catch { checkoutMessage('Keep this page open until your payment is verified; order recovery is unavailable.', true); showCheckout(order); return; }
    showCheckout(order);
    checkoutMessage('Order created. Pay using the QR code, then enter your transaction ID.');
  } catch (error) { button.disabled = false; checkoutMessage(readableError(error.message), true); }
}
async function verifyCheckout() {
  if (!currentCheckout) return;
  const reference = document.querySelector('#checkout-reference').value.trim();
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(reference)) return checkoutMessage('Enter the Binance transaction ID.', true);
  const button = document.querySelector('#checkout-verify');
  button.disabled = true;
  checkoutMessage('Checking payment…');
  try {
    const result = await requestFunction('starshinguard-verify-checkout', { order_id: currentCheckout.id, capability: currentCheckout.capability, transaction_reference: reference });
    if (result.status !== 'fulfilled') throw new Error('checkout_unavailable');
    checkoutCompleted = true;
    try { localStorage.removeItem(checkoutStorageKey()); } catch { /* The server remains authoritative. */ }
    showCheckout(null);
    document.querySelector('#resume-checkout').hidden = true;
    document.querySelector('#checkout-reference').value = '';
    checkoutMessage('');
    document.querySelector('#automatic-purchase').hidden = true;
    document.querySelector('#checkout-modal-title').textContent = 'Payment successful';
    document.querySelector('#checkout-modal-description').textContent = 'Your licenses are ready.';
    document.querySelector('#checkout-success-username').textContent = state.username;
    document.querySelector('#checkout-success').hidden = false;
    setMessage(authMessage, 'Payment confirmed. Sign in to view your licenses.', false);
  } catch (error) { checkoutMessage(`Payment not verified. ${readableError(error.message)}`, true); }
  finally { button.disabled = false; }
}

async function submitPurchaseRequest() {
  const quantity = Number(document.querySelector('#purchase-quantity').value);
  if (![3, 7].includes(quantity)) return setPurchaseStatus('Choose a license package.', true);
  const transactionReference = document.querySelector('#purchase-reference-input').value.trim();
  const binanceUsername = document.querySelector('#purchase-binance-username').value.trim();
  if (!/^[A-Za-z0-9._-]{2,64}$/.test(binanceUsername)) {
    setPurchaseStatus('Enter the Binance username (2–64 letters, numbers, dots, underscores, or hyphens).', true);
    return;
  }
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(transactionReference)) {
    setPurchaseStatus('Enter the Binance transaction number (6–128 letters, numbers, underscores, or hyphens).', true);
    return;
  }
  const submit = document.querySelector('#submit-purchase-request');
  submit.disabled = true;
  setPurchaseStatus('Submitting payment details…');
  try {
    const result = await requestFunction('starshinguard-create-purchase-request', { quantity, binance_username: binanceUsername, transaction_reference: transactionReference }, state.session.access_token);
    setPurchaseStatus(`Request submitted. Order ID: ${result.order_id}. The issuer will review your payment.`, false);
    document.querySelector('#purchase-reference-input').value = '';
    await loadPurchaseRequests();
  } catch (error) {
    setPurchaseStatus(readableError(error.message), true);
  } finally { submit.disabled = false; }
}

function setPurchaseStatus(message, error = false) {
  const element = document.querySelector('#purchase-status');
  element.textContent = message;
  element.classList.toggle('is-error', Boolean(error));
}

async function loadPurchaseRequests() {
  const list = document.querySelector('#purchase-request-list');
  if (!state.session || !list) return;
  try {
    const data = await requestFunction('starshinguard-account-purchase-requests', {}, state.session.access_token);
    list.replaceChildren();
    for (const item of data.requests || []) {
      const row = document.createElement('div');
      row.className = 'purchase-request-row';
      const summary = document.createElement('span');
      summary.textContent = `Order ${item.order_id} · ${item.quantity} license${item.quantity === 1 ? '' : 's'}`;
      const status = document.createElement('strong');
      status.textContent = item.status;
      status.className = `purchase-request-state ${item.status}`;
      row.append(summary, status);
      list.append(row);
    }
    if (!list.childElementCount) {
      const empty = document.createElement('p');
      empty.className = 'payment-hint';
      empty.textContent = 'No purchase requests yet.';
      list.append(empty);
    }
  } catch (error) {
    list.textContent = readableError(error.message);
  }
}
document.querySelectorAll('.dashboard-nav-item').forEach(button => {
  button.addEventListener('click', () => {
    selectView(button.dataset.view);
    if (button.dataset.view === 'licenses') loadLicenses();
  });
});
form.addEventListener('submit', submitAccountForm);

function setMode(mode) {
  state.mode = mode;
  document.querySelector('#login-tab').classList.toggle('is-active', mode === 'login');
  document.querySelector('#register-tab').classList.toggle('is-active', mode === 'register');
  document.querySelector('#submit-button').textContent = mode === 'login' ? 'Sign in' : 'Create account';
  document.querySelector('#password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  document.querySelector('#password').minLength = mode === 'login' ? 1 : 10;
  authPaymentHelp.hidden = true;
  setMessage(authMessage, mode === 'register' ? 'Choose a username. Sign-in requires an assigned license.' : '', false);
}

function setMessage(element, message, error) {
  element.textContent = message;
  element.classList.toggle('is-error', Boolean(error));
}

function ready() {
  return Boolean(baseUrl && publicKey && !baseUrl.includes('YOUR_PROJECT_REF') && !publicKey.includes('YOUR_SUPABASE'));
}

function sessionError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function requestFunction(name, body, token = '') {
  const headers = { apikey: publicKey, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}/functions/v1/${name}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw sessionError(result.error || `Request failed (${response.status})`, response.status);
  return result;
}

function saveSession(session, username) {
  state.session = session;
  state.username = username;
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      ...session,
      username,
      expires_at: session.expires_at || Math.floor(Date.now() / 1000) + (session.expires_in || 3600),
    }));
  } catch { /* The signed-in session still works for this page view. */ }
}

function savedSession() {
  try {
    const value = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (value && value.access_token && value.refresh_token && value.username) return value;
  } catch { /* Ignore invalid or unavailable browser storage. */ }
  return null;
}

function clearSavedSession() {
  try { localStorage.removeItem(SESSION_KEY); } catch { /* Ignore unavailable browser storage. */ }
}

async function refreshSession(session) {
  const response = await fetch(`${baseUrl}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { apikey: publicKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  const refreshed = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 400 || response.status === 401) throw sessionError('invalid_session', response.status);
    throw sessionError('session_refresh_unavailable', response.status);
  }
  const updated = { ...refreshed, username: session.username };
  saveSession(updated, session.username);
  return updated;
}

function showAuth(message = '', error = false) {
  if (checkoutModal.open) checkoutModal.close();
  document.body.classList.add('account-auth');
  document.body.classList.remove('account-dashboard-view');
  loadingPanel.hidden = true;
  dashboard.hidden = true;
  checkoutGate.hidden = true;
  authIntro.hidden = false;
  authPanel.hidden = false;
  setMessage(authMessage, message, error);
}

function showDashboardFrame() {
  if (checkoutModal.open) checkoutModal.close();
  if (purchasePanel.parentElement !== purchasePanelHome) {
    purchasePanelHome.insertBefore(purchasePanel, purchasePanelNext);
    purchasePanel.hidden = true;
    document.querySelector('.purchase-history').hidden = false;
  }
  checkoutGate.hidden = true;
  document.body.classList.remove('account-auth');
  document.body.classList.add('account-dashboard-view');
  loadingPanel.hidden = true;
  authIntro.hidden = true;
  authPanel.hidden = true;
  dashboard.hidden = false;
  document.querySelector('#sidebar-username').textContent = state.username;
  document.querySelector('#account-name').textContent = state.username;
  selectView('licenses');
}

function showCheckoutGate() {
  document.body.classList.remove('account-auth', 'account-dashboard-view');
  loadingPanel.hidden = true;
  authPanel.hidden = true;
  dashboard.hidden = true;
  document.querySelector('#checkout-account-name').textContent = state.username;
  document.querySelector('#checkout-gate-panel').append(purchasePanel);
  document.querySelector('.purchase-history').hidden = true;
  purchasePanel.hidden = false;
  checkoutGate.hidden = false;
  restoreCheckout();
}

function selectView(view) {
  document.querySelectorAll('.dashboard-view').forEach(panel => {
    panel.hidden = panel.id !== `${view}-view`;
  });
  document.querySelectorAll('.dashboard-nav-item').forEach(button => {
    const active = button.dataset.view === view;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-current', active ? 'page' : 'false');
  });
}

async function initializeAccount() {
  if (!ready()) return showAuth('Account service is not configured yet.', true);
  const session = savedSession();
  if (!session) {
    showAuth();
    if (automaticCheckout) resumeSavedCheckout();
    return;
  }
  state.session = session;
  state.username = session.username;
  const expiry = Number(session.expires_at || 0);
  if (expiry && expiry <= Math.floor(Date.now() / 1000) + 60) {
    try { await refreshSession(session); }
    catch (error) {
      if (error.message === 'invalid_session') {
        clearSavedSession();
        state.session = null;
        return showAuth('Your saved session expired. Please sign in again.', false);
      }
      showDashboardFrame();
      setMessage(dashboardMessage, 'Could not refresh your saved session. Check your connection and reload this page.', true);
      return;
    }
  }
  showDashboardFrame();
  await loadLicenses();
}

function resumeSavedCheckout() {
  try {
    const prefix = 'starshinguard.checkout.v1.';
    const keys = Object.keys(localStorage).filter(key => key.startsWith(prefix));
    const saved = keys.map(key => {
      try { return { username: key.slice(prefix.length), order: JSON.parse(localStorage.getItem(key)) }; }
      catch { return null; }
    }).filter(item => item && /^[a-z0-9_]{3,24}$/.test(item.username) && item.order?.id && item.order?.capability && item.order?.expires_at)
      .sort((a, b) => Date.parse(b.order.created_at || b.order.expires_at) - Date.parse(a.order.created_at || a.order.expires_at))[0];
    if (!saved) return;
    state.username = saved.username;
    form.elements.username.value = saved.username;
    document.querySelector('.purchase-history').hidden = true;
    document.querySelector('#checkout-modal-body').append(purchasePanel);
    purchasePanel.hidden = false;
    showCheckout(saved.order);
    if (Date.parse(saved.order.expires_at) <= Date.now()) checkoutMessage('This order has expired. If you paid, contact the issuer with your transaction ID.', true);
    if (!checkoutModal.open) checkoutModal.showModal();
  } catch { /* The user can sign in and retry if browser storage is unavailable. */ }
}

async function submitAccountForm(event) {
  event.preventDefault();
  if (!ready()) return setMessage(authMessage, 'Account service is not configured yet.', true);
  const username = form.elements.username.value.trim().toLowerCase();
  const password = form.elements.password.value;
  if (!/^[a-z0-9_]{3,24}$/.test(username)) return setMessage(authMessage, 'Username must be 3-24 letters, numbers, or underscores.', true);
  if (!password.length || (state.mode === 'register' && password.length < 10)) return setMessage(authMessage, state.mode === 'register' ? 'Use a password with at least 10 characters.' : 'Enter your password.', true);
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
    const session = await requestFunction('starshinguard-account-login', { username, password });
    if (!session.access_token || !session.refresh_token) throw new Error('invalid_credentials');
    saveSession(session, username);
    showDashboardFrame();
    await loadLicenses();
  } catch (error) {
    authPaymentHelp.hidden = !['no_licenses_assigned', 'no_available_licenses', 'license_required'].includes(error.message);
    if (!authPaymentHelp.hidden && automaticCheckout) {
      checkoutCompleted = false;
      state.username = username;
      document.querySelector('.purchase-history').hidden = true;
      authPaymentHelp.hidden = true;
      document.querySelector('#checkout-modal-body').append(purchasePanel);
      purchasePanel.hidden = false;
      restoreCheckout();
      if (!checkoutModal.open) checkoutModal.showModal();
      setMessage(authMessage, '', false);
      return;
    }
    setMessage(authMessage, readableError(error.message), true);
  } finally { submit.disabled = false; }
}

async function loadLicenses() {
  if (!state.session) return;
  try {
    const data = await requestFunction('starshinguard-account-licenses', {}, state.session.access_token);
    state.licenses = data.licenses || [];
    const list = document.querySelector('#license-list');
    list.replaceChildren();
    for (const license of state.licenses) {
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
    const count = state.licenses.length;
    if (automaticCheckout && count === 0) showCheckoutGate();
    else if (!checkoutGate.hidden) showDashboardFrame();
    document.querySelector('#license-count').textContent = `${count} license${count === 1 ? '' : 's'}`;
    document.querySelector('#no-license-state').hidden = count !== 0 || automaticCheckout;
    setMessage(dashboardMessage, count ? `${count} license${count === 1 ? '' : 's'} assigned to your account.` : '', false);
  } catch (error) {
    if (error.status === 401) {
      try {
        await refreshSession(state.session);
        return loadLicenses();
      } catch (refreshError) {
        if (refreshError.message === 'invalid_session') {
          clearSavedSession();
          state.session = null;
          return showAuth('Your session expired. Please sign in again.', false);
        }
      }
    }
    setMessage(dashboardMessage, readableError(error.message), true);
  }
}

const paymentQr = document.querySelector('#payment-qr');
paymentQr.addEventListener('load', () => {
  paymentQr.hidden = false;
  document.querySelector('#payment-qr-placeholder').hidden = true;
});

async function downloadInstaller() {
  if (!state.session) return;
  const button = document.querySelector('#download-button');
  const progress = document.querySelector('#download-progress');
  button.disabled = true;
  progress.hidden = false;
  progress.classList.remove('is-error');
  updateDownloadProgress(0, 1, 'Preparing download');
  try {
    const { file_name, parts } = await requestFunction('starshinguard-installer-link', {}, state.session.access_token);
    if (!Array.isArray(parts) || parts.length < 1) throw new Error('installer_unavailable');
    const totalBytes = parts.reduce((sum, part) => sum + Number(part.bytes || 0), 0);
    if (!Number.isSafeInteger(totalBytes) || totalBytes <= 0) throw new Error('installer_unavailable');
    const chunks = [];
    let downloadedBytes = 0;
    for (let index = 0; index < parts.length; index++) {
      updateDownloadProgress(downloadedBytes, totalBytes, `Downloading installer · part ${index + 1} of ${parts.length}`);
      const response = await fetch(parts[index].url);
      if (!response.ok) throw new Error('installer_unavailable');
      if (!response.body) throw new Error('installer_unavailable');
      const reader = response.body.getReader();
      const partChunks = [];
      let partBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        partChunks.push(value);
        partBytes += value.byteLength;
        downloadedBytes += value.byteLength;
        updateDownloadProgress(downloadedBytes, totalBytes, `Downloading installer · part ${index + 1} of ${parts.length}`);
      }
      if (partBytes !== Number(parts[index].bytes)) throw new Error('download_integrity_failed');
      const chunk = new Blob(partChunks);
      const digest = await crypto.subtle.digest('SHA-256', await chunk.arrayBuffer());
      const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
      if (hash !== parts[index].sha256) throw new Error('download_integrity_failed');
      chunks.push(chunk);
    }
    updateDownloadProgress(totalBytes, totalBytes, 'Verifying installer');
    const blob = new Blob(chunks, { type: 'application/vnd.microsoft.portable-executable' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = file_name || 'StarShinGuard.Setup.exe';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    updateDownloadProgress(totalBytes, totalBytes, 'Download complete · verified');
    setMessage(dashboardMessage, 'Installer downloaded and verified.', false);
  } catch (error) {
    progress.classList.add('is-error');
    document.querySelector('#download-progress-label').textContent = 'Download failed';
    setMessage(dashboardMessage, readableError(error.message), true);
  }
  finally { button.disabled = false; }
}

function updateDownloadProgress(loaded, total, label) {
  const percent = total > 0 ? Math.min(100, Math.floor((loaded / total) * 100)) : 0;
  document.querySelector('#download-progress-label').textContent = label;
  document.querySelector('#download-progress-percent').textContent = `${percent}%`;
  document.querySelector('#download-progress-fill').style.width = `${percent}%`;
  const track = document.querySelector('#download-progress-track');
  track.setAttribute('aria-valuenow', String(percent));
}

async function logout() {
  const token = state.session?.access_token;
  if (token && ready()) {
    try {
      await fetch(`${baseUrl}/auth/v1/logout`, { method: 'POST', headers: { apikey: publicKey, Authorization: `Bearer ${token}` } });
    } catch { /* Always clear this browser's saved session. */ }
  }
  clearSavedSession();
  state.session = null;
  state.username = '';
  state.licenses = [];
  form.reset();
  setMode('login');
  showAuth();
}

function readableError(code) {
  const messages = {
    no_licenses_assigned: 'No license is assigned to this account yet. Contact the license issuer.',
    no_available_licenses: 'No license is assigned to this account yet. Contact the license issuer.',
    username_taken: 'That username is already registered.',
    username_taken_or_unavailable: 'That username is already registered or unavailable.',
    invalid_credentials_format: 'Check the username and use a password with at least 10 characters.',
    license_required: 'This account has no assigned licenses. Contact the license issuer.',
    duplicate_transaction: 'That Binance transaction number has already been submitted.',
    purchase_request_unavailable: 'Could not submit your purchase request. Please retry later.',
    invalid_purchase_request: 'Check the license quantity and transaction number, then try again.',
    checkout_unavailable: 'Automatic checkout is unavailable. Please try again later.',
    account_not_found: 'This username is not registered. Create the account before buying a license.',
    payment_not_found: 'Payment not found yet. Check the ID and amount, then try again.',
    order_expired: 'This order expired. If you paid, contact the issuer with your transaction ID.',
    payment_expired: 'This payment is older than 30 minutes and cannot be used.',
    order_limit_reached: 'Too many orders created. Please try again later.',
    invalid_credentials: 'Username or password was not accepted.',
    verification_busy: 'Payment checks are busy. Please wait and try again.',
    login_locked: 'Too many incorrect password attempts. Try again in 15 minutes.',
    login_attempts_busy: 'A sign-in is already being checked. Wait a moment and try again.',
    auth_rate_limited: 'Sign-in is temporarily rate limited. Please wait and try again.',
    installer_unavailable: 'The installer is not available yet. Please try again later.',
    download_integrity_failed: 'The installer download did not pass its integrity check. Retry the download.',
    session_refresh_unavailable: 'Could not refresh your saved session. Check your connection and reload this page.',
  };
  return messages[code] || code.replaceAll('_', ' ');
}

if (!ready()) showAuth('Setup pending: configure website/account-config.js with the public Supabase project URL and publishable key.', true);
else initializeAccount();
