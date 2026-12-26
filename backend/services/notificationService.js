const nodemailer = require('nodemailer');

const VALID_CHANNELS = ['in_app', 'email', 'both', 'none'];

const NOTIFICATION_EVENT_TYPES = [
  {
    event_type: 'budget_warning',
    label: 'התקרבות לתקרת תקציב (80%)',
    description: 'התראה כאשר הוצאות בקטגוריה מגיעות ל-80% מהתקרה החודשית',
    default_channel: 'both',
  },
  {
    event_type: 'budget_exceeded',
    label: 'חריגה מתקרת תקציב (100%)',
    description: 'התראה מיידית כאשר הוצאות בקטגוריה חורגות מהתקרה שהוגדרה',
    default_channel: 'both',
  },
  {
    event_type: 'goal_achieved',
    label: 'השגת יעד חיסכון',
    description: 'עדכון כאשר יעד חיסכון מגיע ל-100% מהסכום שהוגדר',
    default_channel: 'in_app',
  },
  {
    event_type: 'invoice_due',
    label: 'תזכורת חשבונית פתוחה',
    description: 'תזכורת על חשבוניות לקוחות שמועד תשלומן מתקרב או עבר',
    default_channel: 'email',
  },
  {
    event_type: 'security_alert',
    label: 'התראת אבטחה ופעילות בחשבון',
    description: 'עדכון על התחברות חדשה, שינוי סיסמה או שינוי הרשאות',
    default_channel: 'both',
  },
];

function createDefaultTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    return null;
  }
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT) || 587,
    secure: Number(SMTP_PORT) === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });
}

// שליחת מייל בפועל או מצב הדגמה (Mock) כשאין הגדרות SMTP
async function defaultSendMail({ to, subject, text, html }) {
  const transporter = createDefaultTransporter();
  if (!transporter) {
    console.log(`[EMAIL MOCK] To: ${to} | Subject: ${subject} | Body: ${text}`);
    return { mocked: true };
  }

  const from = process.env.SMTP_FROM || `SmartBudget <${process.env.SMTP_USER}>`;
  return transporter.sendMail({ from, to, subject, text, html });
}

// מנגנון אמינות (Reliability): ניסיון חוזר עד 3 פעמים לפני רישום כשל, ללא חסימת המערכת
async function sendEmailWithRetry({
  to,
  subject,
  text,
  html,
  sendFn = defaultSendMail,
  maxAttempts = 3,
  baseDelayMs = 200,
}) {
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await sendFn({ to, subject, text, html, attempt });
      return {
        ok: true,
        attempts: attempt,
        error: null,
      };
    } catch (err) {
      lastError = err;
      console.warn(
        `[EMAIL_RETRY] Attempt ${attempt}/${maxAttempts} failed for ${to}: ${err.message}`
      );
      if (attempt < maxAttempts && baseDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, baseDelayMs * attempt));
      }
    }
  }

  console.error(
    `[EMAIL_FAILED] Delivery failed after ${maxAttempts} attempts for ${to}: ${lastError?.message}`
  );
  return {
    ok: false,
    attempts: maxAttempts,
    error: lastError?.message || 'Unknown email delivery error',
  };
}

// שליפת העדפות ערוצי התראה של משתמש (משולב עם ברירות המחדל)
async function getUserPreferences(supabase, userId) {
  const { data, error } = await supabase
    .from('notification_preferences')
    .select('event_type, channel, updated_at')
    .eq('user_id', userId);

  if (error) throw new Error(error.message);

  const savedMap = new Map((data || []).map((row) => [row.event_type, row]));

  return NOTIFICATION_EVENT_TYPES.map((item) => {
    const saved = savedMap.get(item.event_type);
    return {
      event_type: item.event_type,
      label: item.label,
      description: item.description,
      channel: saved?.channel || item.default_channel,
      updated_at: saved?.updated_at || null,
    };
  });
}

