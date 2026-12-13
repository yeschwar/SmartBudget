const express = require('express');
const router = express.Router();

// ==========================================
// לוגר מובנה לתיעוד פעולות רגישות ושגיאות שרת
// ==========================================

function logGoalEvent(level, action, userId, details = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    module: 'savings-goals',
    level,
    action,
    userId: userId || 'anonymous',
    ...details
  };
  if (level === 'ERROR') {
    console.error(JSON.stringify(entry));
  } else {
    console.log(JSON.stringify(entry));
  }
}

// ==========================================
// פונקציות עזר טהורות לחישוב וולידציה (מיוצאות גם לבדיקות יחידה)
// ==========================================

function formatDateISO(dateObj) {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isValidDateString(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(dateStr);
}

function validateNewGoal(payload, referenceDate = new Date()) {
  const name = typeof payload?.name === 'string' ? payload.name.trim() : '';
  const targetAmount = Number(payload?.target_amount);
  const targetDate = payload?.target_date;

  if (!name) {
    return { valid: false, error: 'יש להזין שם ליעד החיסכון' };
  }
  if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
    return { valid: false, error: 'סכום היעד חייב להיות מספר חיובי גדול מ-0' };
  }
  if (!isValidDateString(targetDate)) {
    return { valid: false, error: 'יש להזין תאריך יעד תקין' };
  }

  const todayStr = formatDateISO(referenceDate);
  if (targetDate <= todayStr) {
    return { valid: false, error: 'תאריך היעד חייב להיות תאריך עתידי' };
  }

  return {
    valid: true,
    value: {
      name,
      target_amount: Number(targetAmount.toFixed(2)),
      target_date: targetDate
    }
  };
}

function validateEditGoal(payload) {
  const name = typeof payload?.name === 'string' ? payload.name.trim() : '';
  const targetAmount = Number(payload?.target_amount);
  const targetDate = payload?.target_date;

  if (!name) {
    return { valid: false, error: 'יש להזין שם ליעד החיסכון' };
  }
  if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
    return { valid: false, error: 'סכום היעד חייב להיות מספר חיובי גדול מ-0' };
  }
  if (!isValidDateString(targetDate)) {
    return { valid: false, error: 'יש להזין תאריך יעד תקין' };
  }

  return {
    valid: true,
    value: {
      name,
      target_amount: Number(targetAmount.toFixed(2)),
      target_date: targetDate
    }
  };
}

function validateDeposit(payload, referenceDate = new Date()) {
  const amount = Number(payload?.amount);
  const todayStr = formatDateISO(referenceDate);
  const depositDate = payload?.deposit_date || todayStr;

  if (!Number.isFinite(amount) || amount <= 0) {
    return { valid: false, error: 'סכום ההפקדה חייב להיות מספר חיובי גדול מ-0' };
  }
  if (!isValidDateString(depositDate)) {
    return { valid: false, error: 'יש להזין תאריך הפקדה תקין' };
  }
  if (depositDate > todayStr) {
    return { valid: false, error: 'תאריך ההפקדה לא יכול להיות תאריך עתידי' };
  }

  return {
    valid: true,
    value: {
      amount: Number(amount.toFixed(2)),
      deposit_date: depositDate
    }
  };
}

function calculateGoalMetrics(goal, referenceDate = new Date()) {
  const targetAmount = Number(goal.target_amount || 0);
  const currentAmount = Number(goal.current_amount || 0);
  const remainingAmount = Math.max(0, Number((targetAmount - currentAmount).toFixed(2)));
  const rawPercent = targetAmount > 0 ? (currentAmount / targetAmount) * 100 : 0;
  const progressPercent = Math.round(rawPercent * 10) / 10;
  const isAchieved = targetAmount > 0 && currentAmount >= targetAmount;
  const todayStr = formatDateISO(referenceDate);

  const isOverdue =
    !isAchieved &&
    goal.status !== 'archived' &&
    isValidDateString(goal.target_date) &&
    goal.target_date < todayStr;

  let monthsRemaining = 0;
  let monthlyRequired = 0;

  if (remainingAmount > 0 && goal.status !== 'archived' && isValidDateString(goal.target_date)) {
    const todayMidnight = new Date(`${todayStr}T00:00:00Z`);
    const targetMidnight = new Date(`${goal.target_date}T00:00:00Z`);
    const diffMs = targetMidnight.getTime() - todayMidnight.getTime();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    monthsRemaining = Math.max(1, Math.ceil(diffDays / 30));
    monthlyRequired = Number((remainingAmount / monthsRemaining).toFixed(2));
  }

  return {
    ...goal,
    target_amount: targetAmount,
    current_amount: currentAmount,
    remaining_amount: remainingAmount,
    progress_percent: progressPercent,
    is_achieved: isAchieved,
    is_overdue: isOverdue,
    months_remaining: monthsRemaining,
    monthly_required: monthlyRequired
  };
}

