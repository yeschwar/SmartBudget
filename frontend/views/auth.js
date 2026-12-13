window.Views = window.Views || {};

window.Views.renderAuth = function () {
  const container = document.getElementById('app-content');
  container.innerHTML = `
    <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 max-w-md mx-auto">
      <h3 class="text-lg font-bold text-slate-800 mb-2">התחברות והרשמה (אהרון)</h3>
      <p class="text-sm text-slate-600 mb-4">כאן יופיע טופס ההרשמה וההתחברות. לצורך פיתוח ובדיקות של שאר הצוות בינתיים, ניתן להפעיל משתמש בדיקה:</p>
      <button onclick="devLogin()" class="w-full bg-slate-800 hover:bg-slate-700 text-white font-medium py-2.5 px-4 rounded-xl transition">
        התחבר כמשתמש בדיקה (Dev User)
      </button>
    </div>
  `;
};

function devLogin() {
  localStorage.setItem('userId', '00000000-0000-0000-0000-000000000001');
  localStorage.setItem('userEmail', 'test@smartbudget.local');
  updateUserHeader();
  navigateTo('goals');
}