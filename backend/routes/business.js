const express = require('express');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const { sendBusinessInvitationEmail } = require('../services/emailService');
const {
  ROLE_LABELS_HE,
  logSecurityEvent,
  requireBusinessRole,
} = require('../middleware/rbac');

const router = express.Router();

function getAdminClient() {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is missing');
  }
  return createClient(process.env.SUPABASE_URL, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(raw) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function isValidEmail(email) {
  return email.length > 0 && email.length <= 254 && EMAIL_REGEX.test(email);
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

function generateRawToken() {
  return crypto.randomBytes(32).toString('hex');
}

// ==========================================
// שליפת כל העסקים שהמשתמש המחובר חבר בהם
// ==========================================
router.get('/', async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'משתמש לא מחובר' });
  }

  try {
    const { data: memberships, error } = await req.supabase
      .from('business_members')
      .select('business_id, role, created_at, businesses ( id, name, owner_id, created_at )')
      .eq('user_id', req.userId)
      .order('created_at', { ascending: true });

    if (error) {
      return res.status(500).json({ ok: false, error: 'שגיאה בטעינת רשימת העסקים' });
    }

    const list = (memberships || [])
      .filter((m) => m.businesses)
      .map((m) => ({
        id: m.businesses.id,
        name: m.businesses.name,
        owner_id: m.businesses.owner_id,
        role: m.role,
        role_label: ROLE_LABELS_HE[m.role] || m.role,
        joined_at: m.created_at,
      }));

    return res.json({ ok: true, businesses: list });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'שגיאת שרת בשליפת עסקים' });
  }
});

// ==========================================
// US 5.3.1: הקמת עסק חדש והגדרת היוצר כ-Owner
// ==========================================
router.post('/', async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'משתמש לא מחובר' });
  }

  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (name.length < 2 || name.length > 80) {
    return res.status(400).json({ ok: false, error: 'שם העסק חייב להכיל בין 2 ל-80 תווים' });
  }

  try {
    const { data: business, error: bizErr } = await req.supabase
      .from('businesses')
      .insert({ name, owner_id: req.userId })
      .select()
      .single();

    if (bizErr || !business) {
      return res.status(500).json({ ok: false, error: 'יצירת העסק נכשלה' });
    }

    const { error: memErr } = await req.supabase.from('business_members').insert({
      business_id: business.id,
      user_id: req.userId,
      role: 'owner',
    });

    if (memErr) {
      return res.status(500).json({ ok: false, error: 'שיוך הבעלים לעסק נכשל' });
    }

    await logSecurityEvent(req.supabase, {
      userId: req.userId,
      action: 'BUSINESS_CREATED',
      resource: `business:${business.id}`,
      details: `הוקם עסק חדש: "${name}"`,
    });

    return res.status(201).json({
      ok: true,
      message: `העסק "${name}" הוקם בהצלחה והוגדרת כבעלים.`,
      business: { ...business, role: 'owner', role_label: ROLE_LABELS_HE.owner },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'שגיאת שרת בהקמת עסק' });
  }
});

// ==========================================
// US 5.3.1 + 5.3.4: שליפת פרטי עסק, חברי צוות והזמנות ממתינות (מוגן מ-IDOR)
// ==========================================
router.get('/:businessId', requireBusinessRole(['owner', 'manager', 'employee']), async (req, res) => {
  const { businessId } = req.params;

  try {
    const { data: business } = await req.supabase
      .from('businesses')
      .select('*')
      .eq('id', businessId)
      .single();

    const { data: members } = await req.supabase
      .from('business_members')
      .select('id, user_id, role, created_at')
      .eq('business_id', businessId)
      .order('created_at', { ascending: true });

    // השלמת אימייל ושם מלא לכל חבר צוות
    const userIds = (members || []).map((m) => m.user_id);
    const { data: profiles } = await req.supabase
      .from('user_profiles')
      .select('user_id, full_name')
      .in('user_id', userIds.length ? userIds : ['none']);

    const profileMap = new Map((profiles || []).map((p) => [p.user_id, p.full_name]));

    let authUsersMap = new Map();
    try {
      const admin = getAdminClient();
      const { data: listData } = await admin.auth.admin.listUsers({ perPage: 1000 });
      authUsersMap = new Map((listData?.users || []).map((u) => [u.id, u.email]));
    } catch (e) {
      // גיבוי אם מפתח Admin לא זמין
    }

    const enrichedMembers = (members || []).map((m) => ({
      id: m.id,
      user_id: m.user_id,
      email: authUsersMap.get(m.user_id) || m.user_id,
      full_name: profileMap.get(m.user_id) || '',
      role: m.role,
      role_label: ROLE_LABELS_HE[m.role] || m.role,
      created_at: m.created_at,
    }));

    // הזמנות ממתינות מוצגות למנהלים ולבעלים בלבד
    let pendingInvitations = [];
    if (['owner', 'manager'].includes(req.membership.role)) {
      const { data: invites } = await req.supabase
        .from('business_invitations')
        .select('id, email, role, expires_at, created_at')
        .eq('business_id', businessId)
        .is('accepted_at', null)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false });

      pendingInvitations = (invites || []).map((inv) => ({
        ...inv,
        role_label: ROLE_LABELS_HE[inv.role] || inv.role,
      }));
    }

    return res.json({
      ok: true,
      business,
      myRole: req.membership.role,
      members: enrichedMembers,
      pendingInvitations,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'שגיאה בטעינת נתוני העסק' });
  }
});