// ==========================================
// Middleware לאימות משתמש מחובר (בידוד נתונים)
// ==========================================

function requireUser(req, res, next) {
  if (!req.userId || !String(req.userId).trim()) {
    return res.status(401).json({ ok: false, error: 'נדרשת התחברות למערכת כדי לגשת ליעדי חיסכון' });
  }
  req.userId = String(req.userId).trim();
  next();
}

router.use(requireUser);

// ==========================================
// נקודות קצה (REST API Endpoints)
// ==========================================

// 1. שליפת כל יעדי החיסכון, ההפקדות והסיכום למשתמש המחובר
router.get('/', async (req, res) => {
  const { data: goals, error: goalsError } = await req.supabase
    .from('savings_goals')
    .select('*')
    .eq('user_id', req.userId)
    .order('created_at', { ascending: false });

  if (goalsError) {
    logGoalEvent('ERROR', 'FETCH_GOALS_FAILED', req.userId, { error: goalsError.message });
    return res.status(500).json({ ok: false, error: goalsError.message });
  }

  const { data: deposits, error: depositsError } = await req.supabase
    .from('goal_deposits')
    .select('*')
    .eq('user_id', req.userId)
    .order('deposit_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (depositsError) {
    logGoalEvent('ERROR', 'FETCH_DEPOSITS_FAILED', req.userId, { error: depositsError.message });
    return res.status(500).json({ ok: false, error: depositsError.message });
  }

  const depositsByGoal = {};
  for (const dep of deposits || []) {
    if (!depositsByGoal[dep.goal_id]) depositsByGoal[dep.goal_id] = [];
    depositsByGoal[dep.goal_id].push({
      ...dep,
      amount: Number(dep.amount)
    });
  }

  const enrichedGoals = (goals || []).map((g) => ({
    ...calculateGoalMetrics(g),
    deposits: depositsByGoal[g.id] || []
  }));

  const activeGoals = enrichedGoals.filter((g) => g.status === 'active');
  const archivedGoals = enrichedGoals.filter((g) => g.status === 'archived');

  const summary = {
    total_saved: Number(activeGoals.reduce((sum, g) => sum + g.current_amount, 0).toFixed(2)),
    total_target: Number(activeGoals.reduce((sum, g) => sum + g.target_amount, 0).toFixed(2)),
    active_count: activeGoals.length,
    achieved_count: activeGoals.filter((g) => g.is_achieved).length,
    archived_count: archivedGoals.length
  };

  res.json({ ok: true, goals: enrichedGoals, summary });
});

// 2. יצירת יעד חיסכון חדש (User Story 1)
router.post('/', async (req, res) => {
  const validation = validateNewGoal(req.body);
  if (!validation.valid) {
    return res.status(400).json({ ok: false, error: validation.error });
  }

  const { data, error } = await req.supabase
    .from('savings_goals')
    .insert([
      {
        user_id: req.userId,
        name: validation.value.name,
        target_amount: validation.value.target_amount,
        current_amount: 0,
        target_date: validation.value.target_date,
        status: 'active'
      }
    ])
    .select()
    .single();

  if (error) {
    logGoalEvent('ERROR', 'CREATE_GOAL_FAILED', req.userId, { error: error.message });
    return res.status(500).json({ ok: false, error: error.message });
  }

  logGoalEvent('INFO', 'CREATE_GOAL', req.userId, { goalId: data.id, name: data.name });

  res.status(201).json({
    ok: true,
    goal: { ...calculateGoalMetrics(data), deposits: [] }
  });
});