// שמירת העדפות ערוצי התראה בפרופיל המשתמש
async function saveUserPreferences(supabase, userId, preferencesList) {
  if (!Array.isArray(preferencesList) || preferencesList.length === 0) {
    throw new Error('יש לשלוח רשימת העדפות תקינה');
  }

  const allowedTypes = new Set(NOTIFICATION_EVENT_TYPES.map((e) => e.event_type));
  const rowsToUpsert = [];

  for (const pref of preferencesList) {
    if (!allowedTypes.has(pref.event_type)) {
      throw new Error(`סוג התראה לא מוכר: ${pref.event_type}`);
    }
    if (!VALID_CHANNELS.includes(pref.channel)) {
      throw new Error(`ערוץ התראה לא תקין: ${pref.channel}`);
    }
    rowsToUpsert.push({
      user_id: userId,
      event_type: pref.event_type,
      channel: pref.channel,
      updated_at: new Date().toISOString(),
    });
  }

  const { error } = await supabase
    .from('notification_preferences')
    .upsert(rowsToUpsert, { onConflict: 'user_id,event_type' });

  if (error) throw new Error(error.message);

  return getUserPreferences(supabase, userId);
}

// שיגור התראה המכבד את העדפות הערוצים, כולל נושא וקישור למערכת ו-Retry במייל
async function dispatchNotification({
  supabase,
  userId,
  userEmail = null,
  eventType,
  title,
  message,
  link = '/#/transactions',
  simulateFailure = false,
  sendFn = null,
  baseDelayMs = 200,
}) {
  const prefs = await getUserPreferences(supabase, userId);
  const matchedPref = prefs.find((p) => p.event_type === eventType);
  const channel = matchedPref ? matchedPref.channel : 'both';

  if (channel === 'none') {
    return {
      ok: true,
      channel,
      inAppCreated: false,
      emailStatus: 'skipped',
      emailAttempts: 0,
      emailError: null,
      notification: null,
    };
  }

  const shouldSendInApp = channel === 'in_app' || channel === 'both';
  const shouldSendEmail = channel === 'email' || channel === 'both';

  const baseUrl = (process.env.APP_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
  const normalizedLink = link.startsWith('http')
    ? link
    : `${baseUrl}${link.startsWith('/') ? '' : '/'}${link}`;

  let emailStatus = 'skipped';
  let emailAttempts = 0;
  let emailError = null;

  if (shouldSendEmail) {
    const recipient = userEmail || `${userId}@smartbudget.local`;
    const subject = `SmartBudget | ${title}`;
    const text = `${message}\n\nלצפייה במערכת SmartBudget: ${normalizedLink}`;
    const html = `
      <div dir="rtl" style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
        <h2 style="color: #059669;">${title}</h2>
        <p>${message}</p>
        <p style="margin-top: 16px;">
          <a href="${normalizedLink}" style="background: #059669; color: #ffffff; padding: 10px 18px; border-radius: 8px; text-decoration: none; display: inline-block;">
            מעבר למערכת SmartBudget
          </a>
        </p>
      </div>
    `;

    const effectiveSendFn = simulateFailure
      ? async () => {
          throw new Error('Simulated SMTP server connection timeout');
        }
      : sendFn || defaultSendMail;

    const emailResult = await sendEmailWithRetry({
      to: recipient,
      subject,
      text,
      html,
      sendFn: effectiveSendFn,
      maxAttempts: 3,
      baseDelayMs,
    });

    emailStatus = emailResult.ok ? 'sent' : 'failed';
    emailAttempts = emailResult.attempts;
    emailError = emailResult.error;
  }

  // שומרים רשומה בטבלת ההתראות עבור תצוגה באפליקציה ו/או מעקב סטטוס שליחת מייל
  const recordToInsert = {
    user_id: userId,
    event_type: eventType,
    title,
    message,
    link: normalizedLink,
    is_read: !shouldSendInApp,
    email_status: emailStatus,
    email_attempts: emailAttempts,
    email_error: emailError,
  };

  const { data: inserted, error: insertError } = await supabase
    .from('notifications')
    .insert(recordToInsert)
    .select()
    .single();

  if (insertError) {
    console.error('[NOTIFICATION_DB_INSERT_ERROR]', insertError.message);
  }

  return {
    ok: true,
    channel,
    inAppCreated: shouldSendInApp,
    emailStatus,
    emailAttempts,
    emailError,
    notification: inserted || recordToInsert,
  };
}

module.exports = {
  VALID_CHANNELS,
  NOTIFICATION_EVENT_TYPES,
  sendEmailWithRetry,
  getUserPreferences,
  saveUserPreferences,
  dispatchNotification,
};