// ==========================================
// US 5.3.2: הזמנת משתמש לעסק במייל (Owner / Manager בלבד)
// ==========================================
router.post('/:businessId/invite', requireBusinessRole(['owner', 'manager']), async (req, res) => {
  const { businessId } = req.params;
  const email = normalizeEmail(req.body?.email);
  const role = req.body?.role === 'manager' ? 'manager' : 'employee';

  if (!isValidEmail(email)) {
    return res.status(400).json({ ok: false, error: 'יש להזין כתובת אימייל תקינה' });
  }

  // מנהל יכול להזמין עובדים בלבד; בעלים יכול להזמין גם מנהלים
  if (req.membership.role === 'manager' && role === 'manager') {
    return res.status(403).json({
      ok: false,
      error: 'מנהל רשאי להזמין עובדים בלבד. רק בעל העסק רשאי להזמין מנהל.',
    });
  }

  try {
    const { data: business } = await req.supabase
      .from('businesses')
      .select('name')
      .eq('id', businessId)
      .single();

    const rawToken = generateRawToken();
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

    const { error: invErr } = await req.supabase.from('business_invitations').insert({
      business_id: businessId,
      email,
      role,
      token_hash: tokenHash,
      expires_at: expiresAt,
    });

    if (invErr) {
      return res.status(500).json({ ok: false, error: 'שגיאה ביצירת ההזמנה' });
    }

    const baseUrl = (process.env.APP_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
    const inviteLink = `${baseUrl}/?inviteToken=${rawToken}`;
    const roleLabel = ROLE_LABELS_HE[role] || role;

    await sendBusinessInvitationEmail(email, business?.name || 'SmartBudget', roleLabel, inviteLink);

    await logSecurityEvent(req.supabase, {
      userId: req.userId,
      action: 'MEMBER_INVITED',
      resource: `business:${businessId}`,
      details: `נשלחה הזמנה אל ${email} בתפקיד ${role}`,
    });

    return res.status(201).json({
      ok: true,
      message: `הזמנה נשלחה בהצלחה לכתובת ${email} (${roleLabel}).`,
    });
  } catch (err) {
    console.error('invite error:', err.message);
    return res.status(500).json({ ok: false, error: 'שגיאת שרת בשליחת ההזמנה' });
  }
});

// ==========================================
// US 5.3.2: קבלת הזמנה לעסק דרך הקישור במייל
// ==========================================
router.post('/invitations/accept', async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'יש להתחבר למערכת לפני אישור ההזמנה' });
  }

  const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!rawToken) {
    return res.status(400).json({ ok: false, error: 'קישור ההזמנה אינו תקין' });
  }

  try {
    const tokenHash = hashToken(rawToken);
    const { data: invite, error: fetchErr } = await req.supabase
      .from('business_invitations')
      .select('*, businesses ( name )')
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (fetchErr || !invite) {
      return res.status(400).json({ ok: false, error: 'קישור ההזמנה אינו תקף' });
    }
    if (invite.accepted_at) {
      return res.status(400).json({ ok: false, error: 'הזמנה זו כבר אושרה בעבר' });
    }
    if (new Date(invite.expires_at) <= new Date()) {
      return res.status(400).json({ ok: false, error: 'פג תוקפה של ההזמנה (48 שעות). בקש הזמנה חדשה.' });
    }

    // אימות שהמשתמש המחובר הוא בעל כתובת האימייל שאליה נשלחה ההזמנה
    const admin = getAdminClient();
    const { data: userData } = await admin.auth.admin.getUserById(req.userId);
    const currentUserEmail = normalizeEmail(userData?.user?.email);

    if (currentUserEmail && currentUserEmail !== normalizeEmail(invite.email)) {
      await logSecurityEvent(req.supabase, {
        userId: req.userId,
        action: 'INVITE_EMAIL_MISMATCH',
        resource: `business:${invite.business_id}`,
        details: `משתמש ${currentUserEmail} ניסה לממש הזמנה שיועדה אל ${invite.email}`,
      });
      return res.status(403).json({
        ok: false,
        error: `הזמנה זו מיועדת לכתובת ${invite.email}, אך אתה מחובר כעת עם ${currentUserEmail}.`,
      });
    }

    // צירוף המשתמש לעסק (או עדכון תפקיד אם כבר היה חבר)
    await req.supabase.from('business_members').upsert(
      {
        business_id: invite.business_id,
        user_id: req.userId,
        role: invite.role,
      },
      { onConflict: 'business_id,user_id' }
    );

    await req.supabase
      .from('business_invitations')
      .update({ accepted_at: new Date().toISOString() })
      .eq('id', invite.id);

    await logSecurityEvent(req.supabase, {
      userId: req.userId,
      action: 'INVITATION_ACCEPTED',
      resource: `business:${invite.business_id}`,
      details: `הצטרף לעסק בתפקיד ${invite.role}`,
    });

    return res.json({
      ok: true,
      message: `הצטרפת בהצלחה לעסק "${invite.businesses?.name || ''}" בתפקיד ${ROLE_LABELS_HE[invite.role] || invite.role}!`,
      businessId: invite.business_id,
    });
  } catch (err) {
    console.error('accept invitation error:', err.message);
    return res.status(500).json({ ok: false, error: 'שגיאת שרת באישור ההזמנה' });
  }
});

