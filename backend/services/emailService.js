const nodemailer = require('nodemailer');

function createTransporter() {
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }
  return null;
}

async function sendEmail({ to, subject, html, text }) {
  const transporter = createTransporter();
  const from = process.env.SMTP_FROM || process.env.SMTP_USER || 'no-reply@smartbudget.local';

  if (!transporter) {
    console.log('==================================================');
    console.log(`[EMAIL MOCK] To: ${to}`);
    console.log(`[EMAIL MOCK] Subject: ${subject}`);
    console.log(`[EMAIL MOCK] Body:\n${text || html}`);
    console.log('==================================================');
    return { sent: true, mocked: true };
  }

  const info = await transporter.sendMail({ from, to, subject, text, html });
  return { sent: true, mocked: false, messageId: info.messageId };
}

async function sendPasswordResetEmail(to, resetLink) {
  const subject = 'SmartBudget – איפוס סיסמה';
  const text = `שלום,\nהתקבלה בקשה לאיפוס הסיסמה שלך ב-SmartBudget.\nלחץ על הקישור הבא (תקף ל-15 דקות לשימוש חד-פעמי):\n${resetLink}\n\nאם לא ביקשת זאת, ניתן להתעלם מהודעה זו.`;
  const html = `
    <div dir="rtl" style="font-family: Arial, sans-serif; line-height: 1.6;">
      <h2>איפוס סיסמה – SmartBudget</h2>
      <p>התקבלה בקשה לאיפוס הסיסמה לחשבונך. הקישור תקף ל-<strong>15 דקות</strong> ולשימוש חד-פעמי:</p>
      <p><a href="${resetLink}" style="background:#059669;color:#fff;padding:10px 18px;text-decoration:none;border-radius:8px;display:inline-block;">איפוס סיסמה</a></p>
      <p style="font-size:12px;color:#64748b;">או העתק את הכתובת לדפדפן: ${resetLink}</p>
    </div>
  `;
  return sendEmail({ to, subject, text, html });
}

async function sendBusinessInvitationEmail(to, businessName, roleLabel, inviteLink) {
  const subject = `SmartBudget – הזמנה להצטרף לעסק "${businessName}"`;
  const text = `שלום,\nהוזמנת להצטרף לעסק "${businessName}" במערכת SmartBudget בתפקיד: ${roleLabel}.\nלאישור ההזמנה היכנס לקישור (תקף ל-48 שעות):\n${inviteLink}`;
  const html = `
    <div dir="rtl" style="font-family: Arial, sans-serif; line-height: 1.6;">
      <h2>הזמנה לצוות העסק – SmartBudget</h2>
      <p>הוזמנת להצטרף לעסק <strong>${businessName}</strong> בתפקיד <strong>${roleLabel}</strong>.</p>
      <p><a href="${inviteLink}" style="background:#059669;color:#fff;padding:10px 18px;text-decoration:none;border-radius:8px;display:inline-block;">קבלת ההזמנה והצטרפות</a></p>
      <p style="font-size:12px;color:#64748b;">הקישור תקף ל-48 שעות: ${inviteLink}</p>
    </div>
  `;
  return sendEmail({ to, subject, text, html });
}

module.exports = {
  sendEmail,
  sendPasswordResetEmail,
  sendBusinessInvitationEmail,
};