// חישוב פרמטרי עימוד אחידים לשאילתות כבדות (User Story 76)
function parsePagination(query = {}, defaults = { page: 1, limit: 20, maxLimit: 100 }) {
  const page = Math.max(1, parseInt(query.page, 10) || defaults.page);
  const rawLimit = parseInt(query.limit, 10) || defaults.limit;
  const limit = Math.min(defaults.maxLimit, Math.max(1, rawLimit));
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  return { page, limit, from, to };
}

// חישוב אחוזון 95 (P95) לזמני תגובה במילישניות
function calculateP95(latenciesMs = []) {
  if (!Array.isArray(latenciesMs) || latenciesMs.length === 0) return 0;
  const sorted = [...latenciesMs].sort((a, b) => a - b);
  const index = Math.ceil(0.95 * sorted.length) - 1;
  return Number(sorted[Math.max(0, index)].toFixed(2));
}

// שליפה מעומדת ומאונדקסת של היסטוריית תנועות (מנצלת את idx_transactions_user_date)
async function getPaginatedTransactionsReport(supabase, userId, query = {}) {
  const startNs = process.hrtime.bigint();
  const { page, limit, from, to } = parsePagination(query, { page: 1, limit: 20, maxLimit: 100 });

  let dbQuery = supabase
    .from('transactions')
    .select('id, type, amount, transaction_date, income_category, note, category_id', { count: 'exact' })
    .eq('user_id', userId)
    .order('transaction_date', { ascending: false })
    .range(from, to);

  if (query.type === 'income' || query.type === 'expense') {
    dbQuery = dbQuery.eq('type', query.type);
  }

  const { data, count, error } = await dbQuery;
  const queryDurationMs = Number((Number(process.hrtime.bigint() - startNs) / 1e6).toFixed(2));

  if (error) {
    throw new Error(error.message);
  }

  const total = count || 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    items: data || [],
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
    performance: {
      indexed: true,
      queryDurationMs,
      withinTargetSla: queryDurationMs <= 2000,
    },
  };
}

module.exports = {
  parsePagination,
  calculateP95,
  getPaginatedTransactionsReport,
};