// ==========================================
// US 5.3.1 + 5.3.3: שינוי תפקיד של חבר צוות (Owner בלבד)
// ==========================================
router.put('/:businessId/members/:memberId/role', requireBusinessRole(['owner']), async (req, res) => {
  const { businessId, memberId } = req.params;
  const newRole = req.body?.role;

  if (!['manager', 'employee'].includes(newRole)) {
    return res.status(400).json({ ok: false, error: 'תפקיד לא תקין (ניתן לבחור manager או employee)' });
  }

  try {
    const { data: targetMember } = await req.supabase
      .from('business_members')
      .select('*')
      .eq('id', memberId)
      .eq('business_id', businessId)
      .maybeSingle();

    if (!targetMember) {
      return res.status(404).json({ ok: false, error: 'חבר הצוות לא נמצא בעסק זה' });
    }
    if (targetMember.role === 'owner') {
      return res.status(400).json({ ok: false, error: 'לא ניתן לשנות את תפקיד בעל העסק' });
    }

    await req.supabase
      .from('business_members')
      .update({ role: newRole })
      .eq('id', memberId);

    await logSecurityEvent(req.supabase, {
      userId: req.userId,
      action: 'MEMBER_ROLE_CHANGED',
      resource: `business:${businessId}`,
      details: `תפקיד משתמש ${targetMember.user_id} שונה מ-${targetMember.role} ל-${newRole}`,
    });

    return res.json({ ok: true, message: 'התפקיד עודכן בהצלחה' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'שגיאת שרת בעדכון תפקיד' });
  }
});

// ==========================================
// US 5.3.1 + 5.3.3: הסרת חבר צוות מהעסק (Owner בלבד)
// ==========================================
router.delete('/:businessId/members/:memberId', requireBusinessRole(['owner']), async (req, res) => {
  const { businessId, memberId } = req.params;

  try {
    const { data: targetMember } = await req.supabase
      .from('business_members')
      .select('*')
      .eq('id', memberId)
      .eq('business_id', businessId)
      .maybeSingle();

    if (!targetMember) {
      return res.status(404).json({ ok: false, error: 'חבר הצוות לא נמצא בעסק זה' });
    }
    if (targetMember.role === 'owner') {
      return res.status(400).json({ ok: false, error: 'לא ניתן להסיר את בעל העסק' });
    }

    await req.supabase.from('business_members').delete().eq('id', memberId);

    await logSecurityEvent(req.supabase, {
      userId: req.userId,
      action: 'MEMBER_REMOVED',
      resource: `business:${businessId}`,
      details: `משתמש ${targetMember.user_id} הוסר מהעסק`,
    });

    return res.json({ ok: true, message: 'חבר הצוות הוסר מהעסק בהצלחה' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'שגיאת שרת בהסרת חבר צוות' });
  }
});

// ==========================================
// US 5.3.4: שליפת יומן אבטחה (Audit Logs) עבור Owner בלבד
// ==========================================
router.get('/:businessId/audit-logs', requireBusinessRole(['owner']), async (req, res) => {
  const { businessId } = req.params;

  try {
    const { data: logs, error } = await req.supabase
      .from('security_audit_logs')
      .select('*')
      .eq('resource', `business:${businessId}`)
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      return res.status(500).json({ ok: false, error: 'שגיאה בטעינת יומן האבטחה' });
    }

    return res.json({ ok: true, logs: logs || [] });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'שגיאת שרת בשליפת יומן אבטחה' });
  }
});

router.helpers = {
  normalizeEmail,
  isValidEmail,
  hashToken,
  generateRawToken,
};

module.exports = router;