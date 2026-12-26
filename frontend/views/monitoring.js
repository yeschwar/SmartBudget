window.Views = window.Views || {};

window.Views.renderMonitoring = async function () {
  const container = document.getElementById('app-content');
  let currentPage = 1;
  let perfPage = 1;
  let activeTab = 'audit'; // 'audit' | 'errors' | 'performance'

  container.innerHTML = `
    <div class="space-y-6">
      <!-- כרטיס בדיקת תקינות השרת ובסיס הנתונים (/health) -->
      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h3 class="text-lg font-bold text-slate-800">ניטור בריאות המערכת (/health)</h3>
            <p class="text-sm text-slate-500">בדיקת זמינות שרת ה-API ובסיס הנתונים בזמן אמת (יעד תגובה: מתחת לשנייה)</p>
          </div>
          <div class="flex items-center gap-2">
            <button id="btn-refresh-health" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium transition">
              🔄 בדוק תקינות עכשיו
            </button>
            <button id="btn-simulate-error" class="px-4 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-sm font-medium transition">
              🧪 סימולציית שגיאה לתיעוד
            </button>
          </div>
        </div>

        <div id="health-cards" class="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-500">טוען מדדי תקינות...</div>
        </div>
      </div>

      <!-- יומני מערכת, ביקורת וביצועים -->
      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div class="flex flex-wrap gap-2 bg-slate-100 p-1 rounded-xl">
            <button id="tab-audit" class="px-4 py-2 rounded-lg text-sm font-semibold bg-white text-emerald-700 shadow-sm transition">
              🛡️ יומן ביקורת (פעולות רגישות)
            </button>
            <button id="tab-errors" class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:text-slate-800 transition">
              🚨 יומן שגיאות שרת
            </button>
            <button id="tab-perf" class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:text-slate-800 transition">
              ⚡ ביצועים, עימוד ועומס
            </button>
          </div>
          <div id="logs-counter" class="text-xs text-slate-500"></div>
        </div>

        <div id="monitoring-feedback" class="hidden mb-4 text-sm rounded-xl px-4 py-2.5"></div>
        <div id="logs-table-wrap" class="overflow-x-auto"></div>

        <div id="pagination-bar" class="mt-4 flex items-center justify-between text-sm">
          <button id="btn-prev-page" class="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 disabled:opacity-40">
            הקודם
          </button>
          <span id="page-indicator" class="text-slate-600">עמוד 1</span>
          <button id="btn-next-page" class="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 disabled:opacity-40">
            הבא
          </button>
        </div>
      </div>
    </div>
  `;

  function showFeedback(text, isError = false) {
    const box = document.getElementById('monitoring-feedback');
    box.textContent = text;
    box.className = isError
      ? 'mb-4 text-sm rounded-xl px-4 py-2.5 bg-rose-50 text-rose-700 border border-rose-200'
      : 'mb-4 text-sm rounded-xl px-4 py-2.5 bg-emerald-50 text-emerald-700 border border-emerald-200';
    box.classList.remove('hidden');
  }

  async function loadHealth() {
    const cards = document.getElementById('health-cards');
    try {
      const start = performance.now();
      const res = await fetch('http://localhost:5000/health');
      const data = await res.json();
      const clientMs = Math.round(performance.now() - start);
      const isHealthy = res.ok && data.ok;

      cards.innerHTML = `
        <div class="p-4 rounded-xl border ${isHealthy ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-200'}">
          <div class="text-xs text-slate-500">מצב כללי</div>
          <div class="text-lg font-bold mt-1 ${isHealthy ? 'text-emerald-700' : 'text-rose-700'}">
            ${isHealthy ? '✅ תקין (Healthy)' : '❌ תקלה (Degraded)'}
          </div>
        </div>
        <div class="p-4 rounded-xl bg-slate-50 border border-slate-200">
          <div class="text-xs text-slate-500">בסיס נתונים (Supabase)</div>
          <div class="text-lg font-bold text-slate-800 mt-1">${data.database === 'up' ? 'מחובר' : 'מנותק'} (${data.dbLatencyMs}ms)</div>
        </div>
        <div class="p-4 rounded-xl bg-slate-50 border border-slate-200">
          <div class="text-xs text-slate-500">זמן תגובה כולל</div>
          <div class="text-lg font-bold ${clientMs < 1000 ? 'text-emerald-700' : 'text-amber-700'} mt-1">${clientMs} ms</div>
        </div>
        <div class="p-4 rounded-xl bg-slate-50 border border-slate-200">
          <div class="text-xs text-slate-500">מזהה בקשה אחרון</div>
          <div class="text-xs font-mono text-slate-700 mt-2 truncate" dir="ltr" title="${data.requestId || ''}">
            ${data.requestId || '-'}
          </div>
        </div>
      `;
    } catch (err) {
      cards.innerHTML = `<div class="col-span-4 p-4 rounded-xl bg-rose-50 text-rose-700 border border-rose-200">שגיאה בגישה לנקודת הקצה /health: ${err.message}</div>`;
    }
  }

  async function renderPerformanceTab() {
    const wrap = document.getElementById('logs-table-wrap');
    const report = await apiFetch(`/monitoring/performance/transactions?page=${perfPage}&limit=5`);
    const { items, pagination, performance: perf } = report;

    document.getElementById('logs-counter').textContent =
      `שאילתה מאונדקסת: ${perf.queryDurationMs}ms | סה"כ רשומות: ${pagination.total}`;
    document.getElementById('page-indicator').textContent = `עמוד ${pagination.page} מתוך ${pagination.totalPages}`;
    document.getElementById('btn-prev-page').disabled = !pagination.hasPrev;
    document.getElementById('btn-next-page').disabled = !pagination.hasNext;

    wrap.innerHTML = `
      <div class="space-y-5">
        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div class="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
            <div class="text-xs text-slate-600">זמן שליפת שאילתה מעומדת (DB Index)</div>
            <div class="text-xl font-bold text-emerald-700 mt-1">${perf.queryDurationMs} ms</div>
            <div class="text-xs text-emerald-700 mt-1">יעד SLA: מתחת ל-2,000 ms (95%)</div>
          </div>
          <div class="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div class="text-xs text-slate-600">עימוד פעיל (Pagination)</div>
            <div class="text-xl font-bold text-slate-800 mt-1">${pagination.limit} רשומות לעמוד</div>
            <div class="text-xs text-slate-500 mt-1">אינדקס: idx_transactions_user_date</div>
          </div>
          <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between">
            <div class="text-xs text-slate-600">בדיקת עומס מקבילית (200 בקשות)</div>
            <button id="btn-run-browser-load" class="mt-2 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition">
              🚀 הרץ בדיקת 200 בקשות בו-זמנית
            </button>
          </div>
        </div>

        <div id="load-test-result" class="hidden p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm"></div>

        <div>
          <h4 class="text-sm font-bold text-slate-700 mb-2">דוח תנועות מעומד (Page ${pagination.page})</h4>
          ${
            items.length === 0
              ? '<p class="text-sm text-slate-500 py-4 text-center">אין תנועות להצגה בעמוד זה.</p>'
              : `
            <table class="w-full text-sm text-right border-collapse">
              <thead>
                <tr class="border-b border-slate-200 text-slate-500 bg-slate-50">
                  <th class="py-2 px-3">תאריך</th>
                  <th class="py-2 px-3">סוג</th>
                  <th class="py-2 px-3">סכום</th>
                  <th class="py-2 px-3">הערה</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${items
                  .map(
                    (tx) => `
                  <tr>
                    <td class="py-2 px-3 text-xs text-slate-600" dir="ltr">${tx.transaction_date}</td>
                    <td class="py-2 px-3">${tx.type === 'income' ? 'הכנסה' : 'הוצאה'}</td>
                    <td class="py-2 px-3 font-semibold">₪${Number(tx.amount).toLocaleString('he-IL')}</td>
                    <td class="py-2 px-3 text-slate-600">${tx.note || tx.income_category || '-'}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          `
          }
        </div>
      </div>
    `;

    document.getElementById('btn-run-browser-load').addEventListener('click', async () => {
      const resBox = document.getElementById('load-test-result');
      resBox.classList.remove('hidden');
      resBox.innerHTML = '⏳ מריץ 200 בקשות מקביליות לשרת...';

      const totalRequests = 200;
      const latencies = [];
      let succeeded = 0;

      const requests = Array.from({ length: totalRequests }, async () => {
        const t0 = performance.now();
        try {
          const r = await fetch('http://localhost:5000/health');
          if (r.ok) succeeded++;
        } finally {
          latencies.push(performance.now() - t0);
        }
      });

      await Promise.all(requests);
      latencies.sort((a, b) => a - b);
      const p95 = Math.round(latencies[Math.floor(totalRequests * 0.95) - 1] || 0);
      const maxMs = Math.round(latencies[latencies.length - 1] || 0);
      const passed = succeeded === totalRequests && p95 <= 2000;

      resBox.innerHTML = `
        <div class="font-bold ${passed ? 'text-emerald-700' : 'text-rose-700'}">
          ${passed ? '✅ עמד בבדיקת העומס בהצלחה!' : '⚠️ חריגה מיעד הביצועים'}
        </div>
        <div class="mt-1 text-slate-700">
          הצלחה: <strong>${succeeded}/${totalRequests}</strong> |
          זמן תגובה P95: <strong>${p95} ms</strong> (יעד: ≤ 2,000 ms) |
          זמן מקסימלי: <strong>${maxMs} ms</strong>
        </div>
      `;
    });
  }

  async function loadLogs() {
    if (activeTab === 'performance') {
      await renderPerformanceTab();
      return;
    }

    const wrap = document.getElementById('logs-table-wrap');
    try {
      const data = await apiFetch(`/monitoring/logs?page=${currentPage}&limit=10`);
      const { errorLogs, auditLogs, pagination } = data;

      document.getElementById('logs-counter').textContent =
        `סה"כ ביקורת: ${pagination.totalAudits} | סה"כ שגיאות: ${pagination.totalErrors}`;
      document.getElementById('page-indicator').textContent = `עמוד ${pagination.page}`;

      const totalItems = activeTab === 'audit' ? pagination.totalAudits : pagination.totalErrors;
      document.getElementById('btn-prev-page').disabled = currentPage <= 1;
      document.getElementById('btn-next-page').disabled = currentPage * pagination.limit >= totalItems;

      if (activeTab === 'audit') {
        if (!auditLogs.length) {
          wrap.innerHTML = '<p class="text-sm text-slate-500 py-6 text-center">אין עדיין רשומות ביומן הביקורת.</p>';
          return;
        }
        wrap.innerHTML = `
          <table class="w-full text-sm text-right border-collapse">
            <thead>
              <tr class="border-b border-slate-200 text-slate-500 bg-slate-50">
                <th class="py-2.5 px-3">חותמת זמן</th>
                <th class="py-2.5 px-3">פעולה רגישה</th>
                <th class="py-2.5 px-3">משאב</th>
                <th class="py-2.5 px-3">פירוט</th>
                <th class="py-2.5 px-3">מזהה בקשה</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${auditLogs
                .map(
                  (row) => `
                <tr class="hover:bg-slate-50">
                  <td class="py-2.5 px-3 text-xs text-slate-600" dir="ltr">${new Date(row.created_at).toLocaleString('he-IL')}</td>
                  <td class="py-2.5 px-3 font-semibold text-slate-800">${row.action}</td>
                  <td class="py-2.5 px-3 text-xs font-mono text-slate-600" dir="ltr">${row.resource}</td>
                  <td class="py-2.5 px-3 text-slate-700">${row.details || '-'}</td>
                  <td class="py-2.5 px-3 text-xs font-mono text-slate-500" dir="ltr">${(row.request_id || '-').slice(0, 12)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        `;
      } else {
        if (!errorLogs.length) {
          wrap.innerHTML = '<p class="text-sm text-slate-500 py-6 text-center">לא נרשמו שגיאות שרת.</p>';
          return;
        }
        wrap.innerHTML = `
          <table class="w-full text-sm text-right border-collapse">
            <thead>
              <tr class="border-b border-slate-200 text-slate-500 bg-slate-50">
                <th class="py-2.5 px-3">חותמת זמן</th>
                <th class="py-2.5 px-3">סוג שגיאה</th>
                <th class="py-2.5 px-3">נתיב</th>
                <th class="py-2.5 px-3">הודעה</th>
                <th class="py-2.5 px-3">מזהה בקשה (Request ID)</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${errorLogs
                .map(
                  (row) => `
                <tr class="hover:bg-slate-50">
                  <td class="py-2.5 px-3 text-xs text-slate-600" dir="ltr">${new Date(row.created_at).toLocaleString('he-IL')}</td>
                  <td class="py-2.5 px-3 font-semibold text-rose-700">${row.error_type}</td>
                  <td class="py-2.5 px-3 text-xs font-mono text-slate-600" dir="ltr">${row.route || '-'}</td>
                  <td class="py-2.5 px-3 text-slate-700">${row.message}</td>
                  <td class="py-2.5 px-3 text-xs font-mono text-slate-500" dir="ltr">${row.request_id}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        `;
      }
    } catch (err) {
      wrap.innerHTML = `<p class="text-sm text-rose-600 py-4">${err.message}</p>`;
    }
  }

  document.getElementById('btn-refresh-health').addEventListener('click', loadHealth);

  document.getElementById('btn-simulate-error').addEventListener('click', async () => {
    try {
      await apiFetch('/monitoring/simulate-error', { method: 'POST' });
    } catch (err) {
      activeTab = 'errors';
      updateTabsUI();
      showFeedback(`השגיאה נרשמה בהצלחה בלוג: ${err.message}`);
      await loadLogs();
    }
  });

  function updateTabsUI() {
    const base = 'px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:text-slate-800 transition';
    document.getElementById('tab-audit').className =
      activeTab === 'audit' ? 'px-4 py-2 rounded-lg text-sm font-semibold bg-white text-emerald-700 shadow-sm transition' : base;
    document.getElementById('tab-errors').className =
      activeTab === 'errors' ? 'px-4 py-2 rounded-lg text-sm font-semibold bg-white text-rose-700 shadow-sm transition' : base;
    document.getElementById('tab-perf').className =
      activeTab === 'performance' ? 'px-4 py-2 rounded-lg text-sm font-semibold bg-white text-indigo-700 shadow-sm transition' : base;
  }

  document.getElementById('tab-audit').addEventListener('click', () => {
    activeTab = 'audit';
    currentPage = 1;
    updateTabsUI();
    loadLogs();
  });

  document.getElementById('tab-errors').addEventListener('click', () => {
    activeTab = 'errors';
    currentPage = 1;
    updateTabsUI();
    loadLogs();
  });

  document.getElementById('tab-perf').addEventListener('click', () => {
    activeTab = 'performance';
    perfPage = 1;
    updateTabsUI();
    loadLogs();
  });

  document.getElementById('btn-prev-page').addEventListener('click', () => {
    if (activeTab === 'performance') {
      if (perfPage > 1) {
        perfPage--;
        loadLogs();
      }
      return;
    }
    if (currentPage > 1) {
      currentPage--;
      loadLogs();
    }
  });

  document.getElementById('btn-next-page').addEventListener('click', () => {
    if (activeTab === 'performance') {
      perfPage++;
      loadLogs();
      return;
    }
    currentPage++;
    loadLogs();
  });

  await Promise.all([loadHealth(), loadLogs()]);
};