const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sendEmailWithRetry,
  getUserPreferences,
  saveUserPreferences,
  dispatchNotification,
} = require('../services/notificationService');

function createMockSupabase(initialPrefs = []) {
  const prefs = [...initialPrefs];
  const notifications = [];

  return {
    _prefs: prefs,
    _notifications: notifications,
    from(table) {
      if (table === 'notification_preferences') {
        return {
          select() {
            return {
              eq(_col, userId) {
                return Promise.resolve({
                  data: prefs.filter((p) => p.user_id === userId),
                  error: null,
                });
              },
            };
          },
          upsert(rows) {
            for (const r of rows) {
              const idx = prefs.findIndex(
                (p) => p.user_id === r.user_id && p.event_type === r.event_type
              );
              if (idx >= 0) prefs[idx] = r;
              else prefs.push(r);
            }
            return Promise.resolve({ error: null });
          },
        };
      }

      if (table === 'notifications') {
        return {
          insert(row) {
            const created = { id: `notif-${notifications.length + 1}`, ...row };
            notifications.push(created);
            return {
              select() {
                return {
                  single() {
                    return Promise.resolve({ data: created, error: null });
                  },
                };
              },
            };
          },
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    },
  };
}

test('US 66: sendEmailWithRetry retries up to 3 times on failure without throwing', async () => {
  let callCount = 0;
  const result = await sendEmailWithRetry({
    to: 'user@example.com',
    subject: 'Test Subject',
    text: 'Body',
    baseDelayMs: 0,
    sendFn: async () => {
      callCount++;
      throw new Error('SMTP connection refused');
    },
  });

  assert.equal(callCount, 3);
  assert.equal(result.ok, false);
  assert.equal(result.attempts, 3);
  assert.match(result.error, /SMTP connection refused/);
});

test('US 66: sendEmailWithRetry succeeds on 2nd attempt after transient error', async () => {
  let callCount = 0;
  const result = await sendEmailWithRetry({
    to: 'user@example.com',
    subject: 'Test Subject',
    text: 'Body',
    baseDelayMs: 0,
    sendFn: async () => {
      callCount++;
      if (callCount === 1) throw new Error('Temporary timeout');
      return { messageId: 'ok-2' };
    },
  });

  assert.equal(callCount, 2);
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 2);
});

test('US 71: saveUserPreferences validates channels and persists to profile', async () => {
  const sb = createMockSupabase();

  await assert.rejects(
    () =>
      saveUserPreferences(sb, 'u1', [
        { event_type: 'budget_exceeded', channel: 'sms_invalid' },
      ]),
    /ערוץ התראה לא תקין/
  );

  const saved = await saveUserPreferences(sb, 'u1', [
    { event_type: 'budget_exceeded', channel: 'in_app' },
    { event_type: 'goal_achieved', channel: 'email' },
  ]);

  const budgetPref = saved.find((p) => p.event_type === 'budget_exceeded');
  const goalPref = saved.find((p) => p.event_type === 'goal_achieved');
  assert.equal(budgetPref.channel, 'in_app');
  assert.equal(goalPref.channel, 'email');
});

test('US 66 & 71: dispatchNotification respects channel preferences and includes subject + system link', async () => {
  const sb = createMockSupabase([
    { user_id: 'u1', event_type: 'budget_warning', channel: 'in_app' },
    { user_id: 'u1', event_type: 'invoice_due', channel: 'email' },
  ]);

  let sentEmails = [];
  const mockSend = async (mail) => {
    sentEmails.push(mail);
  };

  // 1. ערוץ in_app בלבד -> לא שולח מייל
  const resInApp = await dispatchNotification({
    supabase: sb,
    userId: 'u1',
    userEmail: 'oz@example.com',
    eventType: 'budget_warning',
    title: 'אזהרת תקציב',
    message: 'הגעת ל-80%',
    sendFn: mockSend,
    baseDelayMs: 0,
  });

  assert.equal(resInApp.inAppCreated, true);
  assert.equal(resInApp.emailStatus, 'skipped');
  assert.equal(sentEmails.length, 0);

  // 2. ערוץ email -> שולח מייל עם נושא ברור וקישור למערכת
  const resEmail = await dispatchNotification({
    supabase: sb,
    userId: 'u1',
    userEmail: 'oz@example.com',
    eventType: 'invoice_due',
    title: 'חשבונית לתשלום',
    message: 'חשבונית #102 ממתינה',
    link: '/#/invoices',
    sendFn: mockSend,
    baseDelayMs: 0,
  });

  assert.equal(resEmail.emailStatus, 'sent');
  assert.equal(sentEmails.length, 1);
  assert.match(sentEmails[0].subject, /SmartBudget \| חשבונית לתשלום/);
  assert.match(sentEmails[0].text, /http:\/\/localhost:3000\/#\/invoices/);
});