const API_BASE = 'http://localhost:5000/api';
window.Views = window.Views || {};

// פונקציית עזר מרכזית לכל קריאות ה-API (מצרפת userId אוטומטית)
async function apiFetch(endpoint, options = {}) {
  const userId = localStorage.getItem('userId') || '';
  const headers = {
    'x-user-id': userId,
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
    throw new Error(data.error || 'שגיאה בתקשורת מול השרת');
  }
  return data;
}

// עדכון תצוגת המשתמש המחובר בסרגל העליון
function updateUserHeader() {
  const userId = localStorage.getItem('userId');
  const userEmail = localStorage.getItem('userEmail');
  const badge = document.getElementById('user-badge');

  if (userId) {
    badge.innerHTML = `👤 מחובר: <strong>${userEmail || userId}</strong>`;
  }
}

// הצגת מסך הכניסה והסתרת האתר הפנימי
function showAuthGate() {
  const authGate = document.getElementById('auth-gate');
  const appShell = document.getElementById('app-shell');

  appShell.classList.add('hidden');
  authGate.classList.remove('hidden');
  window.location.hash = '#/login';

  if (typeof window.Views.renderAuth === 'function') {
    window.Views.renderAuth(authGate);
  }
}

// פונקציה שאהרון קורא לה מיד לאחר התחברות / הרשמה מוצלחת
function completeLogin(userId, userEmail) {
  localStorage.setItem('userId', userId);
  if (userEmail) {
    localStorage.setItem('userEmail', userEmail);
  }
  navigateTo('transactions');
}

// התנתקות וחזרה למסך הכניסה
function logoutUser() {
  localStorage.removeItem('userId');
  localStorage.removeItem('userEmail');
  showAuthGate();
}

// מפת המסכים הפנימיים של האתר
const ROUTES = {
  transactions: { title: 'ניהול תנועות ותקציב חודשי', render: () => window.Views.renderTransactions() },
  goals: { title: 'יעדי חיסכון ומעקב התקדמות', render: () => window.Views.renderGoals() },
  receipts: { title: 'העלאת קבלות וחילוץ נתונים', render: () => window.Views.renderReceipts() }
};

function navigateTo(route) {
  const userId = localStorage.getItem('userId');

  // חסימת גישה לאתר אם המשתמש לא מחובר
  if (!userId) {
    showAuthGate();
    return;
  }

  // הצגת האתר הפנימי והסתרת שער ההתחברות
  document.getElementById('auth-gate').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  updateUserHeader();

  const target = ROUTES[route] ? route : 'transactions';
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
  const initialRoute = window.location.hash.replace('#/', '') || 'transactions';
  navigateTo(initialRoute);
});

window.addEventListener('hashchange', () => {
  const route = window.location.hash.replace('#/', '');
  if (route !== 'login') {
    navigateTo(route);
  }
});