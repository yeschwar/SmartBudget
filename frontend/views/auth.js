window.Views = window.Views || {};

// מסך הרשמה והתחברות (אהרון)
// שני User Stories: הרשמה עם אימייל וסיסמה, והתחברות למערכת.
// לאחר הצלחה קוראים ל-completeLogin(user.id, user.email) שמוגדרת ב-app.js.
window.Views.renderAuth = function (container) {
  const target = container || document.getElementById('auth-gate');
  const MIN_PASSWORD_LENGTH = 8;
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  let mode = 'login';

  target.innerHTML = `
    <div class="bg-white p-8 rounded-2xl shadow-xl border border-slate-200 max-w-md w-full">
      <div class="text-center mb-6">
        <h1 class="text-3xl font-bold text-emerald-600 tracking-tight">SmartBudget</h1>
        <p class="text-sm text-slate-500 mt-1">ניהול תקציב וחיסכון חכם</p>
      </div>

      <div class="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl mb-6">
        <button type="button" id="auth-tab-login" class="py-2 rounded-lg text-sm font-semibold transition">התחברות</button>
        <button type="button" id="auth-tab-register" class="py-2 rounded-lg text-sm font-semibold transition">הרשמה</button>
      </div>

      <form id="auth-form" class="space-y-4" novalidate>
        <div>
          <label for="auth-email" class="block text-sm font-medium text-slate-700 mb-1">אימייל</label>
          <input id="auth-email" type="email" autocomplete="email" dir="ltr"
            class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-left">
        </div>

        <div>
          <label for="auth-password" class="block text-sm font-medium text-slate-700 mb-1">סיסמה</label>
          <input id="auth-password" type="password" dir="ltr"
            class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-left">
          <p id="auth-password-hint" class="text-xs text-slate-500 mt-1 hidden">לפחות ${MIN_PASSWORD_LENGTH} תווים</p>
        </div>

        <div id="auth-confirm-wrap" class="hidden">
          <label for="auth-confirm" class="block text-sm font-medium text-slate-700 mb-1">אימות סיסמה</label>
          <input id="auth-confirm" type="password" autocomplete="new-password" dir="ltr"
            class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-left">
        </div>

        <p id="auth-error" class="hidden text-sm bg-rose-50 text-rose-700 border border-rose-200 rounded-xl px-3 py-2" role="alert"></p>
        <p id="auth-info" class="hidden text-sm bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl px-3 py-2"></p>

        <button type="submit" id="auth-submit"
          class="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold py-3 px-4 rounded-xl transition shadow-sm">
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
    const isRegister = mode === 'register';

    $('auth-tab-login').className =
      'py-2 rounded-lg text-sm font-semibold transition ' +
      (isRegister ? 'text-slate-500 hover:text-slate-700' : 'bg-white text-emerald-700 shadow-sm');
    $('auth-tab-register').className =
      'py-2 rounded-lg text-sm font-semibold transition ' +
      (isRegister ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500 hover:text-slate-700');

    $('auth-confirm-wrap').classList.toggle('hidden', !isRegister);
    $('auth-password-hint').classList.toggle('hidden', !isRegister);
    passwordInput.autocomplete = isRegister ? 'new-password' : 'current-password';
    submitBtn.textContent = isRegister ? 'יצירת חשבון' : 'כניסה למערכת';
    clearMessages();
  }

  function validate(email, password, confirm) {
    if (!EMAIL_REGEX.test(email)) return 'יש להזין כתובת אימייל תקינה';
    if (!password) return 'יש להזין סיסמה';
    if (mode === 'register') {
      if (password.length < MIN_PASSWORD_LENGTH) return `הסיסמה חייבת להכיל לפחות ${MIN_PASSWORD_LENGTH} תווים`;
      if (password !== confirm) return 'הסיסמאות אינן תואמות';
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
      const endpoint = mode === 'register' ? '/auth/register' : '/auth/login';
      const data = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });

      if (mode === 'register' && data.needsConfirmation) {
        // אישור אימייל מופעל ב-Supabase: צריך לאשר במייל ואז להתחבר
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
  $('auth-dev').addEventListener('click', devLogin);

  setMode('login');
};

// כניסה מהירה למפתחים בלבד, כדי לבדוק מסכים בלי חשבון אמיתי
function devLogin() {
  completeLogin('00000000-0000-0000-0000-000000000001', 'test@smartbudget.local');
}
