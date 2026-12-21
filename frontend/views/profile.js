window.Views = window.Views || {};

window.Views.renderProfile = async function () {
  const container = document.getElementById('app-content');
  container.innerHTML = `<div class="text-center py-12 text-slate-500">טוען פרטי פרופיל...</div>`;

  let profile = {
    email: localStorage.getItem('userEmail') || '',
    full_name: localStorage.getItem('userFullName') || '',
  };

  try {
    const res = await apiFetch('/profile');
    if (res.profile) {
      profile = res.profile;
      localStorage.setItem('userEmail', profile.email || '');
      localStorage.setItem('userFullName', profile.full_name || '');
      if (profile.token_version) {
        localStorage.setItem('tokenVersion', String(profile.token_version));
      }
      updateUserHeader();
    }
  } catch (err) {
    // במקרה של משתמש פיתוח מקומי (Dev User) שאינו קיים ב-Supabase Auth, נציג את הנתונים המקומיים
  }

  container.innerHTML = `
    <div class="max-w-2xl mx-auto space-y-6">
      <!-- כרטיס 1: עריכת פרטים אישיים (שם ואימייל) -->
      <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
        <h3 class="text-lg font-bold text-slate-800 mb-1">פרטים אישיים</h3>
        <p class="text-xs text-slate-500 mb-5">עדכון שם תצוגה וכתובת אימייל. שינוי כתובת אימייל מחייב אימות סיסמה נוכחית.</p>

        <form id="profile-details-form" class="space-y-4">
          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">שם מלא</label>
            <input id="prof-name" type="text" value="${escapeHtml(profile.full_name || '')}" placeholder="לדוגמה: עוז דהרי"
              class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500">
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">כתובת אימייל</label>
            <input id="prof-email" type="email" dir="ltr" value="${escapeHtml(profile.email || '')}"
              class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-left">
          </div>

          <div id="prof-email-pass-wrap" class="hidden bg-amber-50 border border-amber-200 rounded-xl p-4">
            <label class="block text-sm font-medium text-amber-900 mb-1">סיסמה נוכחית (נדרשת לאישור שינוי אימייל)</label>
            <input id="prof-email-current-pass" type="password" dir="ltr"
              class="w-full border border-amber-300 bg-white rounded-xl px-4 py-2 focus:outline-none focus:ring-2 focus:ring-amber-500 text-left">
          </div>

          <p id="prof-details-err" class="hidden text-sm bg-rose-50 text-rose-700 border border-rose-200 rounded-xl px-3 py-2"></p>
          <p id="prof-details-ok" class="hidden text-sm bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl px-3 py-2"></p>

          <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-5 py-2.5 rounded-xl transition">
            שמירת פרטים
          </button>
        </form>
      </div>

      <!-- כרטיס: מצב שימוש (משק בית / עסקי) -->
      <div id="prof-usage-mode-card"></div>

      <!-- כרטיס 2: שינוי סיסמה -->
      <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
        <h3 class="text-lg font-bold text-slate-800 mb-1">שינוי סיסמה</h3>
        <p class="text-xs text-slate-500 mb-5">לאחר החלפת הסיסמה, כל הסשנים הפעילים במכשירים אחרים ינותקו אוטומטית.</p>

        <form id="profile-password-form" class="space-y-4">
          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">סיסמה נוכחית</label>
            <input id="prof-old-pass" type="password" dir="ltr"
              class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-left">
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">סיסמה חדשה</label>
              <input id="prof-new-pass" type="password" dir="ltr"
                class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-left">
              <p class="text-xs text-slate-400 mt-1">לפחות 8 תווים, אות וספרה</p>
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">אימות סיסמה חדשה</label>
              <input id="prof-confirm-pass" type="password" dir="ltr"
                class="w-full border border-slate-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-left">
            </div>
          </div>

          <p id="prof-pass-err" class="hidden text-sm bg-rose-50 text-rose-700 border border-rose-200 rounded-xl px-3 py-2"></p>
          <p id="prof-pass-ok" class="hidden text-sm bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl px-3 py-2"></p>

          <button type="submit" class="bg-slate-800 hover:bg-slate-900 text-white font-semibold px-5 py-2.5 rounded-xl transition">
            עדכון סיסמה
          </button>
        </form>
      </div>

      <!-- כרטיס 3: מחיקת חשבון לצמיתות (Danger Zone) -->
      <div class="bg-rose-50/60 p-6 rounded-2xl border border-rose-200">
        <h3 class="text-lg font-bold text-rose-800 mb-1">מחיקת חשבון לצמיתות</h3>
        <p class="text-sm text-rose-700 mb-4">
          פעולה זו תמחק לצמיתות את החשבון שלך ואת כל הנתונים המקושרים אליו (תנועות, יעדי חיסכון, קבלות ושיוכים). לא ניתן לשחזר את המידע לאחר המחיקה.
        </p>

        <form id="profile-delete-form" class="space-y-3">
          <div>
            <label class="block text-sm font-medium text-rose-900 mb-1">הזן את הסיסמה הנוכחית לאישור המחיקה</label>
            <input id="prof-delete-pass" type="password" dir="ltr" placeholder="הסיסמה שלך"
              class="w-full max-w-sm border border-rose-300 bg-white rounded-xl px-4 py-2 focus:outline-none focus:ring-2 focus:ring-rose-500 text-left">
          </div>

          <p id="prof-del-err" class="hidden text-sm bg-rose-100 text-rose-800 border border-rose-300 rounded-xl px-3 py-2"></p>

          <button type="submit" class="bg-rose-600 hover:bg-rose-700 text-white font-semibold px-5 py-2.5 rounded-xl transition">
            מחק את החשבון שלי לצמיתות
          </button>
        </form>
      </div>
    </div>
  `;

  window.Views.mountUsageModeCard(document.getElementById('prof-usage-mode-card'));

  const initialEmail = (profile.email || '').trim().toLowerCase();
  const emailInput = document.getElementById('prof-email');
  const emailPassWrap = document.getElementById('prof-email-pass-wrap');

  emailInput.addEventListener('input', () => {
    const changed = emailInput.value.trim().toLowerCase() !== initialEmail;
    emailPassWrap.classList.toggle('hidden', !changed);
  });

  // שמירת שם ואימייל
  document.getElementById('profile-details-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('prof-details-err');
    const okEl = document.getElementById('prof-details-ok');
    errEl.classList.add('hidden');
    okEl.classList.add('hidden');

    const full_name = document.getElementById('prof-name').value.trim();
    const email = emailInput.value.trim();
    const currentPassword = document.getElementById('prof-email-current-pass').value;

    try {
      const res = await apiFetch('/profile', {
        method: 'PUT',
        body: JSON.stringify({ full_name, email, currentPassword }),
      });

      localStorage.setItem('userFullName', res.profile.full_name || '');
      localStorage.setItem('userEmail', res.profile.email || '');
      updateUserHeader();

      document.getElementById('prof-email-current-pass').value = '';
      emailPassWrap.classList.add('hidden');
      okEl.textContent = res.message || 'הפרטים נשמרו בהצלחה';
      okEl.classList.remove('hidden');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // עדכון סיסמה
  document.getElementById('profile-password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('prof-pass-err');
    const okEl = document.getElementById('prof-pass-ok');
    errEl.classList.add('hidden');
    okEl.classList.add('hidden');

    const currentPassword = document.getElementById('prof-old-pass').value;
    const newPassword = document.getElementById('prof-new-pass').value;
    const confirmPassword = document.getElementById('prof-confirm-pass').value;

    if (!currentPassword || !newPassword) {
      errEl.textContent = 'יש למלא סיסמה נוכחית וסיסמה חדשה';
      errEl.classList.remove('hidden');
      return;
    }
    if (newPassword !== confirmPassword) {
      errEl.textContent = 'הסיסמה החדשה ואימות הסיסמה אינם תואמים';
      errEl.classList.remove('hidden');
      return;
    }

    try {
      const res = await apiFetch('/profile', {
        method: 'PUT',
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      if (res.profile?.token_version) {
        localStorage.setItem('tokenVersion', String(res.profile.token_version));
      }
      document.getElementById('prof-old-pass').value = '';
      document.getElementById('prof-new-pass').value = '';
      document.getElementById('prof-confirm-pass').value = '';
      okEl.textContent = 'הסיסמה עודכנה בהצלחה וכל הסשנים הקודמים בוטלו.';
      okEl.classList.remove('hidden');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // מחיקת חשבון לצמיתות
  document.getElementById('profile-delete-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('prof-del-err');
    errEl.classList.add('hidden');

    const currentPassword = document.getElementById('prof-delete-pass').value;
    if (!currentPassword) {
      errEl.textContent = 'יש להזין סיסמה נוכחית לפני מחיקת החשבון';
      errEl.classList.remove('hidden');
      return;
    }

    const confirmed = window.confirm('האם אתה בטוח לחלוטין שברצונך למחוק את החשבון ואת כל הנתונים שלך לצמיתות? פעולה זו אינה הפיכה.');
    if (!confirmed) return;

    try {
      await apiFetch('/profile', {
        method: 'DELETE',
        body: JSON.stringify({ currentPassword }),
      });
      alert('החשבון וכל נתוניך נמחקו לצמיתות.');
      logoutUser();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });
};

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}