// 3. הפקדה ליעד חיסכון קיים ועדכון הסכום המצטבר (User Story 2)
router.post('/:id/deposits', async (req, res) => {
  const validation = validateDeposit(req.body);
  if (!validation.valid) {
    return res.status(400).json({ ok: false, error: validation.error });
  }

  const { data: existingGoal, error: fetchError } = await req.supabase
    .from('savings_goals')
    .select('*')
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .single();

  if (fetchError || !existingGoal) {
    return res.status(404).json({ ok: false, error: 'יעד החיסכון לא נמצא' });
  }

  if (existingGoal.status !== 'active') {
    return res.status(400).json({ ok: false, error: 'לא ניתן להפקיד ליעד שנסגר והועבר לארכיון' });
  }

  const { data: insertedDeposit, error: depositError } = await req.supabase
    .from('goal_deposits')
    .insert([
      {
        goal_id: existingGoal.id,
        user_id: req.userId,
        amount: validation.value.amount,
        deposit_date: validation.value.deposit_date
      }
    ])
    .select()
    .single();

  if (depositError) {
    logGoalEvent('ERROR', 'ADD_DEPOSIT_FAILED', req.userId, { goalId: existingGoal.id, error: depositError.message });
    return res.status(500).json({ ok: false, error: depositError.message });
  }

  const updatedCurrentAmount = Number(
    (Number(existingGoal.current_amount || 0) + validation.value.amount).toFixed(2)
  );

  const { data: updatedGoal, error: updateError } = await req.supabase
    .from('savings_goals')
    .update({ current_amount: updatedCurrentAmount })
    .eq('id', existingGoal.id)
    .eq('user_id', req.userId)
    .select()
    .single();

  if (updateError) {
    logGoalEvent('ERROR', 'UPDATE_GOAL_BALANCE_FAILED', req.userId, { goalId: existingGoal.id, error: updateError.message });
    return res.status(500).json({ ok: false, error: updateError.message });
  }

  logGoalEvent('INFO', 'ADD_DEPOSIT', req.userId, {
    goalId: existingGoal.id,
    depositId: insertedDeposit.id,
    amount: validation.value.amount
  });

  res.status(201).json({
    ok: true,
    deposit: { ...insertedDeposit, amount: Number(insertedDeposit.amount) },
    goal: calculateGoalMetrics(updatedGoal)
  });
});

// 4. מחיקת הפקדה שגויה ועדכון הסכום המצטבר (Undo Deposit)
router.delete('/:id/deposits/:depositId', async (req, res) => {
  const { data: existingGoal, error: goalError } = await req.supabase
    .from('savings_goals')
    .select('*')
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .single();

  if (goalError || !existingGoal) {
    return res.status(404).json({ ok: false, error: 'יעד החיסכון לא נמצא' });
  }

  if (existingGoal.status !== 'active') {
    return res.status(400).json({ ok: false, error: 'לא ניתן למחוק הפקדה מיעד סגור בארכיון' });
  }

  const { data: existingDeposit, error: depFetchError } = await req.supabase
    .from('goal_deposits')
    .select('*')
    .eq('id', req.params.depositId)
    .eq('goal_id', existingGoal.id)
    .eq('user_id', req.userId)
    .single();

  if (depFetchError || !existingDeposit) {
    return res.status(404).json({ ok: false, error: 'ההפקדה המבוקשת לא נמצאה' });
  }

  const { error: deleteError } = await req.supabase
    .from('goal_deposits')
    .delete()
    .eq('id', existingDeposit.id)
    .eq('user_id', req.userId);

  if (deleteError) {
    logGoalEvent('ERROR', 'DELETE_DEPOSIT_FAILED', req.userId, { depositId: existingDeposit.id, error: deleteError.message });
    return res.status(500).json({ ok: false, error: deleteError.message });
  }

  const updatedCurrentAmount = Math.max(
    0,
    Number((Number(existingGoal.current_amount || 0) - Number(existingDeposit.amount || 0)).toFixed(2))
  );

  const { data: updatedGoal, error: updateError } = await req.supabase
    .from('savings_goals')
    .update({ current_amount: updatedCurrentAmount })
    .eq('id', existingGoal.id)
    .eq('user_id', req.userId)
    .select()
    .single();

  if (updateError) {
    return res.status(500).json({ ok: false, error: updateError.message });
  }

  logGoalEvent('INFO', 'DELETE_DEPOSIT', req.userId, {
    goalId: existingGoal.id,
    depositId: existingDeposit.id,
    amount: Number(existingDeposit.amount)
  });

  res.json({ ok: true, goal: calculateGoalMetrics(updatedGoal) });
});

