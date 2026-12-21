window.Views = window.Views || {};

// Customer invoices screen (US 300 create, US 305 list/pay, US 310 overdue alerts)
(function () {
  const STATUS = {
    open: { label: 'פתוחה', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    paid: { label: 'שולמה', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    overdue: { label: 'באיחור', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  };

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function money(num) {
    return `₪${Number(num || 0).toLocaleString('he-IL', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  }

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function itemRowHtml() {
    return `
      <div class="inv-item grid grid-cols-12 gap-2 items-center">
        <input type="text" class="inv-desc col-span-6 border border-slate-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" placeholder="תיאור הפריט">
        <input type="number" min="0" step="any" class="inv-qty col-span-2 border border-slate-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" placeholder="כמות" value="1">
        <input type="number" min="0" step="any" class="inv-price col-span-3 border border-slate-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" placeholder="מחיר ליחידה">
        <button type="button" class="inv-remove col-span-1 text-rose-500 hover:text-rose-700 text-lg" title="הסרת פריט">✕</button>
      </div>`;
  }

  window.Views.renderInvoices = async function () {
    const container = document.getElementById('app-content');
    container.innerHTML = `
      <div class="space-y-6">
        <div id="inv-alerts"></div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-4" id="inv-summary"></div>

        <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <h3 class="text-lg font-bold text-slate-800 mb-4">חשבונית חדשה</h3>
          <form id="inv-form" class="space-y-4" novalidate>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label class="block text-sm font-medium text-slate-700 mb-1">שם הלקוח</label>
                <input id="inv-customer" type="text" maxlength="120" class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
              </div>
              <div>
                <label class="block text-sm font-medium text-slate-700 mb-1">תאריך פירעון</label>
                <input id="inv-due" type="date" class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
              </div>
              <div>
                <label class="block text-sm font-medium text-slate-700 mb-1">שיעור מע"מ (%)</label>
                <input id="inv-vat" type="number" min="0" max="100" step="0.01" value="18" class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
              </div>
            </div>

            <div>
              <div class="flex items-center justify-between mb-2">
                <span class="text-sm font-medium text-slate-700">פריטים</span>
                <button type="button" id="inv-add-item" class="text-sm text-emerald-600 hover:text-emerald-700 font-medium">+ הוספת פריט</button>
              </div>
              <div id="inv-items" class="space-y-2"></div>
            </div>

            <div id="inv-totals" class="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-700 flex flex-wrap gap-x-6 gap-y-1"></div>

            <p id="inv-error" class="hidden text-sm bg-rose-50 text-rose-700 border border-rose-200 rounded-xl px-3 py-2" role="alert"></p>
            <p id="inv-ok" class="hidden text-sm bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl px-3 py-2"></p>

            <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-5 py-2.5 rounded-xl transition">שמירת חשבונית</button>
          </form>
        </div>

        <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <h3 class="text-lg font-bold text-slate-800 mb-4">חשבוניות</h3>
          <div id="inv-list" class="overflow-x-auto"></div>
        </div>
      </div>`;

    const $ = (id) => container.querySelector(`#${id}`);
    const itemsBox = $('inv-items');

    function showError(msg) {
      $('inv-ok').classList.add('hidden');
      $('inv-error').textContent = msg;
      $('inv-error').classList.remove('hidden');
    }

    function readItems() {
      return Array.from(itemsBox.querySelectorAll('.inv-item')).map((row) => ({
        description: row.querySelector('.inv-desc').value.trim(),
        quantity: Number(row.querySelector('.inv-qty').value),
        unit_price: Number(row.querySelector('.inv-price').value),
      }));
    }

    function refreshTotals() {
      const rate = Number($('inv-vat').value);
      const net = round2(
        readItems().reduce((sum, it) => sum + (Number.isFinite(it.quantity * it.unit_price) ? it.quantity * it.unit_price : 0), 0)
      );
      const vat = round2((net * (Number.isFinite(rate) ? rate : 0)) / 100);
      $('inv-totals').innerHTML = `
        <span>לפני מע"מ: <strong>${money(net)}</strong></span>
        <span>מע"מ: <strong>${money(vat)}</strong></span>
        <span>סה"כ לתשלום: <strong class="text-emerald-700">${money(round2(net + vat))}</strong></span>`;
    }

    function addItemRow() {
      itemsBox.insertAdjacentHTML('beforeend', itemRowHtml());
      refreshTotals();
    }

    itemsBox.addEventListener('input', refreshTotals);
    itemsBox.addEventListener('click', (e) => {
      if (!e.target.classList.contains('inv-remove')) return;
      if (itemsBox.querySelectorAll('.inv-item').length > 1) {
        e.target.closest('.inv-item').remove();
        refreshTotals();
      }
    });
    $('inv-vat').addEventListener('input', refreshTotals);
    $('inv-add-item').addEventListener('click', addItemRow);
    addItemRow();

    async function loadAll() {
      try {
        const [list, alerts] = await Promise.all([apiFetch('/invoices'), apiFetch('/invoices/alerts')]);
        renderSummary(list.summary);
        renderList(list.invoices);
        renderAlerts(alerts.alerts || []);
      } catch (err) {
        $('inv-list').innerHTML = `<p class="text-sm text-rose-600">${esc(err.message || 'טעינת החשבוניות נכשלה')}</p>`;
      }
    }

    function renderSummary(s) {
      const card = (title, value, cls) => `
        <div class="bg-white p-5 rounded-2xl shadow-sm border border-slate-200">
          <p class="text-xs text-slate-500">${title}</p>
          <p class="text-2xl font-bold ${cls} mt-1">${value}</p>
        </div>`;
      $('inv-summary').innerHTML =
        card('סה"כ חוב פתוח', money(s.open_debt_total), 'text-slate-800') +
        card('חשבוניות באיחור', `${s.overdue_count} (${money(s.overdue_total)})`, 'text-rose-600') +
        card('חשבוניות ששולמו', String(s.paid_count), 'text-emerald-600');
    }

    function renderAlerts(alerts) {
      const unread = alerts.filter((a) => !a.is_read);
      $('inv-alerts').innerHTML = unread
        .map(
          (a) => `
        <div class="flex items-center justify-between gap-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-sm mb-2">
          <span>⚠️ ${esc(a.message)}</span>
          <button type="button" data-alert-id="${esc(a.id)}" class="inv-alert-read text-rose-600 hover:text-rose-800 font-medium whitespace-nowrap">סימון כנקרא</button>
        </div>`
        )
        .join('');
    }

    function renderList(invoices) {
      if (!invoices.length) {
        $('inv-list').innerHTML = '<p class="text-sm text-slate-500 py-4">עדיין לא נוצרו חשבוניות.</p>';
        return;
      }
      $('inv-list').innerHTML = `
        <table class="w-full text-sm text-right">
          <thead>
            <tr class="text-slate-500 border-b border-slate-200">
              <th class="py-2 px-2">מס'</th><th class="py-2 px-2">לקוח</th><th class="py-2 px-2">פירעון</th>
              <th class="py-2 px-2">סכום כולל</th><th class="py-2 px-2">סטטוס</th><th class="py-2 px-2"></th>
            </tr>
          </thead>
          <tbody>
            ${invoices
              .map((inv) => {
                const st = STATUS[inv.status] || STATUS.open;
                const payBtn =
                  inv.status === 'paid'
                    ? ''
                    : `<button type="button" data-pay-id="${esc(inv.id)}" class="inv-pay bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition">סימון כשולמה</button>`;
                return `
              <tr class="border-b border-slate-100">
                <td class="py-2 px-2 font-medium">${esc(inv.invoice_number)}</td>
                <td class="py-2 px-2">${esc(inv.customer_name)}</td>
                <td class="py-2 px-2">${esc(inv.due_date)}</td>
                <td class="py-2 px-2">${money(inv.total_amount)}</td>
                <td class="py-2 px-2"><span class="inline-block border rounded-full px-2.5 py-0.5 text-xs font-medium ${st.cls}">${st.label}</span></td>
                <td class="py-2 px-2 text-left">${payBtn}</td>
              </tr>`;
              })
              .join('')}
          </tbody>
        </table>`;
    }

    container.addEventListener('click', async (e) => {
      const payBtn = e.target.closest('.inv-pay');
      const readBtn = e.target.closest('.inv-alert-read');
      try {
        if (payBtn) {
          payBtn.disabled = true;
          await apiFetch(`/invoices/${payBtn.dataset.payId}/pay`, { method: 'POST', body: JSON.stringify({}) });
          await loadAll();
        } else if (readBtn) {
          await apiFetch(`/invoices/alerts/${readBtn.dataset.alertId}/read`, { method: 'POST', body: JSON.stringify({}) });
          await loadAll();
        }
      } catch (err) {
        showError(err.message || 'הפעולה נכשלה');
        if (payBtn) payBtn.disabled = false;
      }
    });

    $('inv-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('inv-error').classList.add('hidden');
      $('inv-ok').classList.add('hidden');

      const items = readItems();
      const customer = $('inv-customer').value.trim();
      if (!customer) return showError('יש להזין שם לקוח');
      if (!$('inv-due').value) return showError('יש להזין תאריך פירעון');
      if ($('inv-due').value < todayStr()) return showError('תאריך הפירעון לא יכול להיות בעבר');
      if (items.some((it) => !it.description || !(it.quantity > 0) || !(it.unit_price > 0))) {
        return showError('לכל פריט נדרשים תיאור, כמות ומחיר חיוביים');
      }

      try {
        const res = await apiFetch('/invoices', {
          method: 'POST',
          body: JSON.stringify({
            customer_name: customer,
            due_date: $('inv-due').value,
            vat_rate: Number($('inv-vat').value),
            items,
          }),
        });
        $('inv-ok').textContent = `חשבונית מספר ${res.invoice.invoice_number} נשמרה בסטטוס פתוחה`;
        $('inv-ok').classList.remove('hidden');
        $('inv-customer').value = '';
        $('inv-due').value = '';
        itemsBox.innerHTML = '';
        addItemRow();
        await loadAll();
      } catch (err) {
        showError(err.message || 'שמירת החשבונית נכשלה');
      }
    });

    await loadAll();
  };
})();
