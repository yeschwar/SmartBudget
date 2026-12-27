const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const categorizationRouter = require('../routes/categorization');
const {
  suggestCategory,
  normalizeMerchant,
  normalizeItems,
  containsKeyword
} = require('../services/categorySuggestion');
const { createFakeSupabase } = require('./helpers/fakeSupabase');

const CATEGORIES = [
  { id: 'c-food', name: 'מזון' },
  { id: 'c-rest', name: 'מסעדות' },
  { id: 'c-fuel', name: 'דלק' },
  { id: 'c-transport', name: 'תחבורה ציבורית' },
  { id: 'c-health', name: 'בריאות' },
  { id: 'c-fun', name: 'בילויים' },
  { id: 'c-clothes', name: 'ביגוד' },
  { id: 'c-bills', name: 'חשבונות' },
  { id: 'c-home', name: 'בית' }
];

// ==========================================
// Pure helpers
// ==========================================

describe('Category suggestion - text helpers', () => {
  it('normalizes merchant names (case, punctuation, spaces)', () => {
    assert.equal(normalizeMerchant('  Shufersal   Deal!! '), 'shufersal deal');
    assert.equal(normalizeMerchant('שופרסל-דיל, סניף 12'), 'שופרסל דיל סניף 12');
    assert.equal(normalizeMerchant(null), '');
  });

  it('accepts items as an array, as objects, or as a comma separated string', () => {
    assert.deepEqual(normalizeItems('חלב, לחם\nביצים'), ['חלב', 'לחם', 'ביצים']);
    assert.deepEqual(normalizeItems([{ description: 'Milk' }, 'Bread', '']), ['milk', 'bread']);
    assert.deepEqual(normalizeItems(undefined), []);
  });

  it('matches whole words, and longer keywords inside a word (Hebrew prefixes)', () => {
    assert.equal(containsKeyword('פז תחנת דלק', 'פז'), true);
    assert.equal(containsKeyword('הפזמון', 'פז'), false);
    assert.equal(containsKeyword('בשופרסל', 'שופרסל'), true);
  });
});

describe('Category suggestion - suggestCategory (US 470)', () => {
  it('suggests exactly one of the user categories from the merchant name', () => {
    const res = suggestCategory({ merchant: 'שופרסל דיל', categories: CATEGORIES });
    assert.equal(res.category_id, 'c-food');
    assert.equal(res.source, 'keywords');
  });

  it('uses the items when the merchant name says nothing', () => {
    const res = suggestCategory({ merchant: 'קיוסק השכונה', items: 'חלב, לחם, ביצים', categories: CATEGORIES });
    assert.equal(res.category_id, 'c-food');
  });

  it('prefers the merchant over the items', () => {
    const res = suggestCategory({ merchant: 'סונול', items: ['קפה'], categories: CATEGORIES });
    assert.equal(res.category_id, 'c-fuel');
  });

  it('returns "no category" when nothing matches or the user has no categories', () => {
    assert.equal(suggestCategory({ merchant: 'xyz', categories: CATEGORIES }).category_id, null);
    assert.equal(suggestCategory({ merchant: 'שופרסל', categories: [] }).category_id, null);
    assert.equal(suggestCategory({ merchant: 'שופרסל', categories: CATEGORIES.filter((c) => c.id !== 'c-food') }).category_id, null);
  });

  it('never suggests a category the user does not have', () => {
    const res = suggestCategory({ merchant: 'שופרסל', categories: [{ id: 'only', name: 'מסעדות' }] });
    assert.equal(res.category_id, null);
  });

  it('a learned rule wins over the keywords (US 485)', () => {
    const res = suggestCategory({
      merchant: 'שופרסל דיל',
      categories: CATEGORIES,
      learnedRules: [{ merchant_key: 'שופרסל דיל', category_id: 'c-home' }]
    });
    assert.equal(res.category_id, 'c-home');
    assert.equal(res.source, 'learned');
  });

  it('ignores a learned rule whose category was deleted', () => {
    const res = suggestCategory({
      merchant: 'שופרסל דיל',
      categories: CATEGORIES,
      learnedRules: [{ merchant_key: 'שופרסל דיל', category_id: 'deleted' }]
    });
    assert.equal(res.category_id, 'c-food');
  });

  it('is correct for at least 80% of a sample of receipts (quality requirement of US 470)', () => {
    const sample = [
      ['שופרסל דיל', '', 'c-food'],
      ['רמי לוי שיווק השקמה', 'חלב, ירקות', 'c-food'],
      ['ארומה אספרסו בר', '', 'c-rest'],
      ['דומינוס פיצה', '', 'c-rest'],
      ['סונול תחנת דלק', '', 'c-fuel'],
      ['פז יילו', 'בנזין 95', 'c-fuel'],
      ['רב קו', '', 'c-transport'],
      ['רכבת ישראל', '', 'c-transport'],
      ['סופר פארם', 'תרופה', 'c-health'],
      ['מכבי שירותי בריאות', '', 'c-health'],
      ['סינמה סיטי', 'כרטיסים לסרט', 'c-fun'],
      ['נטפליקס', '', 'c-fun'],
      ['זארה', 'חולצה', 'c-clothes'],
      ['קסטרו', 'מכנסיים', 'c-clothes'],
      ['בזק', '', 'c-bills'],
      ['חברת החשמל', '', 'c-bills'],
      ['איקאה', 'ריהוט', 'c-home'],
      ['הום סנטר', '', 'c-home'],
      ['וולט', '', 'c-rest'],
      ['חנות לא מוכרת בע"מ', '', null]
    ];
    const correct = sample.filter(
      ([merchant, items, expected]) =>
        suggestCategory({ merchant, items, categories: CATEGORIES }).category_id === expected
    ).length;
    assert.ok(correct / sample.length >= 0.8, `accuracy ${correct}/${sample.length}`);
  });
});

