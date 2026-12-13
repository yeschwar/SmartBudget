window.Views = window.Views || {};

window.Views.renderGoals = function () {
  const container = document.getElementById('app-content');
  container.innerHTML = `
    <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
      <h3 class="text-lg font-bold text-slate-800 mb-2">מודול יעדי חיסכון (עוז)</h3>
      <p class="text-slate-600">התשתית מחוברת ומוכנה לפיתוח 4 סיפורי המשתמש של יעדי החיסכון.</p>
    </div>
  `;
};