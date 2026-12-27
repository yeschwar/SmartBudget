window.Views = window.Views || {};

// Digital work-hours reports (Feature 3.2):
// US 364 clock in / clock out, US 369 manual report, US 374 edit or delete before approval,
// US 379 my reports with status and the monthly summary. Managers also approve or reject.
(function () {
  const STATUS = {
    open: { label: 'פתוח', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
    pending: { label: 'ממתין לאישור', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    approved: { label: 'אושר', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    rejected: { label: 'נדחה', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
  };

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function fmtDuration(minutes) {
    const m = Math.max(0, Math.round(Number(minutes) || 0));
    return `${Math.floor(m / 60)}:${pad(m % 60)}`;
  }

  function fmtTime(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fmtDate(iso) {
    if (!iso) return '-';
    const [y, m, d] = String(iso).slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
  }

  function localDateValue(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  // Date input + time input (browser local time) -> ISO instant for the API.
  function toIso(dateStr, timeStr) {
    if (!dateStr || !timeStr) return '';
    const d = new Date(`${dateStr}T${timeStr}`);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }

  window.Views.renderWorkHours = async function () {
    const container = document.getElementById('app-content');
    container.innerHTML = '<p class="text-slate-500">טוען...</p>';

    // The business the user works in (same selection as the "business" screen).
    let businesses = [];
    try {
      businesses = (await apiFetch('/business')).businesses || [];
    } catch (err) {
      container.innerHTML = `<div class="bg-rose-50 text-rose-700 p-4 rounded-xl">${esc(err.message)}</div>`;
      return;
    }
    const savedId = localStorage.getItem('selectedBusinessId');
    const business = businesses.find((b) => b.id === savedId) || businesses[0] || null;
    if (!business) {
      container.innerHTML = `
        <div class="bg-white p-8 rounded-2xl shadow-sm border border-slate-200 text-center text-slate-600">
          כדי לדווח שעות יש להקים עסק או להצטרף לעסק קיים במסך "העסק והצוות שלי".
        </div>`;
      return;
    }
    localStorage.setItem('selectedBusinessId', business.id);
    const base = `/work-hours/${business.id}`;

    const state = { month: localDateValue(new Date()).slice(0, 7), editingId: null, timer: null };

    container.innerHTML = `
      <div class="space-y-6">
        <div id="wh-message" class="hidden rounded-xl px-4 py-3 text-sm"></div>

        <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 class="text-lg font-bold text-slate-800">דיווח כניסה ויציאה</h3>
            <p id="wh-clock-status" class="text-sm text-slate-500 mt-1"></p>
          </div>
          <div class="flex items-center gap-4">
            <span id="wh-timer" class="text-2xl font-bold text-slate-800 tabular-nums"></span>
            <button id="wh-clock-btn" type="button" class="px-6 py-3 rounded-xl text-white font-medium transition"></button>
          </div>
        </div>

        <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <h3 id="wh-form-title" class="text-lg font-bold text-slate-800 mb-4">דיווח שעות ידני</h3>
          <form id="wh-form" class="grid grid-cols-1 md:grid-cols-4 gap-4 items-end" novalidate>
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">תאריך</label>
              <input id="wh-date" type="date" class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">שעת התחלה</label>
              <input id="wh-start" type="time" class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">שעת סיום</label>
              <input id="wh-end" type="time" class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
            </div>
            <div class="flex gap-2">
              <button id="wh-submit" type="submit" class="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl font-medium transition">שליחת דיווח</button>
              <button id="wh-cancel" type="button" class="hidden bg-white border border-slate-300 text-slate-700 px-4 rounded-xl">ביטול</button>
            </div>
          </form>
          <p class="text-xs text-slate-500 mt-3">דיווח ידני נשלח כ"ממתין לאישור". ניתן לערוך או למחוק אותו עד שהמנהל מאשר.</p>
        </div>

        <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h3 class="text-lg font-bold text-slate-800">הדיווחים שלי</h3>
            <div class="flex items-center gap-2">
              <label class="text-sm text-slate-600" for="wh-month">חודש</label>
              <input id="wh-month" type="month" class="border border-slate-300 rounded-xl px-3 py-2 text-sm">
            </div>
          </div>
          <div id="wh-summary" class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4"></div>
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead>
                <tr class="text-right text-slate-500 border-b border-slate-200">
                  <th class="py-2 font-medium">תאריך</th>
                  <th class="py-2 font-medium">התחלה</th>
                  <th class="py-2 font-medium">סיום</th>
                  <th class="py-2 font-medium">משך</th>
                  <th class="py-2 font-medium">סטטוס</th>
                  <th class="py-2 font-medium">פעולות</th>
                </tr>
              </thead>
              <tbody id="wh-rows"></tbody>
            </table>
          </div>
        </div>

        <div id="wh-team" class="hidden bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <h3 class="text-lg font-bold text-slate-800 mb-4">דיווחי הצוות הממתינים לאישור</h3>
          <div id="wh-team-rows" class="space-y-2"></div>
        </div>
      </div>`;

    const $ = (id) => document.getElementById(id);
    $('wh-month').value = state.month;
    $('wh-date').value = localDateValue(new Date());

    function showMessage(text, type) {
      const box = $('wh-message');
      box.textContent = text;
      box.className = `rounded-xl px-4 py-3 text-sm ${type === 'error' ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`;
      clearTimeout(showMessage.t);
      showMessage.t = setTimeout(() => box.classList.add('hidden'), 5000);
    }

    function stopTimer() {
      if (state.timer) clearInterval(state.timer);
      state.timer = null;
    }

    // US 364: the clock card (shows the running time while a report is open).
    function renderClock(open) {
      stopTimer();
      const btn = $('wh-clock-btn');
      if (open) {
        $('wh-clock-status').textContent = `במשמרת מאז ${fmtTime(open.start_at)}`;
        btn.textContent = 'יציאה';
        btn.className = 'px-6 py-3 rounded-xl text-white font-medium transition bg-rose-600 hover:bg-rose-700';
        const tick = () => {
          const minutes = Math.max(0, Math.floor((Date.now() - new Date(open.start_at).getTime()) / 60000));
          $('wh-timer').textContent = fmtDuration(minutes);
        };
        tick();
        state.timer = setInterval(() => {
          if (!document.body.contains($('wh-timer'))) return stopTimer();
          tick();
        }, 30000);
      } else {
        $('wh-clock-status').textContent = 'אין דיווח פתוח. לחצו "כניסה" כדי להתחיל משמרת.';
        $('wh-timer').textContent = '';
        btn.textContent = 'כניסה';
        btn.className = 'px-6 py-3 rounded-xl text-white font-medium transition bg-emerald-600 hover:bg-emerald-700';
      }
      btn.dataset.open = open ? '1' : '';
    }

    // US 379: monthly summary cards.
    function renderSummary(s) {
      const card = (label, minutes) => `
        <div class="bg-slate-50 border border-slate-200 rounded-xl p-3">
          <div class="text-xs text-slate-500">${label}</div>
          <div class="text-xl font-bold text-slate-800 tabular-nums">${fmtDuration(minutes)}</div>
        </div>`;
      $('wh-summary').innerHTML =
        card('סה"כ שעות בחודש', s.total_minutes) +
        card('אושרו', s.approved_minutes) +
        card('ממתינות לאישור', s.pending_minutes) +
        card('נדחו', s.rejected_minutes);
    }

    function renderRows(reports) {
      const body = $('wh-rows');
      if (!reports.length) {
        body.innerHTML = '<tr><td colspan="6" class="py-6 text-center text-slate-500">אין דיווחים בחודש שנבחר</td></tr>';
        return;
      }
      body.innerHTML = reports
        .map((r) => {
          const st = STATUS[r.status] || { label: r.status, cls: '' };
          const canEdit = r.status === 'pending';
          const canDelete = r.status === 'pending' || r.status === 'open';
          return `
            <tr class="border-b border-slate-100">
              <td class="py-2">${fmtDate(r.work_date)}</td>
              <td class="py-2 tabular-nums">${fmtTime(r.start_at)}</td>
              <td class="py-2 tabular-nums">${fmtTime(r.end_at)}</td>
              <td class="py-2 tabular-nums">${r.duration_minutes == null ? '-' : fmtDuration(r.duration_minutes)}</td>
              <td class="py-2"><span class="inline-block px-2 py-0.5 rounded-full border text-xs ${st.cls}">${esc(st.label)}</span></td>
              <td class="py-2 space-x-2 space-x-reverse">
                ${canEdit ? `<button type="button" data-act="edit" data-id="${esc(r.id)}" class="text-emerald-600 hover:text-emerald-700">עריכה</button>` : ''}
                ${canDelete ? `<button type="button" data-act="delete" data-id="${esc(r.id)}" class="text-rose-600 hover:text-rose-700">מחיקה</button>` : ''}
              </td>
            </tr>`;
        })
        .join('');
    }

    function resetForm() {
      state.editingId = null;
      $('wh-form-title').textContent = 'דיווח שעות ידני';
      $('wh-submit').textContent = 'שליחת דיווח';
      $('wh-cancel').classList.add('hidden');
      $('wh-date').value = localDateValue(new Date());
      $('wh-start').value = '';
      $('wh-end').value = '';
    }

    let current = [];

    async function load() {
      try {
        const res = await apiFetch(`${base}?month=${encodeURIComponent(state.month)}`);
        current = res.reports || [];
        renderClock(res.open_report);
        renderSummary(res.summary);
        renderRows(current);
        if (res.role === 'owner' || res.role === 'manager') await loadTeam();
      } catch (err) {
        showMessage(err.message, 'error');
      }
    }

    async function loadTeam() {
      const res = await apiFetch(`${base}/team/pending`);
      const box = $('wh-team');
      box.classList.remove('hidden');
      const rows = res.reports || [];
      $('wh-team-rows').innerHTML = rows.length
        ? rows
            .map(
              (r) => `
            <div class="flex flex-wrap items-center justify-between gap-2 border border-slate-200 rounded-xl px-4 py-2">
              <span class="text-sm">${fmtDate(r.work_date)} · ${fmtTime(r.start_at)}-${fmtTime(r.end_at)} · ${fmtDuration(r.duration_minutes)} · עובד: ${esc(String(r.user_id).slice(0, 8))}</span>
              <span class="space-x-2 space-x-reverse">
                <button type="button" data-review="approve" data-id="${esc(r.id)}" class="bg-emerald-600 text-white px-3 py-1 rounded-lg text-xs">אישור</button>
                <button type="button" data-review="reject" data-id="${esc(r.id)}" class="bg-rose-600 text-white px-3 py-1 rounded-lg text-xs">דחייה</button>
              </span>
            </div>`
            )
            .join('')
        : '<p class="text-sm text-slate-500">אין דיווחים ממתינים</p>';
    }

    // Clock in / clock out button.
    $('wh-clock-btn').addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      btn.disabled = true;
      try {
        const clockOut = btn.dataset.open === '1';
        await apiFetch(`${base}/${clockOut ? 'clock-out' : 'clock-in'}`, { method: 'POST' });
        showMessage(clockOut ? 'היציאה נרשמה והדיווח נשלח לאישור' : 'הכניסה נרשמה', 'success');
        await load();
      } catch (err) {
        showMessage(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // US 369 / 374: create a manual report, or save an edit.
    $('wh-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const startAt = toIso($('wh-date').value, $('wh-start').value);
      const endAt = toIso($('wh-date').value, $('wh-end').value);
      if (!startAt || !endAt) return showMessage('יש להזין תאריך, שעת התחלה ושעת סיום', 'error');
      if (new Date(endAt) <= new Date(startAt)) return showMessage('שעת הסיום חייבת להיות אחרי שעת ההתחלה', 'error');

      const submit = $('wh-submit');
      submit.disabled = true;
      try {
        if (state.editingId) {
          await apiFetch(`${base}/${state.editingId}`, { method: 'PUT', body: JSON.stringify({ start_at: startAt, end_at: endAt }) });
          showMessage('הדיווח עודכן וחזר לאישור המנהל', 'success');
        } else {
          await apiFetch(`${base}/manual`, { method: 'POST', body: JSON.stringify({ start_at: startAt, end_at: endAt }) });
          showMessage('הדיווח נשלח לאישור', 'success');
        }
        resetForm();
        await load();
      } catch (err) {
        showMessage(err.message, 'error');
      } finally {
        submit.disabled = false;
      }
    });

    $('wh-cancel').addEventListener('click', resetForm);

    $('wh-month').addEventListener('change', (event) => {
      if (!event.target.value) return;
      state.month = event.target.value;
      load();
    });

    // Edit / delete from the table.
    $('wh-rows').addEventListener('click', async (event) => {
      const btn = event.target.closest('button[data-act]');
      if (!btn) return;
      const report = current.find((r) => r.id === btn.dataset.id);
      if (!report) return;

      if (btn.dataset.act === 'edit') {
        state.editingId = report.id;
        $('wh-form-title').textContent = 'עריכת דיווח';
        $('wh-submit').textContent = 'שמירת שינויים';
        $('wh-cancel').classList.remove('hidden');
        const start = new Date(report.start_at);
        const end = new Date(report.end_at);
        $('wh-date').value = localDateValue(start);
        $('wh-start').value = `${pad(start.getHours())}:${pad(start.getMinutes())}`;
        $('wh-end').value = `${pad(end.getHours())}:${pad(end.getMinutes())}`;
        $('wh-form').scrollIntoView({ behavior: 'smooth' });
        return;
      }

      if (!confirm('למחוק את הדיווח?')) return;
      try {
        await apiFetch(`${base}/${report.id}`, { method: 'DELETE' });
        showMessage('הדיווח נמחק', 'success');
        if (state.editingId === report.id) resetForm();
        await load();
      } catch (err) {
        showMessage(err.message, 'error');
      }
    });

    // Managers: approve or reject.
    $('wh-team-rows').addEventListener('click', async (event) => {
      const btn = event.target.closest('button[data-review]');
      if (!btn) return;
      try {
        await apiFetch(`${base}/${btn.dataset.id}/review`, { method: 'PUT', body: JSON.stringify({ decision: btn.dataset.review }) });
        showMessage(btn.dataset.review === 'approve' ? 'הדיווח אושר' : 'הדיווח נדחה', 'success');
        await load();
      } catch (err) {
        showMessage(err.message, 'error');
      }
    });

    await load();
  };
})();
