window.Views = window.Views || {};

window.Views.renderReceipts = function () {
  const container = document.getElementById('app-content');
  container.innerHTML = `
    <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
      <h3 class="text-lg font-bold text-slate-800 mb-2">סריקת קבלות וחילוץ נתונים (דרור)</h3>
      <p class="text-slate-600">אזור הפיתוח של דרור — מוכן לחיבור ל-<code>/api/receipts</code>.</p>
    </div>
  `;
};