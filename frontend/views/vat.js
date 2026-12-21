window.Views = window.Views || {};

// Business VAT UI (US 268, 258, 263).
// It plugs into the transactions screen through three hooks that transactions.js calls:
//   Views.mountVatFields({ isExpense })  - renders the VAT block inside the add-transaction form
//   Views.getVatPayload()                - returns the VAT fields to merge into the POST body
//   Views.renderVatPanel(month)          - renders the default-rate setting and the monthly VAT report
(function () {
  const FALLBACK_RATE = 18;
  let defaultRate = FALLBACK_RATE;
  let settingsLoaded = false;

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

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  // Same split as backend/services/vat.js (the server stays the source of truth).
  function split(amount, rate, includesVat) {
    const a = Number(amount);
    const r = Number(rate);
    if (!Number.isFinite(a) || a <= 0 || !Number.isFinite(r) || r < 0 || r > 100) return null;
    if (includesVat) {
      const gross = round2(a);
      const net = round2(gross / (1 + r / 100));
      return { gross, net, vat: round2(gross - net) };
    }
    const net = round2(a);
    const vat = round2((net * r) / 100);
    return { gross: round2(net + vat), net, vat };
  }

  async function loadSettings() {
    try {
      const res = await apiFetch('/vat/settings');
      defaultRate = Number(res.settings.default_vat_rate);
    } catch (e) {
      defaultRate = FALLBACK_RATE;
    }
    settingsLoaded = true;
  }

  // Called before the form is drawn so the saved default rate pre-fills the VAT rate field.
  window.Views.loadVatSettings = async function () {
    if (!settingsLoaded) await loadSettings();
  };

  function updatePreview() {
    const box = document.getElementById('vat-preview');
    if (!box) return;
    const amount = document.getElementById('tx-amount')?.value;
    const rate = document.getElementById('vat-rate')?.value;
    const includes = document.querySelector('input[name="vat-includes"]:checked')?.value !== 'net';
    const parts = split(amount, rate, includes);
    if (!parts) {
      box.textContent = 'הזן סכום ושיעור מע"מ כדי לראות את הפירוט';
      return;
    }
    box.innerHTML = `
      <div class="flex justify-between"><span>לפני מע"מ</span><strong>${formatMoney(parts.net)}</strong></div>
      <div class="flex justify-between"><span>מע"מ</span><strong>${formatMoney(parts.vat)}</strong></div>
      <div class="flex justify-between border-t border-slate-200 pt-1 mt-1"><span>סה"כ כולל מע"מ</span><strong>${formatMoney(parts.gross)}</strong></div>
    `;
  }

  window.Views.mountVatFields = function ({ isExpense }) {
    const host = document.getElementById('tx-vat-fields');
    if (!host) return;

    host.innerHTML = `
      <label class="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
        <input type="checkbox" id="vat-enabled" class="rounded border-slate-300">
        ${isExpense ? 'הוצאה עסקית עם מע"מ' : 'הכנסה עסקית עם מע"מ'}
      </label>
      <div id="vat-details" class="hidden mt-3 space-y-3 p-3 rounded-xl border border-slate-200 bg-slate-50/60">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1" for="vat-rate">שיעור מע"מ (%)</label>
            <input type="number" step="0.01" min="0" max="100" id="vat-rate" value="${defaultRate}"
              class="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-emerald-500">
          </div>
          <div class="text-xs text-slate-600">
            <span class="block font-medium mb-1">הסכום שהוזן</span>
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="vat-includes" value="gross" checked> כולל מע"מ
            </label>
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="vat-includes" value="net"> לפני מע"מ
            </label>
          </div>
        </div>
        ${
          isExpense
            ? `<label class="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                 <input type="checkbox" id="vat-recognized" checked class="rounded border-slate-300">
                 הוצאה מוכרת (מע"מ תשומות לניכוי)
               </label>`
            : `<div>
                 <label class="block text-xs font-medium text-slate-600 mb-1" for="vat-customer">לקוח</label>
                 <input type="text" id="vat-customer" maxlength="100" placeholder="שם הלקוח"
                   class="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-emerald-500">
               </div>`
        }
        <div id="vat-preview" class="text-xs text-slate-700 space-y-0.5"></div>
      </div>
    `;

    const enabled = document.getElementById('vat-enabled');
    const details = document.getElementById('vat-details');
    enabled.onchange = () => {
      details.classList.toggle('hidden', !enabled.checked);
      updatePreview();
    };
    ['tx-amount', 'vat-rate'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', updatePreview);
    });
    document.querySelectorAll('input[name="vat-includes"]').forEach((el) => {
      el.addEventListener('change', updatePreview);
    });
    updatePreview();
  };

  // Returns {} when the VAT box is off, otherwise the fields the API expects.
  window.Views.getVatPayload = function () {
    const enabled = document.getElementById('vat-enabled');
    if (!enabled || !enabled.checked) return {};

    const payload = {
      vat_enabled: true,
      vat_rate: Number(document.getElementById('vat-rate').value),
      amount_includes_vat: document.querySelector('input[name="vat-includes"]:checked')?.value !== 'net'
    };
    const recognized = document.getElementById('vat-recognized');
    if (recognized) payload.is_recognized = recognized.checked;
    const customer = document.getElementById('vat-customer');
    if (customer) payload.customer_name = customer.value.trim();
    return payload;
  };

  // Client-side check used before submitting; returns an error message or ''.
  window.Views.validateVatPayload = function (payload) {
    if (!payload.vat_enabled) return '';
    if (!Number.isFinite(payload.vat_rate) || payload.vat_rate < 0 || payload.vat_rate > 100) {
      return 'שיעור המע"מ חייב להיות בין 0 ל-100';
    }
    return '';
  };

  window.Views.renderVatPanel = async function (month) {
    const host = document.getElementById('tx-vat-panel');
    if (!host) return;
    if (!settingsLoaded) await loadSettings();

    let report = null;
    try {
      const res = await apiFetch(`/vat/report?month=${month}`);
      report = res.report;
    } catch (e) {
      host.innerHTML = `<p class="text-sm text-rose-600">${escapeHtml(e.message)}</p>`;
      return;
    }

    const payableLabel = report.vat_payable >= 0 ? 'מע"מ לתשלום' : 'מע"מ להחזר';
    host.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h4 class="font-bold text-slate-800 text-base">דוח מע"מ (${escapeHtml(month)})</h4>
        <form id="vat-settings-form" class="flex items-center gap-2 text-xs">
          <label for="vat-default-rate" class="text-slate-600">שיעור מע"מ ברירת מחדל (%)</label>
          <input type="number" step="0.01" min="0" max="100" id="vat-default-rate" value="${defaultRate}"
            class="w-20 px-2 py-1.5 border border-slate-300 rounded-lg">
          <button type="submit" class="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded-lg font-medium">שמור</button>
        </form>
      </div>
      <div class="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
        <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-100">
          <div class="text-xs text-slate-500">מע"מ עסקאות (הכנסות)</div>
          <div class="font-bold text-emerald-700">${formatMoney(report.output_vat)}</div>
        </div>
        <div class="p-3 rounded-xl bg-rose-50 border border-rose-100">
          <div class="text-xs text-slate-500">מע"מ תשומות (הוצאות מוכרות)</div>
          <div class="font-bold text-rose-700">${formatMoney(report.input_vat)}</div>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div class="text-xs text-slate-500">${payableLabel}</div>
          <div class="font-bold text-slate-800">${formatMoney(Math.abs(report.vat_payable))}</div>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div class="text-xs text-slate-500">הכנסה לפני מע"מ</div>
          <div class="font-bold text-slate-800">${formatMoney(report.net_income)}</div>
        </div>
      </div>
      <p class="text-xs text-slate-500 mt-3">
        ${report.income_count} הכנסות, ${report.recognized_expense_count} הוצאות מוכרות
        ${report.excluded_expense_count ? `· ${report.excluded_expense_count} הוצאות לא מוכרות לא נכללו בדוח` : ''}
      </p>
    `;

    document.getElementById('vat-settings-form').onsubmit = async (e) => {
      e.preventDefault();
      const value = Number(document.getElementById('vat-default-rate').value);
      if (!Number.isFinite(value) || value < 0 || value > 100) {
        return window.alert('שיעור המע"מ חייב להיות בין 0 ל-100');
      }
      try {
        const res = await apiFetch('/vat/settings', {
          method: 'PUT',
          body: JSON.stringify({ default_vat_rate: value })
        });
        defaultRate = Number(res.settings.default_vat_rate);
        const rateInput = document.getElementById('vat-rate');
        if (rateInput) rateInput.value = defaultRate;
        updatePreview();
      } catch (err) {
        window.alert(err.message);
      }
    };
  };

  // Small helper so the transactions list can show the VAT split of a row.
  window.Views.vatBadge = function (tx) {
    if (tx.vat_rate === null || tx.vat_rate === undefined) return '';
    const label = tx.type === 'expense' && tx.is_recognized === false ? 'לא מוכרת' : `מע"מ ${formatMoney(tx.vat_amount)}`;
    const tone = tx.type === 'expense' && tx.is_recognized === false ? 'bg-slate-100 text-slate-500' : 'bg-amber-50 text-amber-700';
    return `<span class="mr-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${tone}">${escapeHtml(label)}</span>`;
  };
})();
