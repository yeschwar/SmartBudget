window.Views = window.Views || {};

window.NotificationsBadge = {
  async refresh() {
    const badge = document.getElementById('notif-unread-badge');
    if (!badge || !localStorage.getItem('userId')) return;
    try {
      const data = await apiFetch('/notifications?page=1&limit=1');
      const count = data.unreadCount || 0;
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.classList.toggle('hidden', count === 0);
    } catch (e) {
      // לא חוסם את הממשק אם הרענון נכשל
    }
  },
};

window.Views.renderNotifications = async function () {
  const container = document.getElementById('app-content');
  let activeTab = 'preferences'; // 'preferences' | 'history'
  let preferences = [];
  let notifications = [];

  container.innerHTML = `
    <div class="space-y-6">
      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 mb-6">
          <div>
            <h3 class="text-lg font-bold text-slate-800">מרכז התראות והגדרת ערוצים</h3>
            <p class="text-sm text-slate-500">בחירת אופן קבלת ההתראות (באפליקציה, במייל או שניהם) ומעקב אחר שליחת מיילים</p>
          </div>
          <div class="flex gap-2 bg-slate-100 p-1 rounded-xl">
            <button id="notif-tab-prefs" class="px-4 py-2 rounded-lg text-sm font-semibold bg-white text-emerald-700 shadow-sm transition">
              ⚙️ הגדרת ערוצי התראה
            </button>
            <button id="notif-tab-history" class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:text-slate-800 transition">
              🔔 יומן התראות ובדיקת מייל
            </button>
          </div>
        </div>

        <div id="notif-feedback" class="hidden mb-4 text-sm rounded-xl px-4 py-3"></div>
        <div id="notif-panel"></div>
      </div>
    </div>
  `;

  function showMessage(text, isError = false) {
    const el = document.getElementById('notif-feedback');
    el.textContent = text;
    el.className = isError
      ? 'mb-4 text-sm rounded-xl px-4 py-3 bg-rose-50 text-rose-700 border border-rose-200'
      : 'mb-4 text-sm rounded-xl px-4 py-3 bg-emerald-50 text-emerald-700 border border-emerald-200';
    el.classList.remove('hidden');
  }

  function renderEmailStatusBadge(row) {
    if (row.email_status === 'sent') {
      return `<span class="px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">✉️ נשלח במייל (ניסיון ${row.email_attempts})</span>`;
    }
    if (row.email_status === 'failed') {
      return `<span class="px-2.5 py-1 rounded-full text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200" title="${row.email_error || ''}">⚠️ כשל במייל לאחר ${row.email_attempts} ניסיונות</span>`;
    }
    return `<span class="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600">📱 באפליקציה בלבד</span>`;
  }

  async function renderPreferencesTab() {
    const panel = document.getElementById('notif-panel');
    const data = await apiFetch('/notifications/preferences');
    preferences = data.preferences || [];

    panel.innerHTML = `
      <div class="space-y-4">
        <div class="overflow-x-auto">
          <table class="w-full text-sm text-right border-collapse">
            <thead>
              <tr class="border-b border-slate-200 text-slate-500 bg-slate-50">
                <th class="py-3 px-4">סוג התראה</th>
                <th class="py-3 px-4">תיאור</th>
                <th class="py-3 px-4 w-56">ערוץ קבלת התראה</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${preferences
                .map(
                  (pref) => `
                <tr class="hover:bg-slate-50">
                  <td class="py-3.5 px-4 font-semibold text-slate-800">${pref.label}</td>
                  <td class="py-3.5 px-4 text-slate-600">${pref.description}</td>
                  <td class="py-3.5 px-4">
                    <select data-event-type="${pref.event_type}"
                      class="pref-select w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none">
                      <option value="both" ${pref.channel === 'both' ? 'selected' : ''}>אפליקציה + מייל (שניהם)</option>
                      <option value="in_app" ${pref.channel === 'in_app' ? 'selected' : ''}>בתוך האפליקציה בלבד</option>
                      <option value="email" ${pref.channel === 'email' ? 'selected' : ''}>מייל (Email) בלבד</option>
                      <option value="none" ${pref.channel === 'none' ? 'selected' : ''}>כבוי (ללא התראה)</option>
                    </select>
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>

        <div class="flex justify-end pt-2">
          <button id="btn-save-prefs" class="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm transition">
            💾 שמור העדפות בפרופיל
          </button>
        </div>
      </div>
    `;

    document.getElementById('btn-save-prefs').addEventListener('click', async () => {
      try {
        const selects = Array.from(document.querySelectorAll('.pref-select'));
        const payload = selects.map((sel) => ({
          event_type: sel.dataset.eventType,
          channel: sel.value,
        }));
        await apiFetch('/notifications/preferences', {
          method: 'PUT',
          body: JSON.stringify({ preferences: payload }),
        });
        showMessage('הגדרות ערוצי ההתראה נשמרו בהצלחה בפרופיל וייאכפו בכל התראה חדשה.');
      } catch (err) {
        showMessage(err.message, true);
      }
    });
  }

  async function renderHistoryTab() {
    const panel = document.getElementById('notif-panel');
    const data = await apiFetch('/notifications?page=1&limit=20');
    notifications = data.notifications || [];

    panel.innerHTML = `
      <div class="space-y-6">
        <!-- פאנל להדגמת שליחת התראה במייל ובדיקת מנגנון Retry -->
        <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
          <div class="font-semibold text-slate-800 text-sm">🧪 שליחת התראת בדיקה (מאמת כיבוד ערוצים, קישור למערכת ו-Retry עד 3 פעמים)</div>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select id="test-event-type" class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="budget_warning">התקרבות לתקרת תקציב (80%)</option>
              <option value="budget_exceeded" selected>חריגה מתקרת תקציב (100%)</option>
              <option value="goal_achieved">השגת יעד חיסכון</option>
              <option value="invoice_due">תזכורת חשבונית פתוחה</option>
              <option value="security_alert">התראת אבטחה בחשבון</option>
            </select>
            <input id="test-email-input" type="email" placeholder="כתובת מייל ליעד (אופציונלי)"
              value="${localStorage.getItem('userEmail') || ''}"
              class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" dir="ltr" />
            <label class="flex items-center gap-2 text-xs text-slate-700 bg-white px-3 py-2 rounded-xl border border-slate-300 cursor-pointer">
              <input id="test-simulate-fail" type="checkbox" class="rounded text-rose-600" />
              <span>סימולציית כשל שרת מייל (בודק 3 ניסיונות Retry ללא חסימה)</span>
            </label>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <button id="btn-send-test-notif" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium transition">
              📨 שלח התראת בדיקה עכשיו
            </button>
            <button id="btn-mark-all-read" class="px-3 py-2 rounded-xl border border-slate-300 hover:bg-white text-slate-700 text-xs font-medium transition">
              ✓ סמן הכול כנקרא
            </button>
          </div>
        </div>

        <!-- רשימת ההתראות -->
        <div class="space-y-3">
          ${
            notifications.length === 0
              ? '<p class="text-sm text-slate-500 text-center py-6">אין עדיין התראות להצגה.</p>'
              : notifications
                  .map(
                    (n) => `
              <div class="p-4 rounded-xl border ${n.is_read ? 'bg-white border-slate-200' : 'bg-emerald-50/40 border-emerald-200'} flex flex-wrap items-start justify-between gap-3">
                <div class="space-y-1">
                  <div class="flex items-center gap-2">
                    <span class="font-bold text-slate-800">${n.title}</span>
                    ${renderEmailStatusBadge(n)}
                  </div>
                  <p class="text-sm text-slate-600">${n.message}</p>
                  <div class="text-xs text-slate-400">
                    ${new Date(n.created_at).toLocaleString('he-IL')}
                    ${n.email_error ? ` • פירוט שגיאה: <span class="text-rose-600">${n.email_error}</span>` : ''}
                  </div>
                </div>
                ${
                  !n.is_read
                    ? `<button data-read-id="${n.id}" class="btn-mark-read px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700">סמן כנקרא</button>`
                    : ''
                }
              </div>
            `
                  )
                  .join('')
          }
        </div>
      </div>
    `;

    document.getElementById('btn-send-test-notif').addEventListener('click', async () => {
      try {
        const eventType = document.getElementById('test-event-type').value;
        const email = document.getElementById('test-email-input').value.trim();
        const simulateFailure = document.getElementById('test-simulate-fail').checked;

        const res = await apiFetch('/notifications/test', {
          method: 'POST',
          body: JSON.stringify({ eventType, email, simulateFailure }),
        });

        if (res.channel === 'none') {
          showMessage('ההתראה לא נשלחה כי הערוץ לסוג זה מוגדר כ-"כבוי" בהעדפות.');
        } else if (res.emailStatus === 'failed') {
          showMessage(
            `שליחת המייל נכשלה לאחר ${res.emailAttempts} ניסיונות חוזרים ונרשמה בלוג — המערכת המשיכה לפעול כרגיל ללא חסימה.`,
            true
          );
        } else if (res.emailStatus === 'sent') {
          showMessage(`ההתראה נשלחה בהצלחה במייל (ניסיון ${res.emailAttempts}) ונשמרה במערכת!`);
        } else {
          showMessage('ההתראה נשמרה בתוך האפליקציה בלבד (בהתאם להגדרת הערוץ).');
        }

        await window.NotificationsBadge.refresh();
        await renderHistoryTab();
      } catch (err) {
        showMessage(err.message, true);
      }
    });

    document.getElementById('btn-mark-all-read').addEventListener('click', async () => {
      await apiFetch('/notifications/read-all', { method: 'PATCH' });
      await window.NotificationsBadge.refresh();
      await renderHistoryTab();
    });

    document.querySelectorAll('.btn-mark-read').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await apiFetch(`/notifications/${btn.dataset.readId}/read`, { method: 'PATCH' });
        await window.NotificationsBadge.refresh();
        await renderHistoryTab();
      });
    });
  }

  function updateTabStyles() {
    const tabPrefs = document.getElementById('notif-tab-prefs');
    const tabHist = document.getElementById('notif-tab-history');
    if (activeTab === 'preferences') {
      tabPrefs.className = 'px-4 py-2 rounded-lg text-sm font-semibold bg-white text-emerald-700 shadow-sm transition';
      tabHist.className = 'px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:text-slate-800 transition';
    } else {
      tabHist.className = 'px-4 py-2 rounded-lg text-sm font-semibold bg-white text-emerald-700 shadow-sm transition';
      tabPrefs.className = 'px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:text-slate-800 transition';
    }
  }

  document.getElementById('notif-tab-prefs').addEventListener('click', () => {
    activeTab = 'preferences';
    updateTabStyles();
    renderPreferencesTab();
  });

  document.getElementById('notif-tab-history').addEventListener('click', () => {
    activeTab = 'history';
    updateTabStyles();
    renderHistoryTab();
  });

  await renderPreferencesTab();
};