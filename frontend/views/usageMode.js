window.Views = window.Views || {};

// US 18: usage mode (household / business).
// The mode is stored on the server (user_profiles.usage_mode) and cached in localStorage for fast menu rendering.
window.UsageMode = (function () {
  const MODES = {
    household: { label: 'משק בית', icon: '🏠', hint: 'ניהול תקציב אישי ומשפחתי' },
    business: { label: 'עסקי', icon: '💼', hint: 'ניהול עסק: מע"מ, הכנסות, חשבוניות' },
  };

  function get() {
    const saved = localStorage.getItem('usageMode');
    return MODES[saved] ? saved : null;
  }

  function isBusiness() {
    return get() === 'business';
  }

  function remember(mode) {
    if (MODES[mode]) localStorage.setItem('usageMode', mode);
    else localStorage.removeItem('usageMode');
  }

  // Adapts the menus: any element with data-mode-only="business" (or "household") is shown only in that mode.
  function apply() {
    const mode = get();
    document.body.dataset.usageMode = mode || '';
    document.querySelectorAll('[data-mode-only]').forEach((el) => {
      el.classList.toggle('hidden', !!mode && el.dataset.modeOnly !== mode);
    });
    const label = document.getElementById('usage-mode-label');
    if (label) {
      label.textContent = mode ? `${MODES[mode].icon} מצב: ${MODES[mode].label}` : '';
    }
  }

  // Reads the mode from the server (called after login).
  async function load() {
    try {
      const res = await apiFetch('/usage-mode');
      remember(res.usage_mode);
    } catch (e) {
      // keep the cached value when the server is unreachable
    }
    apply();
    return get();
  }

  async function save(mode) {
    const res = await apiFetch('/usage-mode', { method: 'PUT', body: JSON.stringify({ usage_mode: mode }) });
    remember(res.usage_mode);
    apply();
    return res.usage_mode;
  }

  function optionsHtml(name, selected) {
    return Object.keys(MODES)
      .map(
        (key) => `
      <label class="flex items-center gap-3 border rounded-xl px-4 py-3 cursor-pointer transition hover:bg-slate-50 ${
        key === selected ? 'border-emerald-500 bg-emerald-50' : 'border-slate-300'
      }">
        <input type="radio" name="${name}" value="${key}" ${key === selected ? 'checked' : ''} class="accent-emerald-600">
        <span class="text-xl">${MODES[key].icon}</span>
        <span>
          <span class="block font-semibold text-slate-800">${MODES[key].label}</span>
          <span class="block text-xs text-slate-500">${MODES[key].hint}</span>
        </span>
      </label>`
      )
      .join('');
  }

  // Blocking chooser for accounts that never picked a mode (created before this feature).
  async function promptIfMissing() {
    if (get() || document.getElementById('usage-mode-modal')) return;
    const modal = document.createElement('div');
    modal.id = 'usage-mode-modal';
    modal.className = 'fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4';
    modal.innerHTML = `
      <div class="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4">
        <h3 class="text-lg font-bold text-slate-800">איך תרצו להשתמש ב-SmartBudget?</h3>
        <p class="text-sm text-slate-500">אפשר לשנות את הבחירה בכל זמן בהגדרות הפרופיל.</p>
        <div class="space-y-2">${optionsHtml('modal-usage-mode', '')}</div>
        <p id="usage-mode-modal-err" class="hidden text-sm bg-rose-50 text-rose-700 border border-rose-200 rounded-xl px-3 py-2"></p>
        <button id="usage-mode-modal-save" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2.5 rounded-xl transition">המשך</button>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelector('#usage-mode-modal-save').addEventListener('click', async () => {
      const chosen = modal.querySelector('input[name="modal-usage-mode"]:checked');
      const err = modal.querySelector('#usage-mode-modal-err');
      if (!chosen) {
        err.textContent = 'יש לבחור מצב שימוש';
        err.classList.remove('hidden');
        return;
      }
      try {
        await save(chosen.value);
        modal.remove();
      } catch (e) {
        err.textContent = e.message || 'שמירה נכשלה';
        err.classList.remove('hidden');
      }
    });
  }

  return { MODES, get, isBusiness, remember, apply, load, save, optionsHtml, promptIfMissing };
})();

// Settings card (profile screen): lets the user change the mode at any time.
window.Views.mountUsageModeCard = function (container) {
  if (!container) return;
  const current = window.UsageMode.get();
  container.innerHTML = `
    <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
      <h3 class="text-lg font-bold text-slate-800 mb-1">מצב שימוש</h3>
      <p class="text-xs text-slate-500 mb-4">התפריטים והמסכים מותאמים למצב שנבחר.</p>
      <form id="usage-mode-form" class="space-y-3">
        <div class="space-y-2">${window.UsageMode.optionsHtml('prof-usage-mode', current)}</div>
        <p id="usage-mode-err" class="hidden text-sm bg-rose-50 text-rose-700 border border-rose-200 rounded-xl px-3 py-2"></p>
        <p id="usage-mode-ok" class="hidden text-sm bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl px-3 py-2"></p>
        <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-5 py-2.5 rounded-xl transition">שמירת מצב שימוש</button>
      </form>
    </div>`;

  container.querySelector('#usage-mode-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = container.querySelector('#usage-mode-err');
    const ok = container.querySelector('#usage-mode-ok');
    err.classList.add('hidden');
    ok.classList.add('hidden');
    const chosen = container.querySelector('input[name="prof-usage-mode"]:checked');
    if (!chosen) {
      err.textContent = 'יש לבחור מצב שימוש';
      err.classList.remove('hidden');
      return;
    }
    try {
      await window.UsageMode.save(chosen.value);
      ok.textContent = 'מצב השימוש עודכן';
      ok.classList.remove('hidden');
      window.Views.mountUsageModeCard(container);
      container.querySelector('#usage-mode-ok').textContent = 'מצב השימוש עודכן';
      container.querySelector('#usage-mode-ok').classList.remove('hidden');
    } catch (ex) {
      err.textContent = ex.message || 'שמירה נכשלה';
      err.classList.remove('hidden');
    }
  });
};
