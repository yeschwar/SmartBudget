window.Views = window.Views || {};

window.Views.renderTransactions = function () {
  const container = document.getElementById('app-content');
  container.innerHTML = `
    <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
      <h3 class="text-lg font-bold text-slate-800 mb-2">תנועות, קטגוריות ותקרות תקציב (יהונתן)</h3>
      <p class="text-slate-600">אזור הפיתוח של יהונתן — מוכן לחיבור ל-<code>/api/transactions</code>.</p>
    </div>
  `;
};