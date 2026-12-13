window.Views = window.Views || {};

window.Views.renderAuth = function (container) {
  const target = container || document.getElementById('auth-gate');
  target.innerHTML = `
    <div class="bg-white p-8 rounded-2xl shadow-xl border border-slate-200 max-w-md w-full">
      <div class="text-center mb-6">
        <h1 class="text-3xl font-bold text-emerald-600 tracking-tight">SmartBudget</h1>
        <p class="text-sm text-slate-500 mt-1">ניהול תקציב וחיסכון חכם</p>
      </div>

      <div class="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-6 text-sm text-slate-600">
        <p class="font-semibold text-slate-800 mb-1">מסך הרשמה והתחברות (אהרון)</p>
        <p>כאן יופיע טופס ההתחברות וההרשמה עם אימייל וסיסמה. לאחר אימות מול <code>/api/auth</code> יש לקרוא ל-<code>completeLogin(user.id, user.email)</code>.</p>
      </div>

      <button onclick="devLogin()" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-3 px-4 rounded-xl transition shadow-sm">
        כניסה למערכת כמשתמש בדיקה (Dev User)
      </button>
    </div>
  `;
};

function devLogin() {
  completeLogin('00000000-0000-0000-0000-000000000001', 'test@smartbudget.local');
}