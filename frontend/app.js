const API_BASE = 'http://localhost:5000/api';
window.Views = window.Views || {};

async function apiFetch(endpoint, options = {}) {
  const userId = localStorage.getItem('userId') || '';
  const tokenVersion = localStorage.getItem('tokenVersion') || '';
  const headers = {
    'x-user-id': userId,
    ...(tokenVersion ? { 'x-token-version': tokenVersion } : {}),
    ...(options.headers || {})
  };

  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers
  });

  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && data.code === 'SESSION_REVOKED') {
      logoutUser();
    }
    throw new Error(data.error || 'שגיאה בתקשורת מול השרת');
  }
  return data;
}

function updateUserHeader() {
  const userId = localStorage.getItem('userId');
  const userEmail = localStorage.getItem('userEmail');
  const userFullName = localStorage.getItem('userFullName');
  const badge = document.getElementById('user-badge');

  if (userId) {
    const displayName = userFullName ? `${userFullName} (${userEmail})` : (userEmail || userId);
    badge.innerHTML = `👤 מחובר: <strong>${displayName}</strong>`;
  }
}

function showAuthGate(resetToken = '') {
  const authGate = document.getElementById('auth-gate');
  const appShell = document.getElementById('app-shell');

  appShell.classList.add('hidden');
  authGate.classList.remove('hidden');
  if (!resetToken) {
    window.location.hash = '#/login';
  }

  if (typeof window.Views.renderAuth === 'function') {
    window.Views.renderAuth(authGate, { resetToken });
  }
}

async function completeLogin(userId, userEmail) {
  localStorage.setItem('userId', userId);

  if (userEmail) {
    localStorage.setItem('userEmail', userEmail);
  }

  try {
    const res = await apiFetch('/profile');

    if (res.profile) {
      localStorage.setItem('userFullName', res.profile.full_name || '');
      localStorage.setItem('tokenVersion', String(res.profile.token_version || 1));
    }
  } catch (e) {
    // ממשיכים כרגיל גם אם טרם נוצרה רשומת פרופיל
  }

  // US 18: load the saved usage mode
  if (window.UsageMode) {
    await window.UsageMode.load();
  }

  // If the user entered through a business invitation,
  // redirect them to the business screen.
  if (localStorage.getItem('pendingInviteToken')) {
    navigateTo('business');
    return;
  }

  navigateTo('transactions');
}

function logoutUser() {
  localStorage.removeItem('userId');
  localStorage.removeItem('userEmail');
  localStorage.removeItem('userFullName');
  localStorage.removeItem('tokenVersion');
  localStorage.removeItem('usageMode');
  localStorage.removeItem('selectedBusinessId');
  showAuthGate();
}

const ROUTES = {
  transactions: { title: 'ניהול תנועות ותקציב חודשי', render: () => window.Views.renderTransactions() },
  goals: { title: 'יעדי חיסכון ומעקב התקדמות', render: () => window.Views.renderGoals() },
  receipts: { title: 'העלאת קבלות וחילוץ נתונים', render: () => window.Views.renderReceipts() },
  invoices: { title: 'חשבוניות ללקוחות', render: () => window.Views.renderInvoices() },
  suppliers: { title: 'תשלומים לספקים', render: () => window.Views.renderSupplierPayments() },
  claims: { title: 'החזרי הוצאות לעובדים', render: () => window.Views.renderExpenseClaims() },
  hours: { title: 'דיווח שעות עבודה', render: () => window.Views.renderWorkHours() },
  business: { title: 'העסק והצוות שלי (תפקידים והרשאות)', render: () => window.Views.renderBusiness() },
  notifications: { title: 'מרכז התראות והגדרת ערוצים', render: () => window.Views.renderNotifications() },
  monitoring: { title: 'ניטור תקינות ויומני מערכת', render: () => window.Views.renderMonitoring() },
  profile: { title: 'הפרופיל שלי והגדרות אבטחה', render: () => window.Views.renderProfile() }
};
function navigateTo(route) {
  const params = new URLSearchParams(window.location.search);
  const resetToken = params.get('resetToken');
  if (resetToken) {
    showAuthGate(resetToken);
    return;
  }

  const inviteToken = params.get('inviteToken');
  if (inviteToken) {
    localStorage.setItem('pendingInviteToken', inviteToken);
  }

  const userId = localStorage.getItem('userId');
  if (!userId) {
    showAuthGate();
    return;
  }

  document.getElementById('auth-gate').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  updateUserHeader();

  if (window.NotificationsBadge) {
    window.NotificationsBadge.refresh();
  }

  // US 18: adapt the menus to the usage mode
  if (window.UsageMode) {
    window.UsageMode.apply();
    window.UsageMode.promptIfMissing();
  }

  const target = inviteToken
    ? 'business'
    : (ROUTES[route] ? route : 'transactions');
  window.location.hash = `#/${target}`;

  document.getElementById('page-title').textContent = ROUTES[target].title;

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    if (btn.dataset.route === target) {
      btn.classList.add('bg-emerald-600', 'text-white');
      btn.classList.remove('hover:bg-slate-800');
    } else {
      btn.classList.remove('bg-emerald-600', 'text-white');
      btn.classList.add('hover:bg-slate-800');
    }
  });

  ROUTES[target].render();
}

window.addEventListener('load', () => {
  const params = new URLSearchParams(window.location.search);
  if (params.get('resetToken')) {
    showAuthGate(params.get('resetToken'));
    return;
  }
  if (params.get('inviteToken')) {
    localStorage.setItem('pendingInviteToken', params.get('inviteToken'));
    navigateTo('business');
    return;
  }
  const initialRoute = window.location.hash.replace('#/', '') || 'transactions';
  navigateTo(initialRoute);
});

window.addEventListener('hashchange', () => {
  const route = window.location.hash.replace('#/', '');
  if (route !== 'login') {
    navigateTo(route);
  }
});