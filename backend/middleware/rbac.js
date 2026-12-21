const ROLE_HIERARCHY = {
  owner: 3,
  manager: 2,
  employee: 1,
};

const ROLE_LABELS_HE = {
  owner: 'בעלים (Owner)',
  manager: 'מנהל (Manager)',
  employee: 'עובד (Employee)',
};

// רישום אירוע ביומן האבטחה (security_audit_logs)
async function logSecurityEvent(supabase, { userId, action, resource, details }) {
  try {
    await supabase.from('security_audit_logs').insert({
      user_id: userId || null,
      action,
      resource,
      details: details || null,
    });
  } catch (err) {
    console.error('Audit log insert failed:', err.message);
  }
}

// Middleware לאכיפת חברות בעסק, מניעת IDOR ובדיקת הרשאות לפי תפקיד
function requireBusinessRole(allowedRoles = ['owner', 'manager', 'employee']) {
  return async (req, res, next) => {
    const userId = req.userId;
    const businessId = req.params.businessId || req.body?.businessId;

    if (!userId) {
      return res.status(401).json({ ok: false, error: 'יש להתחבר למערכת כדי לבצע פעולה זו' });
    }

    if (!businessId) {
      return res.status(400).json({ ok: false, error: 'חסר מזהה עסק בבקשה' });
    }

    try {
      const { data: membership, error } = await req.supabase
        .from('business_members')
        .select('id, business_id, user_id, role')
        .eq('business_id', businessId)
        .eq('user_id', userId)
        .maybeSingle();

      // חסימת IDOR: המשתמש אינו חבר בעסק המבוקש
      if (error || !membership) {
        await logSecurityEvent(req.supabase, {
          userId,
          action: 'IDOR_ACCESS_BLOCKED',
          resource: `business:${businessId}`,
          details: `ניסיון גישה ללא חברות לנתיב ${req.method} ${req.originalUrl}`,
        });
        return res.status(403).json({
          ok: false,
          code: 'IDOR_FORBIDDEN',
          error: 'גישה נדחתה (403): אין לך הרשאה לצפות או לפעול בעסק זה.',
        });
      }

      // אכיפת RBAC: המשתמש חבר בעסק, אך תפקידו אינו מורשה לפעולה זו
      if (!allowedRoles.includes(membership.role)) {
        await logSecurityEvent(req.supabase, {
          userId,
          action: 'RBAC_PERMISSION_DENIED',
          resource: `business:${businessId}`,
          details: `תפקיד נוכחי: ${membership.role}, נדרש: [${allowedRoles.join(', ')}] בנתיב ${req.method} ${req.originalUrl}`,
        });
        return res.status(403).json({
          ok: false,
          code: 'RBAC_FORBIDDEN',
          error: `אין הרשאה (403): פעולה זו מותרת רק עבור ${allowedRoles.map((r) => ROLE_LABELS_HE[r] || r).join(' או ')}.`,
        });
      }

      req.membership = membership;
      next();
    } catch (err) {
      console.error('RBAC middleware exception:', err.message);
      return res.status(500).json({ ok: false, error: 'שגיאת שרת באימות הרשאות' });
    }
  };
}

function hasRolePrivilege(userRole, requiredRole) {
  return (ROLE_HIERARCHY[userRole] || 0) >= (ROLE_HIERARCHY[requiredRole] || 99);
}

module.exports = {
  ROLE_HIERARCHY,
  ROLE_LABELS_HE,
  logSecurityEvent,
  requireBusinessRole,
  hasRolePrivilege,
};