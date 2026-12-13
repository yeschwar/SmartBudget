window.Views = window.Views || {};

const goalsState = {
  goals: [],
  summary: {
    total_saved: 0,
    total_target: 0,
    active_count: 0,
    achieved_count: 0,
    archived_count: 0
  },
  filterStatus: 'all', // 'all' | 'in_progress' | 'achieved'
  sortBy: 'newest',    // 'newest' | 'target_date_asc' | 'progress_desc'
  showCreateForm: false,
  activeDepositGoalId: null,
  activeEditGoalId: null,
  expandedDeposits: {},
  showArchive: false,
  loading: false,
  bannerError: ''
};

// פונקציות עזר לעיצוב מספרים, תאריכים ואבטחת פלט
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCurrency(amount) {
  return new Intl.NumberFormat('he-IL', {
    style: 'currency',
    currency: 'ILS',
    maximumFractionDigits: 0
  }).format(Number(amount || 0));
}

function formatDateDisplay(isoDate) {
  if (!isoDate) return '';
  const parts = String(isoDate).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getTodayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTomorrowISO() {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const y = tomorrow.getFullYear();
  const m = String(tomorrow.getMonth() + 1).padStart(2, '0');
  const d = String(tomorrow.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// טעינת היעדים והמדדים מהשרת
async function loadGoalsData() {
  goalsState.loading = true;
  goalsState.bannerError = '';
  drawGoalsUI();

  try {
    const res = await apiFetch('/goals');
    goalsState.goals = res.goals || [];
    goalsState.summary = res.summary || goalsState.summary;
  } catch (err) {
    goalsState.bannerError = err.message || 'שגיאה בטעינת יעדי החיסכון';
  } finally {
    goalsState.loading = false;
    drawGoalsUI();
  }
}

// נקודת הכניסה הראשית מהתפריט (app.js)
window.Views.renderGoals = function () {
  loadGoalsData();
};

// רינדור הממשק המלא
function drawGoalsUI() {
  const container = document.getElementById('app-content');
  if (!container) return;

  const allActiveGoals = goalsState.goals.filter((g) => g.status === 'active');
  const archivedGoals = goalsState.goals.filter((g) => g.status === 'archived');
  const { total_saved, total_target, active_count, achieved_count } = goalsState.summary;

  const inProgressCount = allActiveGoals.filter((g) => !g.is_achieved).length;
  const achievedActiveCount = allActiveGoals.filter((g) => g.is_achieved).length;

  // סינון ומיון מהיר בצד הלקוח
  const filteredActiveGoals = allActiveGoals
    .filter((g) => {
      if (goalsState.filterStatus === 'in_progress') return !g.is_achieved;
      if (goalsState.filterStatus === 'achieved') return Boolean(g.is_achieved);
      return true;
    })
    .sort((a, b) => {
      if (goalsState.sortBy === 'target_date_asc') {
        return String(a.target_date || '').localeCompare(String(b.target_date || ''));
      }
      if (goalsState.sortBy === 'progress_desc') {
        return Number(b.progress_percent || 0) - Number(a.progress_percent || 0);
      }
      return new Date(b.created_at || 0) - new Date(a.created_at || 0);
    });

  container.innerHTML = `
    <div class="space-y-6">
      ${goalsState.bannerError ? `
        <div class="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-sm flex items-center justify-between">
          <span>⚠️ ${escapeHtml(goalsState.bannerError)}</span>
          <button onclick="loadGoalsData()" class="underline font-semibold">נסה שוב</button>
        </div>
      ` : ''}

      <!-- שורת מדדים עליונה (יעדים פעילים בלבד) -->
      <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div class="bg-white p-5 rounded-2xl shadow-sm border border-slate-200">
          <p class="text-xs font-medium text-slate-500">סך חיסכון פעיל</p>
          <p class="text-2xl font-bold text-emerald-600 mt-1">${formatCurrency(total_saved)}</p>
          <p class="text-xs text-slate-400 mt-1">מתוך ${formatCurrency(total_target)} ביעדים פעילים</p>
        </div>

        <div class="bg-white p-5 rounded-2xl shadow-sm border border-slate-200">
          <p class="text-xs font-medium text-slate-500">יעדי חיסכון פעילים</p>
          <p class="text-2xl font-bold text-slate-800 mt-1">${active_count}</p>
          <p class="text-xs text-slate-400 mt-1">יעדים במעקב שוטף</p>
        </div>

        <div class="bg-white p-5 rounded-2xl shadow-sm border border-slate-200">
          <p class="text-xs font-medium text-slate-500">יעדים שהושגו (100%)</p>
          <p class="text-2xl font-bold text-indigo-600 mt-1">${achieved_count}</p>
          <p class="text-xs text-slate-400 mt-1">הגיעו לסכום היעד המלא</p>
        </div>
      </div>

      <!-- כותרת רשימה, ייצוא דוח וכפתור יצירת יעד חדש -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 class="text-lg font-bold text-slate-800">היעדים הפעילים שלי</h3>
          <p class="text-xs text-slate-500">עקוב אחר ההתקדמות, בצע הפקדות וחשב חיסכון חודשי נדרש</p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          ${goalsState.goals.length > 0 ? `
            <button onclick="exportGoalsToCSV()"
              class="bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-medium px-3.5 py-2.5 rounded-xl text-sm transition shadow-sm flex items-center gap-1.5">
              <span>📥 ייצוא דוח (CSV)</span>
            </button>
          ` : ''}

          <button onclick="toggleCreateGoalForm()"
            class="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 py-2.5 rounded-xl text-sm transition shadow-sm flex items-center gap-2">
            <span>${goalsState.showCreateForm ? '✕ סגור טופס' : '+ יעד חיסכון חדש'}</span>
          </button>
        </div>
      </div>

      <!-- טופס יצירת יעד חיסכון חדש (User Story 1) -->
      ${goalsState.showCreateForm ? renderCreateGoalForm() : ''}

      <!-- סרגל סינון ומיון מהיר (מוצג כשיש יעדים פעילים) -->
      ${!goalsState.loading && allActiveGoals.length > 0 ? `
        <div class="bg-white p-3.5 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-1.5">
            <button onclick="setGoalsFilter('all')"
              class="px-3 py-1.5 rounded-lg text-xs font-semibold transition ${goalsState.filterStatus === 'all' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
              הכול (${allActiveGoals.length})
            </button>
            <button onclick="setGoalsFilter('in_progress')"
              class="px-3 py-1.5 rounded-lg text-xs font-semibold transition ${goalsState.filterStatus === 'in_progress' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
              בתהליך (${inProgressCount})
            </button>
            <button onclick="setGoalsFilter('achieved')"
              class="px-3 py-1.5 rounded-lg text-xs font-semibold transition ${goalsState.filterStatus === 'achieved' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
              הושגו (${achievedActiveCount})
            </button>
          </div>

          <div class="flex items-center gap-2">
            <label for="goals-sort-select" class="text-xs text-slate-500">מיון לפי:</label>
            <select id="goals-sort-select" onchange="setGoalsSort(this.value)"
              class="bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-700 focus:outline-none focus:border-emerald-500">
              <option value="newest" ${goalsState.sortBy === 'newest' ? 'selected' : ''}>החדשים ביותר</option>
              <option value="target_date_asc" ${goalsState.sortBy === 'target_date_asc' ? 'selected' : ''}>תאריך יעד (הקרוב קודם)</option>
              <option value="progress_desc" ${goalsState.sortBy === 'progress_desc' ? 'selected' : ''}>אחוז התקדמות (הגבוה קודם)</option>
            </select>
          </div>
        </div>
      ` : ''}

      <!-- רשימת כרטיסיות יעדים פעילים (User Stories 2, 3, 4) -->
      ${goalsState.loading ? `
        <div class="bg-white p-10 rounded-2xl border border-slate-200 text-center text-slate-500">
          טוען יעדי חיסכון...
        </div>
      ` : allActiveGoals.length === 0 ? `
        <div class="bg-white p-10 rounded-2xl border border-dashed border-slate-300 text-center space-y-3">
          <div class="text-4xl">🎯</div>
          <h4 class="text-base font-bold text-slate-800">אין לך עדיין יעדי חיסכון פעילים</h4>
          <p class="text-sm text-slate-500 max-w-md mx-auto">הגדר יעד חיסכון ראשון (למשל חופשה, רכב או קרן חירום) כדי לעקוב אחר ההתקדמות החודשית שלך.</p>
          <button onclick="toggleCreateGoalForm(true)" class="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold px-4 py-2 rounded-xl transition">
            צור יעד ראשון
          </button>
        </div>
      ` : filteredActiveGoals.length === 0 ? `
        <div class="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-2">
          <p class="text-sm font-semibold text-slate-700">אין יעדים התואמים לסינון שנבחר.</p>
          <button onclick="setGoalsFilter('all')" class="text-xs text-emerald-600 font-semibold underline">
            הצג את כל היעדים
          </button>
        </div>
      ` : `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
          ${filteredActiveGoals.map((goal) => renderActiveGoalCard(goal)).join('')}
        </div>
      `}

      <!-- אזור ארכיון יעדים סגורים (User Story 4) -->
      <div class="pt-4 border-t border-slate-200">
        <button onclick="toggleArchiveSection()" class="flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900">
          <span>${goalsState.showArchive ? '▼' : '◀'}</span>
          <span>ארכיון יעדים סגורים (${archivedGoals.length})</span>
        </button>

        ${goalsState.showArchive ? `
          <div class="mt-4">
            ${archivedGoals.length === 0 ? `
              <p class="text-sm text-slate-400 bg-white p-4 rounded-xl border border-slate-200">אין יעדים סגורים בארכיון.</p>
            ` : `
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                ${archivedGoals.map((goal) => renderArchivedGoalCard(goal)).join('')}
              </div>
            `}
          </div>
        ` : ''}
      </div>
    </div>
  `;
}

function renderCreateGoalForm() {
  return `
    <div class="bg-white p-6 rounded-2xl shadow-sm border border-emerald-200">
      <h4 class="text-base font-bold text-slate-800 mb-4">הגדרת יעד חיסכון חדש</h4>
      <form onsubmit="handleCreateGoal(event)" class="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1">שם היעד *</label>
          <input type="text" id="new-goal-name" placeholder="למשל: חופשה משפחתית"
            class="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-emerald-500">
        </div>

        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1">סכום יעד (₪) *</label>
          <input type="number" id="new-goal-amount" step="0.01" min="1" placeholder="10000"
            class="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-emerald-500">
        </div>

        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1">תאריך יעד *</label>
          <input type="date" id="new-goal-date" min="${getTomorrowISO()}"
            class="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-emerald-500">
        </div>

        <div id="create-goal-error" class="hidden md:col-span-3 text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2"></div>

        <div class="md:col-span-3 flex items-center justify-end gap-2 pt-2">
          <button type="button" onclick="toggleCreateGoalForm(false)"
            class="px-4 py-2 rounded-xl text-sm text-slate-600 hover:bg-slate-100">
            ביטול
          </button>
          <button type="submit"
            class="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-5 py-2 rounded-xl text-sm transition">
            שמור יעד חיסכון
          </button>
        </div>
      </form>
    </div>
  `;
}

function renderActiveGoalCard(goal) {
  const isAchieved = Boolean(goal.is_achieved);
  const isOverdue = Boolean(goal.is_overdue);
  const barWidth = Math.min(100, Math.max(0, Number(goal.progress_percent || 0)));
  const isDepositing = goalsState.activeDepositGoalId === goal.id;
  const isEditing = goalsState.activeEditGoalId === goal.id;
  const isDepositsOpen = Boolean(goalsState.expandedDeposits[goal.id]);
  const deposits = goal.deposits || [];

  const cardBorderClass = isAchieved
    ? 'border-emerald-400 ring-1 ring-emerald-200'
    : isOverdue
      ? 'border-amber-300'
      : 'border-slate-200';

  return `
    <div class="bg-white rounded-2xl shadow-sm border ${cardBorderClass} p-6 flex flex-col justify-between space-y-4">
      <!-- כותרת יעד ותגית סטטוס -->
      <div>
        <div class="flex items-start justify-between gap-2">
          <div>
            <h4 class="text-lg font-bold text-slate-800">${escapeHtml(goal.name)}</h4>
            <p class="text-xs text-slate-500 mt-0.5">תאריך יעד: <strong>${formatDateDisplay(goal.target_date)}</strong></p>
          </div>

          ${isAchieved ? `
            <span class="bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-bold px-3 py-1 rounded-full shrink-0">
              🏆 הושג!
            </span>
          ` : isOverdue ? `
            <span class="bg-amber-100 text-amber-800 border border-amber-300 text-xs font-bold px-3 py-1 rounded-full shrink-0">
              ⏰ חלף תאריך היעד
            </span>
          ` : `
            <span class="bg-slate-100 text-slate-600 text-xs font-medium px-2.5 py-1 rounded-full shrink-0">
              פעיל
            </span>
          `}
        </div>

        <!-- פס התקדמות ויזואלי (User Story 3) -->
        <div class="mt-4">
          <div class="flex items-center justify-between text-xs font-semibold mb-1.5">
            <span class="${isAchieved ? 'text-emerald-700' : 'text-slate-700'}">התקדמות: ${goal.progress_percent}%</span>
            <span class="text-slate-500">${formatCurrency(goal.current_amount)} / ${formatCurrency(goal.target_amount)}</span>
          </div>
          <div class="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
            <div class="h-full rounded-full transition-all duration-500 ${isAchieved ? 'bg-emerald-500' : isOverdue ? 'bg-amber-500' : 'bg-indigo-600'}"
              style="width: ${barWidth}%"></div>
          </div>
        </div>

        <!-- נתוני סכומים וחיסכון חודשי נדרש -->
        <div class="grid grid-cols-3 gap-2 mt-4 text-center">
          <div class="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
            <p class="text-[11px] text-slate-500">סכום שנחסך</p>
            <p class="text-sm font-bold text-emerald-600 mt-0.5">${formatCurrency(goal.current_amount)}</p>
          </div>

          <div class="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
            <p class="text-[11px] text-slate-500">סכום שנותר</p>
            <p class="text-sm font-bold text-slate-800 mt-0.5">${formatCurrency(goal.remaining_amount)}</p>
          </div>

          <div class="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
            <p class="text-[11px] text-slate-500">נדרש בחודש</p>
            <p class="text-sm font-bold ${isOverdue ? 'text-amber-600' : 'text-indigo-600'} mt-0.5">
              ${isAchieved ? 'הושלם 🎉' : formatCurrency(goal.monthly_required)}
            </p>
          </div>
        </div>
      </div>

      <!-- אזור פעולות מהירות -->
      <div class="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <button onclick="openDepositForm('${goal.id}')"
            class="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3 py-2 rounded-lg transition">
            + הפקדה
          </button>

          <button onclick="openEditForm('${goal.id}')"
            class="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium px-3 py-2 rounded-lg transition">
            ✏️ עריכה
          </button>

          <button onclick="toggleDepositsHistory('${goal.id}')"
            class="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium px-3 py-2 rounded-lg transition">
            📋 הפקדות (${deposits.length})
          </button>
        </div>

        <button onclick="handleCloseGoal('${goal.id}', '${escapeHtml(goal.name)}')"
          class="text-rose-600 hover:bg-rose-50 text-xs font-medium px-2.5 py-2 rounded-lg transition">
          סגור יעד
        </button>
      </div>

      <!-- טופס הפקדה ליעד (User Story 2) -->
      ${isDepositing ? `
        <form onsubmit="handleAddDeposit(event, '${goal.id}')" class="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 space-y-3">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-emerald-900">הוספת הפקדה ליעד</span>
            <button type="button" onclick="openDepositForm(null)" class="text-xs text-slate-500 hover:text-slate-800">✕</button>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-[11px] font-semibold text-slate-700 mb-1">סכום הפקדה (₪) *</label>
              <input type="number" id="deposit-amount-${goal.id}" step="0.01" min="1" placeholder="500"
                class="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-sm">
            </div>
            <div>
              <label class="block text-[11px] font-semibold text-slate-700 mb-1">תאריך הפקדה *</label>
              <input type="date" id="deposit-date-${goal.id}" value="${getTodayISO()}" max="${getTodayISO()}"
                class="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-sm">
            </div>
          </div>
          <p id="deposit-error-${goal.id}" class="hidden text-xs text-rose-600 font-medium"></p>
          <div class="flex justify-end gap-2">
            <button type="button" onclick="openDepositForm(null)" class="text-xs text-slate-600 px-3 py-1.5">ביטול</button>
            <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-4 py-1.5 rounded-lg">
              אשר הפקדה
            </button>
          </div>
        </form>
      ` : ''}

      <!-- טופס עריכת יעד (User Story 4) -->
      ${isEditing ? `
        <form onsubmit="handleEditGoal(event, '${goal.id}')" class="bg-slate-50 border border-slate-300 rounded-xl p-4 space-y-3">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-slate-800">עריכת פרטי יעד</span>
            <button type="button" onclick="openEditForm(null)" class="text-xs text-slate-500 hover:text-slate-800">✕</button>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label class="block text-[11px] font-semibold text-slate-700 mb-1">שם היעד *</label>
              <input type="text" id="edit-name-${goal.id}" value="${escapeHtml(goal.name)}"
                class="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm">
            </div>
            <div>
              <label class="block text-[11px] font-semibold text-slate-700 mb-1">סכום יעד (₪) *</label>
              <input type="number" id="edit-amount-${goal.id}" step="0.01" min="1" value="${goal.target_amount}"
                class="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm">
            </div>
            <div>
              <label class="block text-[11px] font-semibold text-slate-700 mb-1">תאריך יעד *</label>
              <input type="date" id="edit-date-${goal.id}" value="${goal.target_date}"
                class="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm">
            </div>
          </div>
          <p id="edit-error-${goal.id}" class="hidden text-xs text-rose-600 font-medium"></p>
          <div class="flex justify-end gap-2">
            <button type="button" onclick="openEditForm(null)" class="text-xs text-slate-600 px-3 py-1.5">ביטול</button>
            <button type="submit" class="bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold px-4 py-1.5 rounded-lg">
              שמור שינויים
            </button>
          </div>
        </form>
      ` : ''}

      <!-- היסטוריית הפקדות של היעד + אפשרות מחיקת הפקדה שגויה -->
      ${isDepositsOpen ? `
        <div class="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
          <p class="text-xs font-bold text-slate-700">היסטוריית הפקדות</p>
          ${deposits.length === 0 ? `
            <p class="text-xs text-slate-400">טרם בוצעו הפקדות ליעד זה.</p>
          ` : `
            <ul class="divide-y divide-slate-200 max-h-40 overflow-y-auto text-xs">
              ${deposits.map((dep) => `
                <li class="py-1.5 flex items-center justify-between gap-2">
                  <span class="text-slate-600">${formatDateDisplay(dep.deposit_date)}</span>
                  <div class="flex items-center gap-3">
                    <span class="font-semibold text-emerald-700">+${formatCurrency(dep.amount)}</span>
                    <button type="button" onclick="handleDeleteDeposit('${goal.id}', '${dep.id}', ${dep.amount})"
                      title="מחק הפקדה שגויה"
                      class="text-slate-400 hover:text-rose-600 transition px-1">
                      🗑️
                    </button>
                  </div>
                </li>
              `).join('')}
            </ul>
          `}
        </div>
      ` : ''}
    </div>
  `;
}

function renderArchivedGoalCard(goal) {
  return `
    <div class="bg-slate-100/80 border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3">
      <div>
        <div class="flex items-center gap-2">
          <h5 class="font-bold text-slate-700 text-sm">${escapeHtml(goal.name)}</h5>
          <span class="text-[11px] bg-slate-200 text-slate-600 px-2 py-0.5 rounded-full">סגור בארכיון</span>
        </div>
        <p class="text-xs text-slate-500 mt-1">
          נחסך: <strong>${formatCurrency(goal.current_amount)}</strong> מתוך ${formatCurrency(goal.target_amount)} (${goal.progress_percent}%) • תאריך יעד: ${formatDateDisplay(goal.target_date)}
        </p>
      </div>

      <button type="button" onclick="handleReopenGoal('${goal.id}', '${escapeHtml(goal.name)}')"
        class="shrink-0 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-medium px-3 py-1.5 rounded-lg transition">
        ↩️ החזר לפעילים
      </button>
    </div>
  `;
}

// ==========================================
// ייצוא דוח התקדמות יעדי חיסכון ל-CSV (סעיף 2.15)
// ==========================================

function exportGoalsToCSV() {
  if (!goalsState.goals.length) return;

  const headers = [
    'שם היעד',
    'סטטוס',
    'סכום יעד (₪)',
    'סכום שנחסך (₪)',
    'סכום שנותר (₪)',
    'אחוז התקדמות (%)',
    'חיסכון חודשי נדרש (₪)',
    'תאריך יעד'
  ];

  const rows = goalsState.goals.map((g) => {
    const statusLabel = g.status === 'archived' ? 'סגור בארכיון' : g.is_achieved ? 'הושג' : 'פעיל';
    return [
      `"${String(g.name || '').replace(/"/g, '""')}"`,
      `"${statusLabel}"`,
      g.target_amount,
      g.current_amount,
      g.remaining_amount,
      g.progress_percent,
      g.is_achieved || g.status === 'archived' ? 0 : g.monthly_required,
      g.target_date
    ].join(',');
  });

  const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = `smartbudget-savings-goals-${getTodayISO()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ==========================================
// פעולות ממשק וקריאות API
// ==========================================

function setGoalsFilter(status) {
  goalsState.filterStatus = status;
  drawGoalsUI();
}

function setGoalsSort(sortBy) {
  goalsState.sortBy = sortBy;
  drawGoalsUI();
}

function toggleCreateGoalForm(forceState) {
  goalsState.showCreateForm = typeof forceState === 'boolean' ? forceState : !goalsState.showCreateForm;
  drawGoalsUI();
}

function openDepositForm(goalId) {
  goalsState.activeDepositGoalId = goalsState.activeDepositGoalId === goalId ? null : goalId;
  goalsState.activeEditGoalId = null;
  drawGoalsUI();
}

function openEditForm(goalId) {
  goalsState.activeEditGoalId = goalsState.activeEditGoalId === goalId ? null : goalId;
  goalsState.activeDepositGoalId = null;
  drawGoalsUI();
}

function toggleDepositsHistory(goalId) {
  goalsState.expandedDeposits[goalId] = !goalsState.expandedDeposits[goalId];
  drawGoalsUI();
}

function toggleArchiveSection() {
  goalsState.showArchive = !goalsState.showArchive;
  drawGoalsUI();
}

async function handleCreateGoal(event) {
  event.preventDefault();
  const name = document.getElementById('new-goal-name').value.trim();
  const targetAmount = Number(document.getElementById('new-goal-amount').value);
  const targetDate = document.getElementById('new-goal-date').value;
  const errorEl = document.getElementById('create-goal-error');

  if (!name) {
    errorEl.textContent = 'יש להזין שם ליעד החיסכון';
    errorEl.classList.remove('hidden');
    return;
  }
  if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
    errorEl.textContent = 'סכום היעד חייב להיות מספר חיובי גדול מ-0';
    errorEl.classList.remove('hidden');
    return;
  }
  if (!targetDate || targetDate <= getTodayISO()) {
    errorEl.textContent = 'תאריך היעד חייב להיות תאריך עתידי';
    errorEl.classList.remove('hidden');
    return;
  }

  try {
    await apiFetch('/goals', {
      method: 'POST',
      body: JSON.stringify({
        name,
        target_amount: targetAmount,
        target_date: targetDate
      })
    });
    goalsState.showCreateForm = false;
    await loadGoalsData();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove('hidden');
  }
}

async function handleAddDeposit(event, goalId) {
  event.preventDefault();
  const amount = Number(document.getElementById(`deposit-amount-${goalId}`).value);
  const depositDate = document.getElementById(`deposit-date-${goalId}`).value;
  const errorEl = document.getElementById(`deposit-error-${goalId}`);

  if (!Number.isFinite(amount) || amount <= 0) {
    errorEl.textContent = 'סכום ההפקדה חייב להיות מספר חיובי גדול מ-0';
    errorEl.classList.remove('hidden');
    return;
  }
  if (!depositDate || depositDate > getTodayISO()) {
    errorEl.textContent = 'יש לבחור תאריך הפקדה תקין (עד להיום)';
    errorEl.classList.remove('hidden');
    return;
  }

  try {
    await apiFetch(`/goals/${goalId}/deposits`, {
      method: 'POST',
      body: JSON.stringify({
        amount,
        deposit_date: depositDate
      })
    });
    goalsState.activeDepositGoalId = null;
    goalsState.expandedDeposits[goalId] = true;
    await loadGoalsData();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove('hidden');
  }
}

async function handleDeleteDeposit(goalId, depositId, amount) {
  const approved = window.confirm(`האם למחוק את ההפקדה בסך ${formatCurrency(amount)} ולהפחית אותה מהיתרה הצבורה?`);
  if (!approved) return;

  try {
    await apiFetch(`/goals/${goalId}/deposits/${depositId}`, {
      method: 'DELETE'
    });
    await loadGoalsData();
  } catch (err) {
    goalsState.bannerError = err.message;
    drawGoalsUI();
  }
}

async function handleEditGoal(event, goalId) {
  event.preventDefault();
  const name = document.getElementById(`edit-name-${goalId}`).value.trim();
  const targetAmount = Number(document.getElementById(`edit-amount-${goalId}`).value);
  const targetDate = document.getElementById(`edit-date-${goalId}`).value;
  const errorEl = document.getElementById(`edit-error-${goalId}`);

  if (!name) {
    errorEl.textContent = 'יש להזין שם ליעד החיסכון';
    errorEl.classList.remove('hidden');
    return;
  }
  if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
    errorEl.textContent = 'סכום היעד חייב להיות מספר חיובי גדול מ-0';
    errorEl.classList.remove('hidden');
    return;
  }
  if (!targetDate) {
    errorEl.textContent = 'יש לבחור תאריך יעד';
    errorEl.classList.remove('hidden');
    return;
  }

  try {
    await apiFetch(`/goals/${goalId}`, {
      method: 'PUT',
      body: JSON.stringify({
        name,
        target_amount: targetAmount,
        target_date: targetDate
      })
    });
    goalsState.activeEditGoalId = null;
    await loadGoalsData();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove('hidden');
  }
}

async function handleCloseGoal(goalId, goalName) {
  const approved = window.confirm(`האם אתה בטוח שברצונך לסגור את יעד החיסכון "${goalName}" ולהעביר אותו לארכיון?`);
  if (!approved) return;

  try {
    await apiFetch(`/goals/${goalId}/close`, {
      method: 'PATCH'
    });
    goalsState.showArchive = true;
    await loadGoalsData();
  } catch (err) {
    goalsState.bannerError = err.message;
    drawGoalsUI();
  }
}

async function handleReopenGoal(goalId, goalName) {
  const approved = window.confirm(`להחזיר את יעד החיסכון "${goalName}" לרשימת היעדים הפעילים?`);
  if (!approved) return;

  try {
    await apiFetch(`/goals/${goalId}/reopen`, {
      method: 'PATCH'
    });
    await loadGoalsData();
  } catch (err) {
    goalsState.bannerError = err.message;
    drawGoalsUI();
  }
}