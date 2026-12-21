window.Views = window.Views || {};

// מסך הרשמה, התחברות ואיפוס סיסמה
window.Views.renderAuth = function (container, options = {}) {
  const target = container || document.getElementById('auth-gate');
  const MIN_PASSWORD_LENGTH = 8;
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  let resetToken = options.resetToken || new URLSearchParams(window.location.search).get('resetToken') || '';
  let mode = resetToken ? 'reset' : 'login';

  target.innerHTML = `
    <div class="bg-white p-8 rounded-2xl shadow-xl border border-slate-200 max-w-md w-full">
      <div class="text-center mb-6">
        <h1 class="text-3xl font-bold text-emerald-600 tracking-tight">SmartBudget</h1>
        <p class="text-sm text-slate-500 mt-1">ניהול תקציב וחיסכון חכם</p>
      </div>

      <div id="auth-tabs" class="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl mb-6">
        <button type="button" id="auth-tab-login" class="py-2 rounded-lg text-sm font-semibold transition">התחברות</button>
        <button type="button" id="auth-tab-register" class="py-2 rounded-lg text-sm font-semibold transition">הרשמה</button>
      </div>

      <div id="auth-reset-header" class="hidden mb-5 text-center">
        <h2 id="auth-reset-title" class="text-lg font-bold text-slate-800"></h2>
        <p id="auth-reset-subtitle" class="text-xs text-slate-500 mt-1"></p>
      </div>

      <form id="auth-form" class="space-y-4" novalidate>
        <div id="auth-email-wrap">
          <label for="auth-email" class="block text-sm font-medium text-slate-700 mb-1">אימייל</label>
          <input id="auth-email" type="email" autocomplete="email" dir="ltr"
            class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-left">
        </div>

        <div id="auth-password-wrap">
          <div class="flex items-center justify-between mb-1">
            <label for="auth-password" id="auth-password-label" class="block text-sm font-medium text-slate-700">סיסמה</label>
            <button type="button" id="auth-forgot-link" class="text-xs text-emerald-600 hover:text-emerald-700 font-medium">
              שכחתי סיסמה?
            </button>
          </div>
          <input id="auth-password" type="password" dir="ltr"
            class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-left">
          <p id="auth-password-hint" class="text-xs text-slate-500 mt-1 hidden">לפחות ${MIN_PASSWORD_LENGTH} תווים, כולל אות וספרה</p>
        </div>

        <div id="auth-confirm-wrap" class="hidden">
          <label for="auth-confirm" class="block text-sm font-medium text-slate-700 mb-1">אימות סיסמה</label>
          <input id="auth-confirm" type="password" autocomplete="new-password" dir="ltr"
            class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-left">
        </div>

        <div id="auth-usage-wrap" class="hidden">
          <span class="block text-sm font-medium text-slate-700 mb-1">מצב שימוש</span>
          <div class="grid grid-cols-2 gap-2">
            <label class="flex items-center gap-2 border border-slate-300 rounded-xl px-3 py-2.5 cursor-pointer text-sm">
              <input type="radio" name="auth-usage-mode" value="household" class="accent-emerald-600"> 🏠 משק בית
            </label>
            <label class="flex items-center gap-2 border border-slate-300 rounded-xl px-3 py-2.5 cursor-pointer text-sm">
              <input type="radio" name="auth-usage-mode" value="business" class="accent-emerald-600"> 💼 עסקי
            </label>
          </div>
        </div>

        <p id="auth-error" class="hidden text-sm bg-rose-50 text-rose-700 border border-rose-200 rounded-xl px-3 py-2" role="alert"></p>
        <p id="auth-info" class="hidden text-sm bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl px-3 py-2"></p>

        <button type="submit" id="auth-submit"
          class="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold py-3 px-4 rounded-xl transition shadow-sm">
        </button>

        <button type="button" id="auth-back-login"
          class="hidden w-full text-sm text-slate-600 hover:text-slate-800 py-2 font-medium">
          חזרה למסך התחברות
        </button>
      </form>

      <div class="text-center mt-6">
        <button type="button" id="auth-dev" class="text-xs text-slate-400 hover:text-slate-600 underline">
          כניסת פיתוח (Dev User)
        </button>
      </div>
    </div>
  `;

  const $ = (id) => target.querySelector(`#${id}`);
  const form = $('auth-form');
  const emailInput = $('auth-email');
  const passwordInput = $('auth-password');
  const confirmInput = $('auth-confirm');
  const errorBox = $('auth-error');
  const infoBox = $('auth-info');
  const submitBtn = $('auth-submit');

  function showError(message) {
    infoBox.classList.add('hidden');
    errorBox.textContent = message;
    errorBox.classList.remove('hidden');
  }

  function showInfo(message) {
    errorBox.classList.add('hidden');
    infoBox.textContent = message;
    infoBox.classList.remove('hidden');
  }

  function clearMessages() {
    errorBox.classList.add('hidden');
    infoBox.classList.add('hidden');
  }

  function setMode(newMode) {
    mode = newMode;
    const isLogin = mode === 'login';
    const isRegister = mode === 'register';
    const isForgot = mode === 'forgot';
    const isReset = mode === 'reset';

    $('auth-tabs').classList.toggle('hidden', isForgot || isReset);
    $('auth-reset-header').classList.toggle('hidden', !isForgot && !isReset);
    $('auth-back-login').classList.toggle('hidden', !isForgot && !isReset);

    if (isForgot) {
      $('auth-reset-title').textContent = 'איפוס סיסמה';
      $('auth-reset-subtitle').textContent = 'הזן את כתובת האימייל שלך ונשלח אליך קישור חד-פעמי לאיפוס הסיסמה';
    } else if (isReset) {
      $('auth-reset-title').textContent = 'הגדרת סיסמה חדשה';
      $('auth-reset-subtitle').textContent = 'בחר סיסמה חדשה וחזקה לחשבונך';
    }

    $('auth-tab-login').className =
      'py-2 rounded-lg text-sm font-semibold transition ' +
      (isRegister ? 'text-slate-500 hover:text-slate-700' : 'bg-white text-emerald-700 shadow-sm');
    $('auth-tab-register').className =
      'py-2 rounded-lg text-sm font-semibold transition ' +
      (isRegister ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500 hover:text-slate-700');

    $('auth-email-wrap').classList.toggle('hidden', isReset);
    $('auth-password-wrap').classList.toggle('hidden', isForgot);
    $('auth-forgot-link').classList.toggle('hidden', !isLogin);
    $('auth-confirm-wrap').classList.toggle('hidden', !isRegister && !isReset);
    $('auth-usage-wrap').classList.toggle('hidden', !isRegister);
    $('auth-password-hint').classList.toggle('hidden', !isRegister && !isReset);

    $('auth-password-label').textContent = isReset ? 'סיסמה חדשה' : 'סיסמה';
    passwordInput.autocomplete = isRegister || isReset ? 'new-password' : 'current-password';

    if (isLogin) submitBtn.textContent = 'כניסה למערכת';
    else if (isRegister) submitBtn.textContent = 'יצירת חשבון';
    else if (isForgot) submitBtn.textContent = 'שליחת קישור איפוס למייל';
    else if (isReset) submitBtn.textContent = 'שמירת סיסמה חדשה';

    clearMessages();
  }

  function selectedUsageMode() {
    const checked = target.querySelector('input[name="auth-usage-mode"]:checked');
    return checked ? checked.value : '';
  }

  function validate(email, password, confirm) {
    if (mode !== 'reset' && !EMAIL_REGEX.test(email)) {
      return 'יש להזין כתובת אימייל תקינה';
    }
    if (mode === 'forgot') return null;

    if (!password) return 'יש להזין סיסמה';
    if (mode === 'register' || mode === 'reset') {
      if (password.length < MIN_PASSWORD_LENGTH) {
        return `הסיסמה חייבת להכיל לפחות ${MIN_PASSWORD_LENGTH} תווים`;
      }
      if (mode === 'reset' && (!/[A-Za-zא-ת]/.test(password) || !/[0-9]/.test(password))) {
        return 'הסיסמה החדשה חייבת לכלול לפחות אות אחת וספרה אחת';
      }
      if (password !== confirm) {
        return 'הסיסמאות אינן תואמות';
      }
      if (mode === 'register' && !selectedUsageMode()) {
        return 'יש לבחור מצב שימוש: משק בית או עסקי';
      }
    }
    return null;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearMessages();

    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const problem = validate(email, password, confirmInput.value);
    if (problem) {
      showError(problem);
      return;
    }

    submitBtn.disabled = true;
    try {
      if (mode === 'forgot') {
        const data = await apiFetch('/profile/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        showInfo(data.message || 'אם האימייל קיים במערכת, נשלח קישור לאיפוס סיסמה.');
        return;
      }

      if (mode === 'reset') {
        const data = await apiFetch('/profile/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, newPassword: password }),
        });
        resetToken = '';
        window.history.replaceState({}, document.title, window.location.pathname);
        passwordInput.value = '';
        confirmInput.value = '';
        setMode('login');
        showInfo(data.message || 'הסיסמה עודכנה בהצלחה! כעת ניתן להתחבר.');
        return;
      }

      const endpoint = mode === 'register' ? '/auth/register' : '/auth/login';
      const data = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(
          mode === 'register' ? { email, password, usage_mode: selectedUsageMode() } : { email, password }
        ),
      });

      if (mode === 'register' && data.needsConfirmation) {
        setMode('login');
        passwordInput.value = '';
        confirmInput.value = '';
        showInfo('החשבון נוצר. שלחנו אליכם מייל לאישור, ולאחר האישור אפשר להתחבר.');
        return;
      }

      completeLogin(data.user.id, data.user.email);
    } catch (err) {
      showError(err.message || 'שגיאה בתקשורת מול השרת');
    } finally {
      submitBtn.disabled = false;
    }
  });

  $('auth-tab-login').addEventListener('click', () => setMode('login'));
  $('auth-tab-register').addEventListener('click', () => setMode('register'));
  $('auth-forgot-link').addEventListener('click', () => setMode('forgot'));
  $('auth-back-login').addEventListener('click', () => {
    resetToken = '';
    window.history.replaceState({}, document.title, window.location.pathname);
    setMode('login');
  });
  $('auth-dev').addEventListener('click', devLogin);

  setMode(mode);
};

// כניסה מהירה למפתחים בלבד
function devLogin() {
  completeLogin('00000000-0000-0000-0000-000000000001', 'test@smartbudget.local');
}