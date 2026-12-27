window.Views = window.Views || {};

// Supplier payments (US 315): record what the business owes, track open/paid,
// and show the upcoming payments that feed the expected cash flow.
(function () {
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

  window.Views.renderSupplierPayments = async function () {
    const container = document.getElementById('app-content');
    container.innerHTML = `
      <div class="space-y-6">
        <div id="sp-message" class="hidden rounded-xl px-4 py-3 text-sm"></div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div class="bg-white p-5 rounded-2xl shadow-sm border border-slate-200">
            <div class="text-sm text-slate-500">סה"כ פתוח לתשלום</div>
            <div id="sp-open-total" class="text-2xl font-bold text-slate-800 mt-1">₪0</div>
          </div>
          <div class="bg-white p-5 rounded-2xl shadow-sm border border-slate-200">
            <div class="text-sm text-slate-500">באיחור</div>
            <div id="sp-overdue-total" class="text-2xl font-bold text-rose-600 mt-1">₪0</div>
          </div>
          <div class="bg-white p-5 rounded-2xl shadow-sm border border-slate-200">
            <div class="text-sm text-slate-500">צפוי לצאת ב-30 הימים הקרובים</div>
            <div id="sp-upcoming-total" class="text-2xl font-bold text-amber-600 mt-1">₪0</div>
          </div>
        </div>

        <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <h3 class="text-lg font-bold text-slate-800 mb-4">תשלום חדש לספק</h3>
          <form id="sp-form" class="grid grid-cols-1 md:grid-cols-4 gap-4 items-end" novalidate>
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">שם הספק</label>
              <input id="sp-supplier" type="text" maxlength="120" class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">סכום (₪)</label>
              <input id="sp-amount" type="number" min="0" step="0.01" class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">תאריך תשלום</label>
              <input id="sp-due" type="date" class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">הערה</label>
              <input id="sp-note" type="text" maxlength="250" class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
            </div>
            <div class="md:col-span-4">
              <button id="sp-submit" type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2.5 rounded-xl font-medium transition">הוספת תשלום</button>
            </div>
          </form>
        </div>

        <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <h3 class="text-lg font-bold text-slate-800 mb-1">תזרים צפוי: תשלומים קרובים</h3>
          <p class="text-sm text-slate-500 mb-4">תשלומים פתוחים לפי תאריך, 30 הימים הקרובים</p>
          <div id="sp-upcoming" class="space-y-2"></div>
        </div>

        <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <div class="flex items-center justify-between mb-4">
            <h3 class="text-lg font-bold text-slate-800">התחייבויות לספקים</h3>
            <select id="sp-filter" class="border border-slate-300 rounded-xl px-3 py-2 text-sm">
              <option value="">הכול</option>
              <option value="open">פתוחים</option>
              <option value="paid">שולמו</option>
            </select>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead>
                <tr class="text-right text-slate-500 border-b border-slate-200">
                  <th class="py-2 font-medium">ספק</th>
                  <th class="py-2 font-medium">סכום</th>
                  <th class="py-2 font-medium">תאריך תשלום</th>
                  <th class="py-2 font-medium">סטטוס</th>
                  <th class="py-2 font-medium">פעולות</th>
                </tr>
              </thead>
              <tbody id="sp-rows"></tbody>
            </table>
          </div>
        </div>
      </div>`;

    const $ = (id) => document.getElementById(id);

    function showMessage(text, type) {
      const box = $('sp-message');
      box.textContent = text;
      box.className = `rounded-xl px-4 py-3 text-sm ${type === 'error' ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`;
      clearTimeout(showMessage.t);
      showMessage.t = setTimeout(() => box.classList.add('hidden'), 5000);
    }

    function statusBadge(p) {
      if (p.status === 'paid') return '<span class="inline-block px-2 py-0.5 rounded-full border text-xs bg-emerald-50 text-emerald-700 border-emerald-200">שולם</span>';
      if (p.overdue) return '<span class="inline-block px-2 py-0.5 rounded-full border text-xs bg-rose-50 text-rose-700 border-rose-200">פתוח · באיחור</span>';
      return '<span class="inline-block px-2 py-0.5 rounded-full border text-xs bg-amber-50 text-amber-700 border-amber-200">פתוח</span>';
    }

    function renderRows(payments) {
      const body = $('sp-rows');
      if (!payments.length) {
        body.innerHTML = '<tr><td colspan="5" class="py-6 text-center text-slate-500">אין תשלומים לספקים</td></tr>';
        return;
      }
      body.innerHTML = payments
        .map(
          (p) => `
          <tr class="border-b border-slate-100" data-id="${esc(p.id)}">
            <td class="py-2">${esc(p.supplier_name)}${p.note ? `<div class="text-xs text-slate-400">${esc(p.note)}</div>` : ''}</td>
            <td class="py-2 tabular-nums">${money(p.amount)}</td>
            <td class="py-2">${fmtDate(p.due_date)}</td>
            <td class="py-2">${statusBadge(p)}</td>
            <td class="py-2 whitespace-nowrap">
              ${p.status === 'open' ? '<button type="button" data-action="pay" class="text-emerald-700 hover:underline ml-3">סימון כשולם</button>' : ''}
              <button type="button" data-action="delete" class="text-rose-600 hover:underline">מחיקה</button>
            </td>
          </tr>`
        )
        .join('');
    }

    function renderUpcoming(up) {
      const box = $('sp-upcoming');
      const parts = [];
      if (up.overdue_count > 0) {
        parts.push(`<div class="flex justify-between rounded-xl bg-rose-50 text-rose-700 px-4 py-2 text-sm"><span>${up.overdue_count} תשלומים באיחור</span><span class="font-bold tabular-nums">${money(up.overdue_total)}</span></div>`);
      }
      for (const g of up.groups) {
        parts.push(
          `<div class="flex justify-between rounded-xl bg-slate-50 px-4 py-2 text-sm"><span>${fmtDate(g.due_date)} · ${g.payments.map((p) => esc(p.supplier_name)).join(', ')}</span><span class="font-bold tabular-nums">${money(g.total)}</span></div>`
        );
      }
      box.innerHTML = parts.length ? parts.join('') : '<p class="text-sm text-slate-500">אין תשלומים קרובים</p>';
    }

    async function load() {
      try {
        const filter = $('sp-filter').value;
        const [list, upcoming] = await Promise.all([
          apiFetch(`/supplier-payments${filter ? `?status=${filter}` : ''}`),
          apiFetch('/supplier-payments/upcoming?days=30')
        ]);
        renderRows(list.payments || []);
        $('sp-open-total').textContent = money(list.summary.open_total);
        $('sp-overdue-total').textContent = money(list.summary.overdue_total);
        $('sp-upcoming-total').textContent = money(list.summary.upcoming_total);
        renderUpcoming(upcoming.upcoming);
      } catch (err) {
        showMessage(err.message, 'error');
      }
    }

    $('sp-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const supplier_name = $('sp-supplier').value.trim();
      const amount = Number($('sp-amount').value);
      const due_date = $('sp-due').value;
      if (!supplier_name) return showMessage('יש להזין שם ספק', 'error');
      if (!(amount > 0)) return showMessage('יש להזין סכום חיובי', 'error');
      if (!due_date) return showMessage('יש להזין תאריך תשלום', 'error');

      const submit = $('sp-submit');
      submit.disabled = true;
      try {
        await apiFetch('/supplier-payments', {
          method: 'POST',
          body: JSON.stringify({ supplier_name, amount, due_date, note: $('sp-note').value.trim() })
        });
        showMessage('התשלום נוסף', 'success');
        $('sp-supplier').value = '';
        $('sp-amount').value = '';
        $('sp-due').value = '';
        $('sp-note').value = '';
        await load();
      } catch (err) {
        showMessage(err.message, 'error');
      } finally {
        submit.disabled = false;
      }
    });

    $('sp-filter').addEventListener('change', load);

    $('sp-rows').addEventListener('click', async (event) => {
      const btn = event.target.closest('button[data-action]');
      if (!btn) return;
      const id = btn.closest('tr').dataset.id;
      if (btn.dataset.action === 'delete' && !window.confirm('למחוק את התשלום?')) return;
      btn.disabled = true;
      try {
        if (btn.dataset.action === 'pay') {
          await apiFetch(`/supplier-payments/${id}/pay`, { method: 'PUT' });
          showMessage('התשלום סומן כשולם', 'success');
        } else {
          await apiFetch(`/supplier-payments/${id}`, { method: 'DELETE' });
          showMessage('התשלום נמחק', 'success');
        }
        await load();
      } catch (err) {
        btn.disabled = false;
        showMessage(err.message, 'error');
      }
    });

    await load();
  };
})();