// ==========================================
// Routes
// ==========================================

describe('Categorization routes (US 470 / 475 / 485)', () => {
  let server;
  let base;
  let fake;

  async function call(method, path, body, userId = 'user-1') {
    const headers = { 'Content-Type': 'application/json' };
    if (userId) headers['x-user-id'] = userId;
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json() };
  }

  beforeEach(async () => {
    fake = createFakeSupabase(
      {
        expense_categories: CATEGORIES.map((c) => ({ ...c, user_id: 'user-1' })).concat([
          { id: 'other-cat', name: 'מזון', user_id: 'user-2' }
        ]),
        merchant_category_rules: []
      },
      { uniques: { merchant_category_rules: [['user_id', 'merchant_key']] } }
    );
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.supabase = fake;
      req.userId = req.headers['x-user-id'] || null;
      next();
    });
    app.use('/api/categorization', categorizationRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/api/categorization`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('requires a logged in user', async () => {
    const res = await call('POST', '/suggest', { merchant: 'שופרסל' }, null);
    assert.equal(res.status, 401);
  });

  it('suggests a category and does not save anything (US 470, 475)', async () => {
    const res = await call('POST', '/suggest', { merchant: 'שופרסל דיל' });
    assert.equal(res.status, 200);
    assert.equal(res.json.suggestion.category_id, 'c-food');
    assert.equal(fake.tables.merchant_category_rules.length, 0);
    assert.equal(fake.tables.transactions, undefined);
  });

  it('returns "no category" when nothing matches', async () => {
    const res = await call('POST', '/suggest', { merchant: 'xyz' });
    assert.equal(res.json.suggestion.category_id, null);
    assert.equal(res.json.suggestion.source, 'none');
  });

  it('rejects a request without merchant and items', async () => {
    const res = await call('POST', '/suggest', { merchant: '  ' });
    assert.equal(res.status, 400);
  });

  it('only uses the categories of the logged in user', async () => {
    const res = await call('POST', '/suggest', { merchant: 'שופרסל' }, 'user-2');
    assert.equal(res.json.suggestion.category_id, 'other-cat');
  });

  it('saves a correction and suggests it for the next receipt of the same merchant (US 485)', async () => {
    const learned = await call('POST', '/learn', { merchant: 'שופרסל דיל', category_id: 'c-home' });
    assert.equal(learned.status, 201);
    assert.equal(fake.tables.merchant_category_rules.length, 1);

    const next = await call('POST', '/suggest', { merchant: ' שופרסל  דיל!' });
    assert.equal(next.json.suggestion.category_id, 'c-home');
    assert.equal(next.json.suggestion.source, 'learned');
  });

  it('keeps one rule per merchant: a new correction replaces the old one', async () => {
    await call('POST', '/learn', { merchant: 'קיוסק', category_id: 'c-food' });
    await call('POST', '/learn', { merchant: 'קיוסק', category_id: 'c-fun' });
    assert.equal(fake.tables.merchant_category_rules.length, 1);
    assert.equal(fake.tables.merchant_category_rules[0].category_id, 'c-fun');
  });

  it('refuses to learn a category of another user or without merchant', async () => {
    assert.equal((await call('POST', '/learn', { merchant: 'x', category_id: 'other-cat' })).status, 400);
    assert.equal((await call('POST', '/learn', { merchant: '', category_id: 'c-food' })).status, 400);
    assert.equal((await call('POST', '/learn', { merchant: 'x' })).status, 400);
  });

  it('lists the learned rules with category names and resets only the own rules (US 485)', async () => {
    await call('POST', '/learn', { merchant: 'קיוסק', category_id: 'c-food' });
    fake.tables.merchant_category_rules.push({ id: 'r-other', user_id: 'user-2', merchant_key: 'x', category_id: 'other-cat' });

    const list = await call('GET', '/rules');
    assert.equal(list.json.rules.length, 1);
    assert.equal(list.json.rules[0].category_name, 'מזון');

    const reset = await call('DELETE', '/rules');
    assert.equal(reset.json.deleted, 1);
    assert.equal(fake.tables.merchant_category_rules.length, 1);
    assert.equal(fake.tables.merchant_category_rules[0].user_id, 'user-2');
  });

  it('returns a clean 500 when the database fails', async () => {
    fake.failOn('merchant_category_rules', 'select', 'db down');
    const res = await call('POST', '/suggest', { merchant: 'שופרסל' });
    assert.equal(res.status, 500);
    assert.equal(res.json.ok, false);
  });
});
