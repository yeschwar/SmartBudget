window.Views = window.Views || {};

// Employee expense claims (US 273): employees ask for a reimbursement,
// managers see the pending requests (amount + description) and approve or reject them with an optional note.
(function () {
  const STATUS = {
    pending: { label: 'ממתינה', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    approved: { label: 'אושרה', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    rejected: { label: 'נדחתה', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
  };

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function money(num) {
    return `₪${Number(num || 0).toLocaleString('he-IL', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  }

  function fmtDate(iso) {
    if (!iso) return '-';
    const [y, m, d] = String(iso).slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  window.Views.renderExpenseClaims = async function () {
    const container = document.getElementById('app-content');
    container.innerHTML = '<p class="text-slate-500">טוען...</p>';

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
          כדי לבקש או לאשר החזרי הוצאות יש להקים עסק או להצטרף לעסק קיים במסך "העסק והצוות שלי".
        </div>`;
      return;
    }
    localStorage.setItem('selectedBusinessId', business.id);
    const base = `/expense-claims/${business.id}`;

    container.innerHTML = `
      <div class="space-y-6">
        <div id="cl-message" class="hidden rounded-xl px-4 py-3 text-sm"></div>

        <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <h3 class="text-lg font-bold text-slate-800 mb-4">בקשת החזר הוצאה</h3>
          <form id="cl-form" class="grid grid-cols-1 md:grid-cols-4 gap-4 items-end" novalidate>
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">סכום (₪)</label>
              <input id="cl-amount" type="number" min="0" step="0.01" class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">תאריך ההוצאה</label>
              <input id="cl-date" type="date" class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
            </div>
            <div class="md:col-span-2">
              <label class="block text-sm font-medium text-slate-700 mb-1">תיאור</label>
              <input id="cl-desc" type="text" maxlength="200" class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
            </div>
            <div class="md:col-span-4">
              <button id="cl-submit" type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2.5 rounded-xl font-medium transition">שליחת בקשה</button>
            </div>
          </form>
        </div>

        <div id="cl-manager" class="hidden bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <div class="flex items-center justify-between mb-4">
            <h3 class="text-lg font-bold text-slate-800">בקשות הממתינות לאישור</h3>
            <span id="cl-pending-summary" class="text-sm text-slate-500"></span>
          </div>
          <div id="cl-pending" class="space-y-3"></div>
        </div>

        <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <h3 id="cl-list-title" class="text-lg font-bold text-slate-800 mb-4">הבקשות שלי</h3>
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead>
                <tr class="text-right text-slate-500 border-b border-slate-200">
                  <th class="py-2 font-medium">תאריך</th>
                  <th class="py-2 font-medium">תיאור</th>
                  <th class="py-2 font-medium">סכום</th>
                  <th class="py-2 font-medium">סטטוס</th>
                  <th class="py-2 font-medium">הערת מנהל</th>
                </tr>
              </thead>
              <tbody id="cl-rows"></tbody>
            </table>
          </div>
        </div>
      </div>`;

    const $ = (id) => document.getElementById(id);
    $('cl-date').value = todayStr();

    function showMessage(text, type) {
      const box = $('cl-message');
      box.textContent = text;
      box.className = `rounded-xl px-4 py-3 text-sm ${type === 'error' ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`;
      clearTimeout(showMessage.t);
      showMessage.t = setTimeout(() => box.classList.add('hidden'), 5000);
    }

    function renderRows(claims, isManager) {
      $('cl-list-title').textContent = isManager ? 'כל בקשות ההחזר בעסק' : 'הבקשות שלי';
      const body = $('cl-rows');
      if (!claims.length) {
        body.innerHTML = '<tr><td colspan="5" class="py-6 text-center text-slate-500">אין בקשות</td></tr>';
        return;
      }
      body.innerHTML = claims
        .map((c) => {
          const st = STATUS[c.status] || { label: c.status, cls: '' };
          return `
            <tr class="border-b border-slate-100">
              <td class="py-2">${fmtDate(c.claim_date)}</td>
              <td class="py-2">${esc(c.description)}</td>
              <td class="py-2 tabular-nums">${money(c.amount)}</td>
              <td class="py-2"><span class="inline-block px-2 py-0.5 rounded-full border text-xs ${st.cls}">${esc(st.label)}</span></td>
              <td class="py-2 text-slate-500">${esc(c.review_note || '')}</td>
            </tr>`;
        })
        .join('');
    }

    function renderPending(claims, summary) {
      $('cl-manager').classList.remove('hidden');
      $('cl-pending-summary').textContent = `${summary.pending_count} בקשות · סה"כ ${money(summary.pending_total)}`;
      $('cl-pending').innerHTML = claims.length
        ? claims
            .map(
              (c) => `
            <div class="border border-slate-200 rounded-xl p-4" data-claim="${esc(c.id)}">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="font-medium text-slate-800">${esc(c.description)}</div>
                  <div class="text-xs text-slate-500">${fmtDate(c.claim_date)} · עובד: ${esc(String(c.claimant_id).slice(0, 8))}</div>
                </div>
                <div class="text-lg font-bold text-slate-800 tabular-nums">${money(c.amount)}</div>
              </div>
              <div class="flex flex-wrap items-center gap-2 mt-3">
                <input type="text" maxlength="250" data-note placeholder="הערה (לא חובה)" class="flex-1 min-w-[12rem] border border-slate-300 rounded-xl px-3 py-2 text-sm">
                <button type="button" data-decision="approve" class="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm">אישור</button>
                <button type="button" data-decision="reject" class="bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 rounded-xl text-sm">דחייה</button>
              </div>
            </div>`
            )
            .join('')
        : '<p class="text-sm text-slate-500">אין בקשות הממתינות לאישור</p>';
    }

    async function load() {
      try {
        const res = await apiFetch(`${base}?status=all`);
        const isManager = res.role === 'owner' || res.role === 'manager';
        renderRows(res.claims || [], isManager);
        if (isManager) {
          const pending = (res.claims || []).filter((c) => c.status === 'pending');
          renderPending(pending, res.summary);
        }
      } catch (err) {
        showMessage(err.message, 'error');
      }
    }

    $('cl-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const amount = Number($('cl-amount').value);
      const description = $('cl-desc').value.trim();
      if (!(amount > 0)) return showMessage('יש להזין סכום חיובי', 'error');
      if (!description) return showMessage('יש להזין תיאור להוצאה', 'error');

      const submit = $('cl-submit');
      submit.disabled = true;
      try {
        await apiFetch(base, {
          method: 'POST',
          body: JSON.stringify({ amount, description, claim_date: $('cl-date').value })
        });
        showMessage('הבקשה נשלחה לאישור', 'success');
        $('cl-amount').value = '';
        $('cl-desc').value = '';
        await load();
      } catch (err) {
        showMessage(err.message, 'error');
      } finally {
        submit.disabled = false;
      }
    });

    $('cl-pending').addEventListener('click', async (event) => {
      const btn = event.target.closest('button[data-decision]');
      if (!btn) return;
      const card = btn.closest('[data-claim]');
      const note = card.querySelector('[data-note]').value.trim();
      card.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try {
        await apiFetch(`${base}/${card.dataset.claim}/review`, {
          method: 'PUT',
          body: JSON.stringify({ decision: btn.dataset.decision, note })
        });
        showMessage(btn.dataset.decision === 'approve' ? 'הבקשה אושרה והוצאה נרשמה כהוצאה עסקית מוכרת' : 'הבקשה נדחתה', 'success');
        await load();
      } catch (err) {
        card.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        showMessage(err.message, 'error');
      }
    });

    await load();
  };
})();
