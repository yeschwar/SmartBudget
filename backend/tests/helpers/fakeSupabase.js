'use strict';

// Small in-memory stand-in for the Supabase client, used only by the unit tests.
// Supports the subset of the query builder that the routes use:
// select / insert / update / delete / upsert, eq / neq / in / gt / gte / lt / lte / is,
// order, limit, single, maybeSingle.

function createFakeSupabase(initial = {}, options = {}) {
  const tables = {};
  for (const [name, rows] of Object.entries(initial)) {
    tables[name] = rows.map((r) => ({ ...r }));
  }
  const uniques = options.uniques || {}; // { tableName: [['col1', 'col2'], ...] }
  const failures = {}; // { 'table:op': errorMessage }
  let seq = 0;

  function rowsOf(name) {
    if (!tables[name]) tables[name] = [];
    return tables[name];
  }

  function violatesUnique(name, candidate, ignoreRow) {
    return (uniques[name] || []).some((cols) =>
      rowsOf(name).some((r) => r !== ignoreRow && cols.every((c) => r[c] === candidate[c]))
    );
  }

  function from(name) {
    const filters = [];
    let op = 'select';
    let payload = null;
    let upsertOpts = {};
    let orderBy = null;
    let limitN = null;
    let wantRows = false;
    let one = null;

    const b = {
      select() { wantRows = true; return b; },
      insert(data) { op = 'insert'; payload = data; return b; },
      update(patch) { op = 'update'; payload = patch; return b; },
      delete() { op = 'delete'; return b; },
      upsert(data, opts) { op = 'upsert'; payload = data; upsertOpts = opts || {}; return b; },
      eq(col, val) { filters.push((r) => r[col] === val); return b; },
      neq(col, val) { filters.push((r) => r[col] !== val); return b; },
      in(col, vals) { filters.push((r) => vals.includes(r[col])); return b; },
      gt(col, val) { filters.push((r) => r[col] > val); return b; },
      gte(col, val) { filters.push((r) => r[col] >= val); return b; },
      lt(col, val) { filters.push((r) => r[col] < val); return b; },
      lte(col, val) { filters.push((r) => r[col] <= val); return b; },
      is(col, val) { filters.push((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val)); return b; },
      order(col, o) { orderBy = { col, asc: !o || o.ascending !== false }; return b; },
      limit(n) { limitN = n; return b; },
      single() { one = 'single'; return b; },
      maybeSingle() { one = 'maybe'; return b; },
      then(resolve, reject) {
        try { resolve(run()); } catch (e) { reject(e); }
      }
    };

    function shape(list) {
      let out = list.map((r) => ({ ...r }));
      if (orderBy) {
        out.sort((a, c) => (a[orderBy.col] < c[orderBy.col] ? -1 : a[orderBy.col] > c[orderBy.col] ? 1 : 0));
        if (!orderBy.asc) out.reverse();
      }
      if (limitN !== null) out = out.slice(0, limitN);
      if (one === 'single') {
        return out.length === 1
          ? { data: out[0], error: null }
          : { data: null, error: { message: 'no single row' } };
      }
      if (one === 'maybe') return { data: out[0] || null, error: null };
      return { data: out, error: null };
    }

    function newRow(item) {
      seq += 1;
      return { id: `id-${seq}`, created_at: new Date().toISOString(), ...item };
    }

    function run() {
      const failure = failures[`${name}:${op}`];
      if (failure) return { data: null, error: { message: failure } };
      const rows = rowsOf(name);
      const match = (r) => filters.every((f) => f(r));

      if (op === 'insert') {
        const created = [];
        for (const item of [].concat(payload)) {
          const row = newRow(item);
          if (violatesUnique(name, row, null)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
          rows.push(row);
          created.push(row);
        }
        return wantRows ? shape(created) : { data: null, error: null };
      }

      if (op === 'upsert') {
        const keys = String(upsertOpts.onConflict || 'id').split(',').map((s) => s.trim());
        const touched = [];
        for (const item of [].concat(payload)) {
          const existing = rows.find((r) => keys.every((k) => r[k] === item[k]));
          if (existing) {
            if (!upsertOpts.ignoreDuplicates) Object.assign(existing, item);
            touched.push(existing);
          } else {
            const row = newRow(item);
            rows.push(row);
            touched.push(row);
          }
        }
        return wantRows ? shape(touched) : { data: null, error: null };
      }

      if (op === 'update') {
        const hit = rows.filter(match);
        for (const r of hit) {
          const next = { ...r, ...payload };
          if (violatesUnique(name, next, r)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
          Object.assign(r, payload);
        }
        return wantRows ? shape(hit) : { data: null, error: null };
      }

      if (op === 'delete') {
        const hit = rows.filter(match);
        tables[name] = rows.filter((r) => !hit.includes(r));
        return wantRows ? shape(hit) : { data: null, error: null };
      }

      return shape(rows.filter(match));
    }

    return b;
  }

  return {
    from,
    tables,
    failOn(table, operation, message = 'forced failure') { failures[`${table}:${operation}`] = message; },
    clearFailures() { for (const k of Object.keys(failures)) delete failures[k]; }
  };
}

module.exports = { createFakeSupabase };
