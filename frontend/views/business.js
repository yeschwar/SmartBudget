window.Views = window.Views || {};

window.Views.renderBusiness = async function () {
  const container = document.getElementById('app-content');
  container.innerHTML = `<div class="text-center py-12 text-slate-500">טוען נתוני עסק והרשאות...</div>`;

  // בדיקה אם קיים טוקן הזמנה שממתין לאישור
  const pendingInviteToken =
    new URLSearchParams(window.location.search).get('inviteToken') ||
    localStorage.getItem('pendingInviteToken') ||
    '';

  let inviteBannerHtml = '';
  if (pendingInviteToken) {
    try {
      const accRes = await apiFetch('/business/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token: pendingInviteToken }),
      });
      localStorage.removeItem('pendingInviteToken');
      window.history.replaceState({}, document.title, window.location.pathname + '#/business');
      inviteBannerHtml = `
        <div class="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl text-sm font-medium">
          🎉 ${escapeHtmlBiz(accRes.message || 'ההזמנה אושרה בהצלחה!')}
        </div>
      `;
    } catch (err) {
      localStorage.removeItem('pendingInviteToken');
      window.history.replaceState({}, document.title, window.location.pathname + '#/business');
      inviteBannerHtml = `
        <div class="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-sm font-medium">
          ⚠️ ${escapeHtmlBiz(err.message)}
        </div>
      `;
    }
  }

  let businesses = [];
  try {
    const res = await apiFetch('/business');
    businesses = res.businesses || [];
  } catch (err) {
    container.innerHTML = `<div class="bg-rose-50 text-rose-700 p-4 rounded-xl">${escapeHtmlBiz(err.message)}</div>`;
    return;
  }

  const savedBizId = localStorage.getItem('selectedBusinessId');
  const activeBiz = businesses.find((b) => b.id === savedBizId) || businesses[0] || null;
  if (activeBiz) {
    localStorage.setItem('selectedBusinessId', activeBiz.id);
  }

  let details = null;
  let auditLogs = [];
  if (activeBiz) {
    try {
      details = await apiFetch(`/business/${activeBiz.id}`);
      if (details.myRole === 'owner') {
        const auditRes = await apiFetch(`/business/${activeBiz.id}/audit-logs`);
        auditLogs = auditRes.logs || [];
      }
    } catch (err) {
      // במקרה של שגיאת גישה
    }
  }

  const canInvite = details && ['owner', 'manager'].includes(details.myRole);
  const isOwner = details && details.myRole === 'owner';

  container.innerHTML = `
    <div class="space-y-6">
      ${inviteBannerHtml}

      <!-- סרגל בחירת עסק + הקמת עסק חדש -->
      <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div class="flex-1">
          <label class="block text-xs font-semibold text-slate-500 uppercase mb-1">העסק הפעיל שלי</label>
          ${
            businesses.length > 0
              ? `<select id="biz-selector" class="border border-slate-300 rounded-xl px-4 py-2 text-sm font-semibold text-slate-800 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-emerald-500">
                  ${businesses
                    .map(
                      (b) =>
                        `<option value="${b.id}" ${b.id === activeBiz?.id ? 'selected' : ''}>
                          ${escapeHtmlBiz(b.name)} — (${escapeHtmlBiz(b.role_label)})
                        </option>`
                    )
                    .join('')}
                </select>`
              : `<p class="text-sm text-slate-500">עדיין אינך משויך לעסק. הקם עסק חדש משמאל או הצטרף דרך הזמנה במייל.</p>`
          }
        </div>

        <form id="create-biz-form" class="flex items-center gap-2">
          <input id="new-biz-name" type="text" placeholder="שם עסק חדש..." required
            class="border border-slate-300 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
          <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold px-4 py-2 rounded-xl transition shrink-0">
            + הקמת עסק
          </button>
        </form>
      </div>

      ${
        details
          ? `
        <!-- כרטיס חברי הצוות וניהול תפקידים -->
        <div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <div class="flex items-center justify-between mb-4">
            <div>
              <h3 class="text-lg font-bold text-slate-800">צוות העסק: ${escapeHtmlBiz(details.business.name)}</h3>
              <p class="text-xs text-slate-500">התפקיד שלך בעסק זה: <strong>${escapeHtmlBiz(activeBiz.role_label)}</strong></p>
            </div>
            <span class="text-xs bg-slate-100 text-slate-600 px-3 py-1 rounded-full font-medium">
              ${details.members.length} חברי צוות
            </span>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full text-sm text-right border-collapse">
              <thead>
                <tr class="border-b border-slate-200 text-slate-500 text-xs">
                  <th class="py-2.5 px-3">משתמש / אימייל</th>
                  <th class="py-2.5 px-3">תפקיד נוכחי</th>
                  ${isOwner ? '<th class="py-2.5 px-3">ניהול הרשאות</th>' : ''}
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${details.members
                  .map(
                    (m) => `
                  <tr>
                    <td class="py-3 px-3">
                      <div class="font-medium text-slate-800">${escapeHtmlBiz(m.full_name || m.email)}</div>
                      ${m.full_name ? `<div class="text-xs text-slate-400" dir="ltr">${escapeHtmlBiz(m.email)}</div>` : ''}
                    </td>
                    <td class="py-3 px-3">
                      <span class="inline-block px-2.5 py-1 rounded-lg text-xs font-semibold ${
                        m.role === 'owner'
                          ? 'bg-amber-50 text-amber-700 border border-amber-200'
                          : m.role === 'manager'
                          ? 'bg-sky-50 text-sky-700 border border-sky-200'
                          : 'bg-slate-100 text-slate-700'
                      }">
                        ${escapeHtmlBiz(m.role_label)}
                      </span>
                    </td>
                    ${
                      isOwner
                        ? `<td class="py-3 px-3">
                            ${
                              m.role === 'owner'
                                ? '<span class="text-xs text-slate-400">בעל העסק הראשי</span>'
                                : `<div class="flex items-center gap-2">
                                    <select onchange="changeMemberRole('${details.business.id}', '${m.id}', this.value)"
                                      class="border border-slate-300 rounded-lg px-2 py-1 text-xs bg-white">
                                      <option value="manager" ${m.role === 'manager' ? 'selected' : ''}>מנהל (Manager)</option>
                                      <option value="employee" ${m.role === 'employee' ? 'selected' : ''}>עובד (Employee)</option>
                                    </select>
                                    <button onclick="removeBusinessMember('${details.business.id}', '${m.id}')"
                                      class="text-xs text-rose-600 hover:bg-rose-50 px-2 py-1 rounded-lg font-medium">
                                      הסר
                                    </button>
                                  </div>`
                            }
                          </td>`
                        : ''
                    }
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- כרטיס הזמנת חבר צוות במייל (Owner / Manager בלבד) -->
        ${
          canInvite
            ? `<div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                <h3 class="text-lg font-bold text-slate-800 mb-1">הזמנת חבר צוות חדש במייל</h3>
                <p class="text-xs text-slate-500 mb-4">יישלח קישור הזמנה חד-פעמי התקף ל-48 שעות לכתובת המייל של המוזמן.</p>

                <form id="invite-member-form" class="flex flex-col sm:flex-row gap-3">
                  <input id="invite-email" type="email" dir="ltr" placeholder="colleague@example.com" required
                    class="flex-1 border border-slate-300 rounded-xl px-4 py-2 text-sm text-left focus:outline-none focus:ring-2 focus:ring-emerald-500">

                  <select id="invite-role" class="border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white">
                    <option value="employee">עובד (Employee)</option>
                    ${isOwner ? '<option value="manager">מנהל (Manager)</option>' : ''}
                  </select>

                  <button type="submit" id="invite-submit-btn"
                    class="bg-slate-800 hover:bg-slate-900 text-white text-sm font-semibold px-5 py-2 rounded-xl transition">
                    שליחת הזמנה במייל
                  </button>
                </form>

                <p id="invite-msg" class="hidden mt-3 text-sm px-3 py-2 rounded-xl"></p>

                ${
                  details.pendingInvitations.length > 0
                    ? `<div class="mt-5 pt-4 border-t border-slate-100">
                        <h4 class="text-xs font-semibold text-slate-500 mb-2">הזמנות ממתינות לאישור:</h4>
                        <ul class="space-y-1.5 text-xs text-slate-600">
                          ${details.pendingInvitations
                            .map(
                              (inv) =>
                                `<li class="flex items-center justify-between bg-slate-50 px-3 py-2 rounded-lg">
                                  <span dir="ltr">${escapeHtmlBiz(inv.email)}</span>
                                  <span>${escapeHtmlBiz(inv.role_label)} • בתוקף עד ${new Date(inv.expires_at).toLocaleString('he-IL')}</span>
                                </li>`
                            )
                            .join('')}
                        </ul>
                      </div>`
                    : ''
                }
              </div>`
            : `<div class="bg-slate-100 border border-slate-200 p-4 rounded-xl text-xs text-slate-600">
                ℹ️ הנך מחובר בתפקיד <strong>עובד (Employee)</strong>. הזמנת משתמשים וניהול הרשאות חסומים עבור תפקיד זה (RBAC).
              </div>`
        }

        <!-- יומן אבטחה וביקורת (Audit Logs - Owner בלבד) -->
        ${
          isOwner
            ? `<div class="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                <h3 class="text-lg font-bold text-slate-800 mb-1">יומן אבטחה וביקורת (Security Audit Log)</h3>
                <p class="text-xs text-slate-500 mb-4">תיעוד שינויי הרשאות, הזמנות וניסיונות גישה חריגים (IDOR / RBAC) שנחסמו.</p>
                ${
                  auditLogs.length === 0
                    ? '<p class="text-xs text-slate-400">אין אירועי אבטחה מתועדים עדיין.</p>'
                    : `<div class="space-y-2 max-h-60 overflow-y-auto text-xs">
                        ${auditLogs
                          .map(
                            (log) => `
                          <div class="p-2.5 rounded-lg border ${
                            log.action.includes('BLOCKED') || log.action.includes('DENIED') || log.action.includes('MISMATCH')
                              ? 'bg-rose-50 border-rose-200 text-rose-800'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          } flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                            <div>
                              <span class="font-bold">[${escapeHtmlBiz(log.action)}]</span>
                              <span>${escapeHtmlBiz(log.details || '')}</span>
                            </div>
                            <span class="text-slate-400 shrink-0">${new Date(log.created_at).toLocaleString('he-IL')}</span>
                          </div>`
                          )
                          .join('')}
                      </div>`
                }
              </div>`
            : ''
        }
      `
          : ''
      }
    </div>
  `;

  // החלפת עסק פעיל
  const selector = document.getElementById('biz-selector');
  if (selector) {
    selector.addEventListener('change', (e) => {
      localStorage.setItem('selectedBusinessId', e.target.value);
      window.Views.renderBusiness();
    });
  }

  // הקמת עסק חדש
  document.getElementById('create-biz-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nameInput = document.getElementById('new-biz-name');
    const name = nameInput.value.trim();
    if (!name) return;

    try {
      const res = await apiFetch('/business', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      localStorage.setItem('selectedBusinessId', res.business.id);
      window.Views.renderBusiness();
    } catch (err) {
      alert(err.message);
    }
  });

  // שליחת הזמנה במייל
  const inviteForm = document.getElementById('invite-member-form');
  if (inviteForm) {
    inviteForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const emailInput = document.getElementById('invite-email');
      const roleSelect = document.getElementById('invite-role');
      const msgEl = document.getElementById('invite-msg');
      const btn = document.getElementById('invite-submit-btn');

      btn.disabled = true;
      msgEl.classList.add('hidden');
      try {
        const res = await apiFetch(`/business/${activeBiz.id}/invite`, {
          method: 'POST',
          body: JSON.stringify({ email: emailInput.value.trim(), role: roleSelect.value }),
        });
        emailInput.value = '';
        msgEl.className = 'mt-3 text-sm px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200';
        msgEl.textContent = res.message;
        msgEl.classList.remove('hidden');
        setTimeout(() => window.Views.renderBusiness(), 1200);
      } catch (err) {
        msgEl.className = 'mt-3 text-sm px-3 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200';
        msgEl.textContent = err.message;
        msgEl.classList.remove('hidden');
      } finally {
        btn.disabled = false;
      }
    });
  }
};

async function changeMemberRole(businessId, memberId, newRole) {
  try {
    await apiFetch(`/business/${businessId}/members/${memberId}/role`, {
      method: 'PUT',
      body: JSON.stringify({ role: newRole }),
    });
    window.Views.renderBusiness();
  } catch (err) {
    alert(err.message);
    window.Views.renderBusiness();
  }
}

async function removeBusinessMember(businessId, memberId) {
  if (!window.confirm('האם להסיר חבר צוות זה מהעסק?')) return;
  try {
    await apiFetch(`/business/${businessId}/members/${memberId}`, {
      method: 'DELETE',
    });
    window.Views.renderBusiness();
  } catch (err) {
    alert(err.message);
  }
}

function escapeHtmlBiz(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}