const API_BASE = 'http://localhost:5000/api';
window.Views = window.Views || {};

// פונקציית עזר מרכזית לכל קריאות ה-API (מצרפת userId אוטומטית)
async function apiFetch(endpoint, options = {}) {
  const userId = localStorage.getItem('userId') || '';
  const headers = {
    'x-user-id': userId,
    ...(options.headers || {})
  };

  // אם שולחים JSON (ולא קובץ FormData כמו קבלה), מוסיפים Content-Type מתאים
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
  const logoutBtn = document.getElementById('logout-btn');

  if (userId) {
    badge.innerHTML = `👤 מחובר: <strong>${userEmail || userId}</strong>`;
    badge.className = 'text-sm bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1.5 rounded-lg';
    logoutBtn.classList.remove('hidden');
  } else {
    badge.textContent = 'אורח (לא מחובר)';
    badge.className = 'text-sm bg-amber-50 text-amber-700 border border-amber-200 px-3 py-1.5 rounded-lg';
    logoutBtn.classList.add('hidden');
  }
}

function logoutUser() {
  localStorage.removeItem('userId');
  localStorage.removeItem('userEmail');
  updateUserHeader();
  navigateTo('auth');
}

// מפת המסכים והכותרות
const ROUTES = {
  transactions: { title: 'ניהול תנועות ותקציב חודשי', render: () => window.Views.renderTransactions() },
  goals: { title: 'יעדי חיסכון ומעקב התקדמות', render: () => window.Views.renderGoals() },
  receipts: { title: 'העלאת קבלות וחילוץ נתונים', render: () => window.Views.renderReceipts() },
  auth: { title: 'הרשמה והתחברות למערכת', render: () => window.Views.renderAuth() }
};

function navigateTo(route) {
  const target = ROUTES[route] ? route : 'goals';
  window.location.hash = `#/${target}`;

  // עדכון כותרת המסך
  document.getElementById('page-title').textContent = ROUTES[target].title;

  // הדגשת הכפתור הפעיל בתפריט הצד
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    if (btn.dataset.route === target) {
      btn.classList.add('bg-emerald-600', 'text-white');
      btn.classList.remove('hover:bg-slate-800');
    } else {
      btn.classList.remove('bg-emerald-600', 'text-white');
      btn.classList.add('hover:bg-slate-800');
    }
  });

  // הזרקת תוכן המסך
  ROUTES[target].render();
}

window.addEventListener('load', () => {
  updateUserHeader();
  const initialRoute = window.location.hash.replace('#/', '') || 'goals';
  navigateTo(initialRoute);
});