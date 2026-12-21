window.Views = window.Views || {};

(function () {
  const TABLE_PAGE_SIZE = 100;

  let selectedMonth = new Date().toISOString().slice(0, 7);
  let activeFormTab = 'expense'; // 'expense' | 'income'
  let cachedCategories = [];
  let cachedIncomeCategories = [];
  let cachedCategoryBudgets = new Map();
  let currentDashboardData = null;
  let txById = new Map();
  let pendingDeleteCategory = null; // { id, name, transaction_count }
  let pendingDeleteTx = null; // אובייקט תנועה הממתינה לאישור מחיקה
  let editingTx = null; // תנועה שנפתחה לעריכה
  let formDraft = null; // שומר סכום/תאריך/הערה כשמחליפים טאב באמצע עריכה
  let visibleTxLimit = TABLE_PAGE_SIZE;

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

  function showToast(message, variant = false) {
    const box = document.getElementById('tx-feedback');
    if (!box) return;
    const tone = variant === true ? 'error' : variant === false ? 'success' : variant;
    const toneClasses =
      tone === 'error'
        ? 'bg-rose-50 text-rose-700 border-rose-200'
        : tone === 'warning'
          ? 'bg-orange-50 text-orange-800 border-orange-300'
          : 'bg-emerald-50 text-emerald-700 border-emerald-200';
    box.textContent = message;
    box.className = `sticky top-3 z-30 mb-4 px-4 py-3 rounded-xl text-sm font-medium border shadow-sm ${toneClasses}`;
    box.classList.remove('hidden');
  }

  function formatAlertToast(baseMessage, alert) {
    if (!alert) return { message: baseMessage, tone: 'success' };
    if (alert.type === 'exceeded_100') {
      const msg =
        alert.action === 'updated'
          ? `${baseMessage}. התראת החריגה ב-"${alert.category_name}" עודכנה: חריגה של ${formatMoney(alert.exceeded_amount)}.`
          : `${baseMessage}. התראת חריגה! ב-"${alert.category_name}" חרגת ב-${formatMoney(alert.exceeded_amount)} מהתקרה.`;
      return { message: msg, tone: 'error' };
    }
    if (alert.type === 'approaching_80' && alert.action === 'created') {
      return {
        message: `${baseMessage}. שימו לב: הגעת ל-${alert.utilization_percent}% מתקרת "${alert.category_name}" (נותרו ${formatMoney(Math.max(alert.remaining_amount, 0))}).`,
        tone: 'warning'
      };
    }
    return { message: baseMessage, tone: 'success' };
  }

  async function refreshTransactionsDashboard() {
    try {
      const data = await apiFetch(`/transactions?month=${selectedMonth}`);
      cachedCategories = data.categories || [];
      cachedIncomeCategories = data.income_categories || [];
      cachedCategoryBudgets = new Map(
        (data.category_summary || [])
          .filter((item) => item.limit_amount !== null && item.limit_amount !== undefined)
          .map((item) => [String(item.category_id), item.limit_amount])
      );
      currentDashboardData = data;
      if (window.Views.loadVatSettings) await window.Views.loadVatSettings();
      renderDashboardContent(data);
      if (window.Views.renderVatPanel) await window.Views.renderVatPanel(selectedMonth);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  function renderCategoryOptions(includeEmptyOption, selectedValue = '') {
    const opts = cachedCategories
      .map(
        (c) =>
          `<option value="${escapeHtml(c.id)}" ${String(c.id) === String(selectedValue) ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
      )
      .join('');
    return includeEmptyOption
      ? `<option value="" ${!selectedValue ? 'selected' : ''}>ללא קטגוריה (כללי)</option>${opts}`
      : `<option value="" disabled ${!selectedValue ? 'selected' : ''}>בחר קטגוריה...</option>${opts}`;
  }

  function renderIncomeCategoryOptions(selectedValue = '') {
    const opts = cachedIncomeCategories
      .map(
        (name) =>
          `<option value="${escapeHtml(name)}" ${name === selectedValue ? 'selected' : ''}>${escapeHtml(name)}</option>`
      )
      .join('');
    return `<option value="" ${!selectedValue ? 'selected' : ''}>ללא קטגוריה</option>${opts}`;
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
            ${otherCats.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('')}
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

  function closeDeleteTxModal() {
    pendingDeleteTx = null;
    const modal = document.getElementById('tx-delete-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
  }

  function openDeleteTxModal(tx) {
    pendingDeleteTx = tx;
    const modal = document.getElementById('tx-delete-modal');
    const details = document.getElementById('tx-delete-modal-details');
    const confirmBtn = document.getElementById('tx-delete-confirm-btn');
    if (!modal || !details || !confirmBtn) return;

    const isIncome = tx.type === 'income';
    const receiptNote = tx.receipt_id
      ? `<div class="mt-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs">
           שימו לב: תנועה זו נוצרה מקבלה (${escapeHtml(tx.receipt_name || tx.receipt_id)}). המחיקה תנתק את השיוך אליה.
         </div>`
      : '';

    details.innerHTML = `
      <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
        <div class="flex justify-between gap-2">
          <span class="text-slate-500">סוג וקטגוריה:</span>
          <span class="font-semibold text-slate-800">${isIncome ? 'הכנסה' : 'הוצאה'} — ${escapeHtml(tx.category_name)}</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-500">תאריך:</span>
          <span class="font-medium text-slate-700">${escapeHtml(tx.transaction_date)}</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-500">סכום:</span>
          <span class="font-bold ${isIncome ? 'text-emerald-600' : 'text-rose-600'}">
            ${isIncome ? '+' : '-'}${formatMoney(tx.amount)}
          </span>
        </div>
        ${
          tx.note
            ? `<div class="flex justify-between gap-2">
                 <span class="text-slate-500">הערה:</span>
                 <span class="text-slate-700">${escapeHtml(tx.note)}</span>
               </div>`
            : ''
        }
      </div>
      ${receiptNote}
    `;

    confirmBtn.disabled = false;
    confirmBtn.textContent = 'אשר ומחק תנועה';
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function captureCurrentDraft() {
    const amountEl = document.getElementById('tx-amount');
    const dateEl = document.getElementById('tx-date');
    const noteEl = document.getElementById('tx-note');
    if (!amountEl || !dateEl || !noteEl) return;
    formDraft = {
      amount: amountEl.value,
      transaction_date: dateEl.value,
      note: noteEl.value
    };
  }

  function renderTransactionRowsHtml(rows) {
    return rows
      .map((tx) => {
        const isIncome = tx.type === 'income';
        return `
          <tr class="hover:bg-slate-50">
            <td class="py-2.5 px-3 text-slate-600 whitespace-nowrap">${escapeHtml(tx.transaction_date)}</td>
            <td class="py-2.5 px-3 whitespace-nowrap">
              <span class="px-2 py-0.5 rounded-md text-xs font-medium ${
                isIncome ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
              }">
                ${isIncome ? 'הכנסה' : 'הוצאה'}
              </span>
              ${window.Views.vatBadge ? window.Views.vatBadge(tx) : ''}
            </td>
            <td class="py-2.5 px-3 font-medium text-slate-700">${escapeHtml(tx.category_name)}</td>
            <td class="py-2.5 px-3 text-slate-500">${escapeHtml(tx.note || '-')}${
              tx.receipt_id
                ? ` <span title="נוצר מקבלה: ${escapeHtml(tx.receipt_name || '')}" class="text-xs">🧾</span>`
                : ''
            }</td>
            <td class="py-2.5 px-3 font-bold whitespace-nowrap ${isIncome ? 'text-emerald-600' : 'text-rose-600'}">
              ${isIncome ? '+' : '-'}${formatMoney(tx.amount)}
            </td>
            <td class="py-2.5 px-3 text-left whitespace-nowrap space-x-2 space-x-reverse">
              <button type="button" data-edit-tx="${escapeHtml(tx.id)}"
                class="text-xs text-indigo-600 hover:text-indigo-800 font-medium">
                ערוך
              </button>
              <button type="button" data-del-tx="${escapeHtml(tx.id)}"
                class="text-xs text-slate-400 hover:text-rose-600">
                מחק
              </button>
            </td>
          </tr>`;
      })
      .join('');
  }

  function renderTransactionsTable(rows) {
    const listContainer = document.getElementById('tx-list-container');
    if (!listContainer) return;

    if (rows.length === 0) {
      listContainer.innerHTML = `<p class="text-sm text-slate-500 text-center py-6">אין תנועות רשומות בחודש ${selectedMonth}.</p>`;
      return;
    }

    const shownRows = rows.slice(0, visibleTxLimit);
    const remainingCount = rows.length - shownRows.length;

    listContainer.innerHTML = `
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
            ${renderTransactionRowsHtml(shownRows)}
          </tbody>
        </table>
      </div>
      ${
        rows.length > TABLE_PAGE_SIZE
          ? `<div class="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 border-t border-slate-100 pt-3">
               <span>מוצגות ${shownRows.length.toLocaleString('he-IL')} מתוך ${rows.length.toLocaleString('he-IL')} תנועות</span>
               ${
                 remainingCount > 0
                   ? `<div class="flex items-center gap-2">
                        <button type="button" id="tx-load-more-btn"
                          class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium">
                          טען עוד ${Math.min(TABLE_PAGE_SIZE, remainingCount)}
                        </button>
                        <button type="button" id="tx-show-all-btn"
                          class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium">
                          הצג הכל
                        </button>
                      </div>`
                   : ''
               }
             </div>`
          : ''
      }
    `;
  }

  function renderDashboardContent(data) {
    const todayStr = new Date().toISOString().slice(0, 10);

    if (pendingDeleteCategory && !cachedCategories.some((c) => String(c.id) === String(pendingDeleteCategory.id))) {
      pendingDeleteCategory = null;
    }

    const rows = data.transactions || [];
    txById = new Map(rows.map((tx) => [String(tx.id), tx]));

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

    // 2. טופס הוספה / עריכת הוצאה או הכנסה (US-1, US-2, US-183)
    const isExpense = activeFormTab === 'expense';
    const isEditing = Boolean(editingTx);
    const amountVal = formDraft ? formDraft.amount : isEditing ? editingTx.amount : '';
    const dateVal = formDraft
      ? formDraft.transaction_date
      : isEditing
        ? editingTx.transaction_date
        : todayStr;
    const noteVal = formDraft ? formDraft.note : isEditing ? editingTx.note || '' : '';
    const selectedCat =
      editingTx && editingTx.type === activeFormTab
        ? isExpense
          ? editingTx.category_id || ''
          : editingTx.income_category || ''
        : '';

    const editHasVat =
      isEditing && editingTx.vat_rate !== null && editingTx.vat_rate !== undefined;

    document.getElementById('tx-form-container').innerHTML = `
      ${
        isEditing
          ? `
        <div class="mb-3 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-800 text-xs space-y-1">
          <div class="flex items-center justify-between gap-2 font-medium">
            <span>מצב עריכת תנועה קיימת</span>
            <button type="button" id="cancel-edit-tx-btn"
              class="px-2.5 py-1 bg-white border border-indigo-200 rounded-lg hover:bg-indigo-100">
              ביטול עריכה
            </button>
          </div>
          ${
            editHasVat
              ? `<p class="text-[11px] text-amber-800">
                   לתנועה זו מוגדר מע"מ (${escapeHtml(editingTx.vat_rate)}%). ודאו ששדות המע"מ מטה מוגדרים לפני השמירה.
                 </p>`
              : ''
          }
        </div>`
          : ''
      }
      <div class="flex gap-2 mb-4 bg-slate-100 p-1 rounded-xl">
        <button type="button" id="tab-expense"
          class="flex-1 py-2 rounded-lg text-sm font-semibold transition ${isExpense ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'}">
          ➖ ${isEditing ? 'הוצאה' : 'הוספת הוצאה'}
        </button>
        <button type="button" id="tab-income"
          class="flex-1 py-2 rounded-lg text-sm font-semibold transition ${!isExpense ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'}">
          ➕ ${isEditing ? 'הכנסה' : 'הוספת הכנסה'}
        </button>
      </div>

      <form id="tx-create-form" class="space-y-3" novalidate>
        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">סכום (₪) *</label>
          <input type="number" step="0.01" min="0.01" id="tx-amount" placeholder="0.00"
            value="${escapeHtml(amountVal)}"
            class="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-emerald-500">
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">תאריך *</label>
          <input type="date" id="tx-date" value="${escapeHtml(dateVal)}"
            class="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-emerald-500">
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">
            קטגוריה ${isExpense ? '*' : '(אופציונלי)'}
          </label>
          <select id="tx-category"
            class="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:border-emerald-500">
            ${isExpense ? renderCategoryOptions(false, selectedCat) : renderIncomeCategoryOptions(selectedCat)}
          </select>
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">הערה</label>
          <input type="text" id="tx-note" placeholder="לדוגמה: קניות לשבת / משכורת"
            value="${escapeHtml(noteVal)}"
            class="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-emerald-500">
        </div>

        <div id="tx-vat-fields"></div>

        <button type="submit"
          class="w-full py-2.5 rounded-xl text-white font-semibold text-sm transition ${isExpense ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'}">
          ${isEditing ? (isExpense ? 'עדכן הוצאה' : 'עדכן הכנסה') : isExpense ? 'שמור הוצאה' : 'שמור הכנסה'}
        </button>
      </form>
    `;

    if (window.Views.mountVatFields) window.Views.mountVatFields({ isExpense });

    const cancelEditBtn = document.getElementById('cancel-edit-tx-btn');
    if (cancelEditBtn) {
      cancelEditBtn.onclick = () => {
        editingTx = null;
        formDraft = null;
        renderDashboardContent(data);
      };
    }

    document.getElementById('tab-expense').onclick = () => {
      if (activeFormTab === 'expense') return;
      captureCurrentDraft();
      activeFormTab = 'expense';
      renderDashboardContent(data);
    };
    document.getElementById('tab-income').onclick = () => {
      if (activeFormTab === 'income') return;
      captureCurrentDraft();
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
        const payload = {
          type: activeFormTab,
          amount,
          transaction_date,
          category_id,
          income_category,
          note,
          ...vatPayload
        };

        let result;
        let baseMessage;
        if (editingTx) {
          result = await apiFetch(`/transactions/${editingTx.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload)
          });
          editingTx = null;
          baseMessage = 'התנועה עודכנה בהצלחה';
        } else {
          result = await apiFetch('/transactions', {
            method: 'POST',
            body: JSON.stringify(payload)
          });
          baseMessage =
            activeFormTab === 'expense' ? 'ההוצאה נשמרה ונוספה לניצול התקציב' : 'ההכנסה נשמרה בהצלחה';
        }

        formDraft = null;
        const feedback = formatAlertToast(baseMessage, result.budget_alert);
        showToast(feedback.message, feedback.tone);

        const targetMonth = transaction_date.slice(0, 7);
        if (targetMonth !== selectedMonth) {
          selectedMonth = targetMonth;
          visibleTxLimit = TABLE_PAGE_SIZE;
          document.getElementById('tx-month-picker').value = selectedMonth;
        }
        await refreshTransactionsDashboard();
      } catch (err) {
        showToast(err.message, true);
      }
    };

    // 3. ניהול קטגוריות + הגדרת תקרת תקציב + התראות 80%/חריגה (US-3, US-4, US-204, US-215, US-220)
    const categorySummary = data.category_summary || [];
    const budgetAlerts = Array.isArray(data.budget_alerts) ? data.budget_alerts : [];

    const budgetAlertsHtml =
      budgetAlerts.length > 0
        ? `
          <div id="budget-alerts-container" class="space-y-2 mb-4">
            ${budgetAlerts
              .map((alert) => {
                const isExceeded = alert.type === 'exceeded_100';
                return `
                  <div data-alert-key="${escapeHtml(alert.dedup_key)}"
                    class="px-3 py-2.5 rounded-xl border text-xs font-medium flex items-start gap-2 ${
                      isExceeded
                        ? 'border-rose-300 bg-rose-50 text-rose-800'
                        : 'border-orange-300 bg-orange-50 text-orange-800'
                    }">
                    <span class="shrink-0">${isExceeded ? '🚨' : '⚠️'}</span>
                    <span>${escapeHtml(alert.message)}</span>
                  </div>`;
              })
              .join('')}
          </div>
        `
        : '';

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
              <button type="button" data-del-cat="${escapeHtml(c.id)}" class="text-slate-400 hover:text-rose-600 font-bold" title="מחק קטגוריה">×</button>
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

        ${budgetAlertsHtml}

        <div class="space-y-3">
          ${categorySummary
            .map((item) => {
              const hasLimit = item.limit_amount !== null && item.limit_amount !== undefined;
              const pct = item.utilization_percent !== null ? Math.min(item.utilization_percent, 100) : 0;
              const isExceeded = Boolean(item.is_exceeded);
              const isApproaching = Boolean(item.is_approaching);

              const cardClass = isExceeded
                ? 'border-rose-300 bg-rose-50/50'
                : isApproaching
                  ? 'border-orange-300 bg-orange-50/50'
                  : 'border-slate-200 bg-slate-50/50';
              const barColor = isExceeded
                ? 'bg-rose-500'
                : isApproaching
                  ? 'bg-orange-500'
                  : 'bg-emerald-500';
              const valueClass = isExceeded
                ? 'text-rose-600 font-bold'
                : isApproaching
                  ? 'text-orange-700 font-bold'
                  : hasLimit
                    ? 'text-emerald-700 font-semibold'
                    : 'text-slate-600';
              const badgeHtml = isExceeded
                ? `<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-100 text-rose-700">חריגה מהתקרה</span>`
                : isApproaching
                  ? `<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-orange-100 text-orange-800">ניצול גבוה (80%+)</span>`
                  : hasLimit
                    ? `<span class="px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-100 text-emerald-700">תקין</span>`
                    : '';
              const statusText = !hasLimit
                ? ''
                : isExceeded
                  ? `חריגה של ${formatMoney(item.exceeded_amount ?? Math.abs(item.remaining_amount))}`
                  : `נותרו ${formatMoney(Math.max(item.remaining_amount, 0))}`;

              return `
                <div class="p-3 rounded-xl border ${cardClass}">
                  <div class="flex flex-wrap items-center justify-between gap-2 text-xs font-medium mb-1">
                    <span class="flex items-center gap-2 text-slate-800">
                      ${escapeHtml(item.category_name)}
                      ${badgeHtml}
                    </span>
                    <span class="${valueClass}">
                      ${formatMoney(item.spent_amount)} / ${hasLimit ? formatMoney(item.limit_amount) : 'ללא תקרה'}
                      ${item.utilization_percent !== null ? ` (${item.utilization_percent}%)` : ''}
                    </span>
                  </div>
                  ${
                    hasLimit
                      ? `<div class="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden mb-1">
                           <div class="${barColor} h-full transition-all" style="width: ${pct}%"></div>
                         </div>
                         <div class="text-[11px] ${
                           isExceeded
                             ? 'text-rose-600 font-medium'
                             : isApproaching
                               ? 'text-orange-700 font-medium'
                               : 'text-emerald-700'
                         }">
                           ${statusText}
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

    const budgetCatSelect = document.getElementById('budget-cat-id');
    if (budgetCatSelect) {
      budgetCatSelect.onchange = () => {
        const limitInput = document.getElementById('budget-limit-amount');
        const existingLimit = cachedCategoryBudgets.get(String(budgetCatSelect.value));
        if (limitInput) {
          limitInput.value = existingLimit !== undefined ? existingLimit : '';
        }
      };
    }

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

    // 4. רשימת תנועות לחודש הנבחר (תומכת ב-5,000+ תנועות)
    renderTransactionsTable(rows);
  }

  // מאזין מקלדת יחיד לסגירת דיאלוג מחיקה בלחיצה על Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pendingDeleteTx) {
      closeDeleteTxModal();
    }
  });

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

      <!-- דיאלוג אישור מחיקת תנועה (US 183) -->
      <div id="tx-delete-modal"
        class="hidden fixed inset-0 z-50 items-center justify-center bg-slate-900/50 p-4"
        role="dialog" aria-modal="true" aria-labelledby="tx-delete-modal-title">
        <div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl border border-slate-200 space-y-4">
          <div>
            <h4 id="tx-delete-modal-title" class="text-base font-bold text-slate-800">אישור מחיקת תנועה</h4>
            <p class="text-xs text-slate-500 mt-1">
              האם למחוק את התנועה הבאה? פעולה זו תעדכן מיד את כל הסיכומים והתקציבים.
            </p>
          </div>
          <div id="tx-delete-modal-details"></div>
          <div class="flex items-center justify-end gap-2 pt-2">
            <button type="button" id="tx-delete-cancel-btn"
              class="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium">
              ביטול
            </button>
            <button type="button" id="tx-delete-confirm-btn"
              class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold disabled:opacity-60">
              אשר ומחק תנועה
            </button>
          </div>
        </div>
      </div>
    `;

    // Event Delegation יחיד לכל כפתורי הטבלה (ביצועים אופטימליים ב-5,000+ שורות)
    document.getElementById('tx-list-container').onclick = (e) => {
      const editBtn = e.target.closest('[data-edit-tx]');
      if (editBtn) {
        const found = txById.get(String(editBtn.dataset.editTx));
        if (!found || !currentDashboardData) return;
        editingTx = found;
        formDraft = null;
        activeFormTab = found.type;
        renderDashboardContent(currentDashboardData);
        const formBox = document.getElementById('tx-form-container');
        if (formBox) formBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }

      const delBtn = e.target.closest('[data-del-tx]');
      if (delBtn) {
        const found = txById.get(String(delBtn.dataset.delTx));
        if (!found) return;
        openDeleteTxModal(found);
        return;
      }

      if (e.target.closest('#tx-load-more-btn') && currentDashboardData) {
        visibleTxLimit += TABLE_PAGE_SIZE;
        renderTransactionsTable(currentDashboardData.transactions || []);
        return;
      }

      if (e.target.closest('#tx-show-all-btn') && currentDashboardData) {
        visibleTxLimit = (currentDashboardData.transactions || []).length;
        renderTransactionsTable(currentDashboardData.transactions || []);
      }
    };

    const modal = document.getElementById('tx-delete-modal');
    modal.onclick = (e) => {
      if (e.target === modal) closeDeleteTxModal();
    };
    document.getElementById('tx-delete-cancel-btn').onclick = () => closeDeleteTxModal();
    document.getElementById('tx-delete-confirm-btn').onclick = async () => {
      if (!pendingDeleteTx) return;
      const confirmBtn = document.getElementById('tx-delete-confirm-btn');
      const targetId = pendingDeleteTx.id;
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'מוחק...';

      try {
        await apiFetch(`/transactions/${targetId}`, { method: 'DELETE' });
        if (editingTx && String(editingTx.id) === String(targetId)) {
          editingTx = null;
          formDraft = null;
        }
        closeDeleteTxModal();
        showToast('התנועה נמחקה והסיכומים עודכנו');
        await refreshTransactionsDashboard();
      } catch (err) {
        closeDeleteTxModal();
        showToast(err.message, true);
      }
    };

    document.getElementById('tx-month-picker').onchange = async (e) => {
      if (e.target.value) {
        selectedMonth = e.target.value;
        editingTx = null;
        formDraft = null;
        closeDeleteTxModal();
        visibleTxLimit = TABLE_PAGE_SIZE;
        await refreshTransactionsDashboard();
      }
    };

    await refreshTransactionsDashboard();
  };
})();