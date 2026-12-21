window.Views = window.Views || {};

(function () {
  let selectedMonth = new Date().toISOString().slice(0, 7);
  let activeFormTab = 'expense'; // 'expense' | 'income'
  let cachedCategories = [];
  let cachedIncomeCategories = [];
  let pendingDeleteCategory = null; // { id, name, transaction_count }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatMoney(num) {
    return `₪${Number(num || 0).toLocaleString('he-IL', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  }

  function showToast(message, isError = false) {
    const box = document.getElementById('tx-feedback');
    if (!box) return;
    box.textContent = message;
    box.className = `mb-4 px-4 py-3 rounded-xl text-sm font-medium border ${
      isError
        ? 'bg-rose-50 text-rose-700 border-rose-200'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
    }`;
    box.classList.remove('hidden');
  }

  async function refreshTransactionsDashboard() {
    try {
      const data = await apiFetch(`/transactions?month=${selectedMonth}`);
      cachedCategories = data.categories || [];
      cachedIncomeCategories = data.income_categories || []; // <-- להוסיף את השורה הזאת
      if (window.Views.loadVatSettings) await window.Views.loadVatSettings();
      renderDashboardContent(data);
      if (window.Views.renderVatPanel) await window.Views.renderVatPanel(selectedMonth);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  function renderCategoryOptions(includeEmptyOption) {
    const opts = cachedCategories
      .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
      .join('');
    return includeEmptyOption
      ? `<option value="">ללא קטגוריה (כללי)</option>${opts}`
      : `<option value="" disabled selected>בחר קטגוריה...</option>${opts}`;
  }

  function renderIncomeCategoryOptions() {
    const opts = cachedIncomeCategories
      .map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`)
      .join('');
    return `<option value="">ללא קטגוריה</option>${opts}`;
  }

  function renderPendingDeleteBox() {
    if (!pendingDeleteCategory) return '';
    const { id, name, transaction_count } = pendingDeleteCategory;
    const otherCats = cachedCategories.filter((c) => String(c.id) !== String(id));

    if (otherCats.length === 0) {
      return `
        <div class="mt-3 p-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-xs space-y-2">
          <p class="font-medium">
            לקטגוריה "${escapeHtml(name)}" משויכות ${transaction_count} תנועות.
            לא ניתן למחוק את הקטגוריה היחידה — הוסף קטגוריה חדשה קודם כדי להעביר אליה את התנועות.
          </p>
          <button type="button" id="cancel-del-cat-btn"
            class="px-3 py-1.5 bg-white border border-amber-300 text-amber-800 rounded-lg font-medium hover:bg-amber-100">
            סגור
          </button>
        </div>
      `;
    }

    return `
      <div class="mt-3 p-3 rounded-xl border border-amber-200 bg-amber-50 text-slate-800 text-xs space-y-2">
        <p class="font-medium text-amber-900">
          לקטגוריה "${escapeHtml(name)}" משויכות ${transaction_count} תנועות. בחר קטגוריה להעברתן לפני המחיקה:
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <select id="reassign-cat-select"
            class="flex-1 min-w-[160px] px-3 py-1.5 border border-amber-300 rounded-lg bg-white text-xs focus:outline-none">
            ${otherCats.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
          </select>
          <button type="button" id="confirm-del-cat-btn"
            class="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-medium">
            העבר ומחק קטגוריה
          </button>
          <button type="button" id="cancel-del-cat-btn"
            class="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg font-medium">
            ביטול
          </button>
        </div>
      </div>
    `;
  }

  function renderDashboardContent(data) {
    const todayStr = new Date().toISOString().slice(0, 10);

    if (pendingDeleteCategory && !cachedCategories.some((c) => String(c.id) === String(pendingDeleteCategory.id))) {
      pendingDeleteCategory = null;
    }

    // 1. כרטיסי סיכום חודשי
    document.getElementById('tx-summary-cards').innerHTML = `
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div class="text-xs text-slate-500 mb-1">סה"כ הכנסות (${selectedMonth})</div>
        <div class="text-2xl font-bold text-emerald-600">${formatMoney(data.summary.total_income)}</div>
      </div>
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div class="text-xs text-slate-500 mb-1">סה"כ הוצאות (${selectedMonth})</div>
        <div class="text-2xl font-bold text-rose-600">${formatMoney(data.summary.total_expenses)}</div>
      </div>
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div class="text-xs text-slate-500 mb-1">יתרה חודשית</div>
        <div class="text-2xl font-bold ${data.summary.balance >= 0 ? 'text-slate-800' : 'text-rose-600'}">
          ${formatMoney(data.summary.balance)}
        </div>
      </div>
    `;

    // 2. טופס הוספת הוצאה / הכנסה (US-1 & US-2)
    const isExpense = activeFormTab === 'expense';
    document.getElementById('tx-form-container').innerHTML = `
      <div class="flex gap-2 mb-4 bg-slate-100 p-1 rounded-xl">
        <button type="button" id="tab-expense"
          class="flex-1 py-2 rounded-lg text-sm font-semibold transition ${isExpense ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'}">
          ➖ הוספת הוצאה
        </button>
        <button type="button" id="tab-income"
          class="flex-1 py-2 rounded-lg text-sm font-semibold transition ${!isExpense ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'}">
          ➕ הוספת הכנסה
        </button>
      </div>

      <form id="tx-create-form" class="space-y-3" novalidate>
        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">סכום (₪) *</label>
          <input type="number" step="0.01" min="0.01" id="tx-amount" placeholder="0.00"
            class="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-emerald-500">
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">תאריך *</label>
          <input type="date" id="tx-date" value="${todayStr}"
            class="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-emerald-500">
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">
            קטגוריה ${isExpense ? '*' : '(אופציונלי)'}
          </label>
          <select id="tx-category"
            class="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:border-emerald-500">
            ${isExpense ? renderCategoryOptions(false) : renderIncomeCategoryOptions()}
          </select>
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">הערה</label>
          <input type="text" id="tx-note" placeholder="לדוגמה: קניות לשבת / משכורת"
            class="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-emerald-500">
        </div>

        <div id="tx-vat-fields"></div>

        <button type="submit"
          class="w-full py-2.5 rounded-xl text-white font-semibold text-sm transition ${isExpense ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'}">
          ${isExpense ? 'שמור הוצאה' : 'שמור הכנסה'}
        </button>
      </form>
    `;

    if (window.Views.mountVatFields) window.Views.mountVatFields({ isExpense });

    document.getElementById('tab-expense').onclick = () => {
      activeFormTab = 'expense';
      renderDashboardContent(data);
    };
    document.getElementById('tab-income').onclick = () => {
      activeFormTab = 'income';
      renderDashboardContent(data);
    };

    document.getElementById('tx-create-form').onsubmit = async (e) => {
      e.preventDefault();
      const amount = Number(document.getElementById('tx-amount').value);
      const transaction_date = document.getElementById('tx-date').value;
      const rawCategory = document.getElementById('tx-category').value || null;
      const category_id = activeFormTab === 'expense' ? rawCategory : null;
      const income_category = activeFormTab === 'income' ? rawCategory : null;
      const note = document.getElementById('tx-note').value;

      if (!Number.isFinite(amount) || amount <= 0) {
        return showToast('יש להזין סכום חיובי גדול מ-0', true);
      }
      if (!transaction_date) {
        return showToast('יש לבחור תאריך', true);
      }
      if (activeFormTab === 'expense' && !category_id) {
        return showToast('יש לבחור קטגוריה עבור הוצאה', true);
      }

      const vatPayload = window.Views.getVatPayload ? window.Views.getVatPayload() : {};
      const vatError = window.Views.validateVatPayload ? window.Views.validateVatPayload(vatPayload) : '';
      if (vatError) return showToast(vatError, true);

      try {
        await apiFetch('/transactions', {
          method: 'POST',
          body: JSON.stringify({
            type: activeFormTab,
            amount,
            transaction_date,
            category_id,
            income_category,
            note,
            ...vatPayload
          })
        });
        showToast(activeFormTab === 'expense' ? 'ההוצאה נשמרה ונוספה לניצול התקציב' : 'ההכנסה נשמרה בהצלחה');
        selectedMonth = transaction_date.slice(0, 7);
        document.getElementById('tx-month-picker').value = selectedMonth;
        await refreshTransactionsDashboard();
      } catch (err) {
        showToast(err.message, true);
      }
    };

    // 3. ניהול קטגוריות + הגדרת תקרת תקציב חודשית (US-3 & US-4)
    document.getElementById('tx-budget-panel').innerHTML = `
      <div class="mb-5 pb-5 border-b border-slate-200">
        <h4 class="font-bold text-slate-800 text-sm mb-2">ניהול קטגוריות הוצאה</h4>
        <form id="cat-add-form" class="flex gap-2 mb-3">
          <input type="text" id="new-cat-name" placeholder="שם קטגוריה חדשה..."
            class="flex-1 px-3 py-2 border border-slate-300 rounded-xl text-sm">
          <button type="submit" class="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-sm font-medium">
            הוסף
          </button>
        </form>
        <div class="flex flex-wrap gap-2">
          ${cachedCategories
            .map(
              (c) => `
            <span class="inline-flex items-center gap-1.5 bg-slate-100 text-slate-700 px-3 py-1 rounded-lg text-xs font-medium">
              ${escapeHtml(c.name)}
              <button type="button" data-del-cat="${c.id}" class="text-slate-400 hover:text-rose-600 font-bold" title="מחק קטגוריה">×</button>
            </span>`
            )
            .join('')}
        </div>
        ${renderPendingDeleteBox()}
      </div>

      <div>
        <h4 class="font-bold text-slate-800 text-sm mb-2">הגדרת תקרת תקציב חודשית (${selectedMonth})</h4>
        <form id="budget-set-form" class="flex gap-2 mb-4">
          <select id="budget-cat-id" class="flex-1 px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white">
            ${renderCategoryOptions(false)}
          </select>
          <input type="number" step="0.01" min="1" id="budget-limit-amount" placeholder="תקרה (₪)"
            class="w-32 px-3 py-2 border border-slate-300 rounded-xl text-sm">
          <button type="submit" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-medium">
            עדכן תקרה
          </button>
        </form>

        <div class="space-y-3">
          ${(data.category_summary || [])
            .map((item) => {
              const pct = item.utilization_percent !== null ? Math.min(item.utilization_percent, 100) : 0;
              const barColor = item.is_exceeded ? 'bg-rose-500' : 'bg-emerald-500';
              return `
                <div class="p-3 rounded-xl border ${item.is_exceeded ? 'border-rose-200 bg-rose-50/40' : 'border-slate-200 bg-slate-50/50'}">
                  <div class="flex justify-between text-xs font-medium mb-1">
                    <span class="text-slate-800">${escapeHtml(item.category_name)}</span>
                    <span class="${item.is_exceeded ? 'text-rose-600 font-bold' : 'text-slate-600'}">
                      ${formatMoney(item.spent_amount)} / ${item.limit_amount !== null ? formatMoney(item.limit_amount) : 'ללא תקרה'}
                      ${item.utilization_percent !== null ? ` (${item.utilization_percent}%)` : ''}
                    </span>
                  </div>
                  ${
                    item.limit_amount !== null
                      ? `<div class="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                           <div class="${barColor} h-full transition-all" style="width: ${pct}%"></div>
                         </div>`
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    document.getElementById('cat-add-form').onsubmit = async (e) => {
      e.preventDefault();
      const name = document.getElementById('new-cat-name').value.trim();
      if (!name) return showToast('יש להזין שם קטגוריה', true);
      try {
        await apiFetch('/transactions/categories', {
          method: 'POST',
          body: JSON.stringify({ name })
        });
        showToast('הקטגוריה נוספה בהצלחה');
        await refreshTransactionsDashboard();
      } catch (err) {
        showToast(err.message, true);
      }
    };

    document.querySelectorAll('[data-del-cat]').forEach((btn) => {
      btn.onclick = async () => {
        const catId = btn.dataset.delCat;
        try {
          const usage = await apiFetch(`/transactions/categories/${catId}/usage`);
          if (usage.transaction_count === 0) {
            await apiFetch(`/transactions/categories/${catId}`, { method: 'DELETE' });
            if (pendingDeleteCategory && String(pendingDeleteCategory.id) === String(catId)) {
              pendingDeleteCategory = null;
            }
            showToast('הקטגוריה נמחקה');
            await refreshTransactionsDashboard();
            return;
          }

          pendingDeleteCategory = {
            id: catId,
            name: usage.category?.name || '',
            transaction_count: usage.transaction_count
          };
          renderDashboardContent(data);
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });

    const cancelDelBtn = document.getElementById('cancel-del-cat-btn');
    if (cancelDelBtn) {
      cancelDelBtn.onclick = () => {
        pendingDeleteCategory = null;
        renderDashboardContent(data);
      };
    }

    const confirmDelBtn = document.getElementById('confirm-del-cat-btn');
    if (confirmDelBtn) {
      confirmDelBtn.onclick = async () => {
        const targetId = document.getElementById('reassign-cat-select').value;
        if (!targetId) return showToast('יש לבחור קטגוריית יעד להעברת התנועות', true);
        try {
          const res = await apiFetch(
            `/transactions/categories/${pendingDeleteCategory.id}?reassign_to=${encodeURIComponent(targetId)}`,
            {
              method: 'DELETE',
              body: JSON.stringify({ reassign_to_category_id: targetId })
            }
          );
          pendingDeleteCategory = null;
          showToast(`הועברו ${res.moved_transactions} תנועות והקטגוריה נמחקה בהצלחה`);
          await refreshTransactionsDashboard();
        } catch (err) {
          showToast(err.message, true);
        }
      };
    }

    document.getElementById('budget-set-form').onsubmit = async (e) => {
      e.preventDefault();
      const category_id = document.getElementById('budget-cat-id').value;
      const limit_amount = Number(document.getElementById('budget-limit-amount').value);
      if (!category_id) return showToast('יש לבחור קטגוריה', true);
      if (!Number.isFinite(limit_amount) || limit_amount <= 0) {
        return showToast('תקרת התקציב חייבת להיות חיובית', true);
      }
      try {
        await apiFetch('/transactions/budgets', {
          method: 'POST',
          body: JSON.stringify({ category_id, month: selectedMonth, limit_amount })
        });
        showToast('תקרת התקציב החודשית עודכנה');
        await refreshTransactionsDashboard();
      } catch (err) {
        showToast(err.message, true);
      }
    };

    // 4. רשימת תנועות לחודש הנבחר
    const rows = data.transactions || [];
    document.getElementById('tx-list-container').innerHTML =
      rows.length === 0
        ? `<p class="text-sm text-slate-500 text-center py-6">אין תנועות רשומות בחודש ${selectedMonth}.</p>`
        : `
          <div class="overflow-x-auto">
            <table class="w-full text-sm text-right">
              <thead class="text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th class="py-2.5 px-3">תאריך</th>
                  <th class="py-2.5 px-3">סוג</th>
                  <th class="py-2.5 px-3">קטגוריה</th>
                  <th class="py-2.5 px-3">הערה</th>
                  <th class="py-2.5 px-3">סכום</th>
                  <th class="py-2.5 px-3"></th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${rows
                  .map(
                    (tx) => `
                  <tr class="hover:bg-slate-50">
                    <td class="py-2.5 px-3 text-slate-600">${escapeHtml(tx.transaction_date)}</td>
                    <td class="py-2.5 px-3">
                      <span class="px-2 py-0.5 rounded-md text-xs font-medium ${
                        tx.type === 'income' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                      }">
                        ${tx.type === 'income' ? 'הכנסה' : 'הוצאה'}
                      </span>
                      ${window.Views.vatBadge ? window.Views.vatBadge(tx) : ''}
                    </td>
                    <td class="py-2.5 px-3 font-medium text-slate-700">${escapeHtml(tx.category_name)}</td>
                    <td class="py-2.5 px-3 text-slate-500">${escapeHtml(tx.note || '-')}${
                      tx.receipt_id ? ` <span title="נוצר מקבלה: ${escapeHtml(tx.receipt_name || '')}" class="text-xs">🧾</span>` : ''
                    }</td>
                    <td class="py-2.5 px-3 font-bold ${tx.type === 'income' ? 'text-emerald-600' : 'text-rose-600'}">
                      ${tx.type === 'income' ? '+' : '-'}${formatMoney(tx.amount)}
                    </td>
                    <td class="py-2.5 px-3 text-left">
                      <button type="button" data-del-tx="${tx.id}" class="text-xs text-slate-400 hover:text-rose-600">מחק</button>
                    </td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `;

    document.querySelectorAll('[data-del-tx]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          await apiFetch(`/transactions/${btn.dataset.delTx}`, { method: 'DELETE' });
          showToast('התנועה נמחקה');
          await refreshTransactionsDashboard();
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });
  }

  window.Views.renderTransactions = async function () {
    const container = document.getElementById('app-content');
    container.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h3 class="text-lg font-bold text-slate-800">ניהול הכנסות, הוצאות ותקרות תקציב</h3>
          <p class="text-xs text-slate-500">מעקב חודשי בזמן אמת לפי קטגוריות</p>
        </div>
        <div class="flex items-center gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200">
          <label for="tx-month-picker" class="text-xs font-medium text-slate-600">חודש תצוגה:</label>
          <input type="month" id="tx-month-picker" value="${selectedMonth}" class="text-sm font-semibold text-slate-800 focus:outline-none">
        </div>
      </div>

      <div id="tx-feedback" class="hidden"></div>
      <div id="tx-summary-cards" class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6"></div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
        <div id="tx-form-container" class="lg:col-span-5 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm"></div>
        <div id="tx-budget-panel" class="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm"></div>
      </div>

      <div id="tx-vat-panel" class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm mb-6"></div>

      <div class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <h4 class="font-bold text-slate-800 text-base mb-3">רשימת תנועות בחודש הנבחר</h4>
        <div id="tx-list-container">טוען נתונים...</div>
      </div>
    `;

    document.getElementById('tx-month-picker').onchange = async (e) => {
      if (e.target.value) {
        selectedMonth = e.target.value;
        await refreshTransactionsDashboard();
      }
    };

    await refreshTransactionsDashboard();
  };
})();