// 5. עריכת פרטי יעד חיסכון (User Story 4 - חלק א')
router.put('/:id', async (req, res) => {
  const validation = validateEditGoal(req.body);
  if (!validation.valid) {
    return res.status(400).json({ ok: false, error: validation.error });
  }

  const { data: existingGoal, error: fetchError } = await req.supabase
    .from('savings_goals')
    .select('id')
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .single();

  if (fetchError || !existingGoal) {
    return res.status(404).json({ ok: false, error: 'יעד החיסכון לא נמצא' });
  }

  const { data: updatedGoal, error: updateError } = await req.supabase
    .from('savings_goals')
    .update({
      name: validation.value.name,
      target_amount: validation.value.target_amount,
      target_date: validation.value.target_date
    })
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .select()
    .single();

  if (updateError) {
    logGoalEvent('ERROR', 'EDIT_GOAL_FAILED', req.userId, { goalId: req.params.id, error: updateError.message });
    return res.status(500).json({ ok: false, error: updateError.message });
  }

  logGoalEvent('INFO', 'EDIT_GOAL', req.userId, { goalId: req.params.id });

  res.json({ ok: true, goal: calculateGoalMetrics(updatedGoal) });
});

// 6. סגירת יעד והעברתו לארכיון (User Story 4 - חלק ב')
router.patch('/:id/close', async (req, res) => {
  const { data: existingGoal, error: fetchError } = await req.supabase
    .from('savings_goals')
    .select('id')
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .single();

  if (fetchError || !existingGoal) {
    return res.status(404).json({ ok: false, error: 'יעד החיסכון לא נמצא' });
  }

  const { data: archivedGoal, error: archiveError } = await req.supabase
    .from('savings_goals')
    .update({ status: 'archived' })
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .select()
    .single();

  if (archiveError) {
    logGoalEvent('ERROR', 'CLOSE_GOAL_FAILED', req.userId, { goalId: req.params.id, error: archiveError.message });
    return res.status(500).json({ ok: false, error: archiveError.message });
  }

  logGoalEvent('INFO', 'CLOSE_GOAL', req.userId, { goalId: req.params.id });

  res.json({ ok: true, goal: calculateGoalMetrics(archivedGoal) });
});

// 7. שחזור יעד סגור מהארכיון חזרה ליעדים פעילים
router.patch('/:id/reopen', async (req, res) => {
  const { data: existingGoal, error: fetchError } = await req.supabase
    .from('savings_goals')
    .select('id')
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .single();

  if (fetchError || !existingGoal) {
    return res.status(404).json({ ok: false, error: 'יעד החיסכון לא נמצא' });
  }

  const { data: reopenedGoal, error: reopenError } = await req.supabase
    .from('savings_goals')
    .update({ status: 'active' })
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .select()
    .single();

  if (reopenError) {
    logGoalEvent('ERROR', 'REOPEN_GOAL_FAILED', req.userId, { goalId: req.params.id, error: reopenError.message });
    return res.status(500).json({ ok: false, error: reopenError.message });
  }

  logGoalEvent('INFO', 'REOPEN_GOAL', req.userId, { goalId: req.params.id });

  res.json({ ok: true, goal: calculateGoalMetrics(reopenedGoal) });
});

// ייצוא הפונקציות הטהורות על גבי אובייקט ה-Router לצורך בדיקות יחידה
router.helpers = {
  formatDateISO,
  isValidDateString,
  validateNewGoal,
  validateEditGoal,
  validateDeposit,
  calculateGoalMetrics
};

module.exports = router;