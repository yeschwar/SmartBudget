const test = require('node:test');
const assert = require('node:assert/strict');
const profileRouter = require('../routes/profile');

const {
  normalizeEmail,
  isValidEmail,
  validatePasswordComplexity,
  hashToken,
  generateRawToken,
} = profileRouter.helpers;

test('normalizeEmail trims whitespace and lowercases email', () => {
  assert.equal(normalizeEmail('  User.Name@Example.COM  '), 'user.name@example.com');
  assert.equal(normalizeEmail(null), '');
  assert.equal(normalizeEmail(123), '');
});

test('isValidEmail validates standard email formats and rejects invalid ones', () => {
  assert.equal(isValidEmail('oz@smartbudget.co.il'), true);
  assert.equal(isValidEmail('invalid-email'), false);
  assert.equal(isValidEmail('missing@domain'), false);
  assert.equal(isValidEmail(''), false);
});

test('validatePasswordComplexity enforces length, letter, and digit rules', () => {
  assert.equal(validatePasswordComplexity('short1').valid, false);
  assert.equal(validatePasswordComplexity('onlyletters').valid, false);
  assert.equal(validatePasswordComplexity('12345678').valid, false);
  assert.equal(validatePasswordComplexity('ValidPass1').valid, true);
  assert.equal(validatePasswordComplexity('סיסמהחזקה1').valid, true);
});

test('generateRawToken and hashToken produce deterministic SHA-256 hashes', () => {
  const token1 = generateRawToken();
  const token2 = generateRawToken();
  assert.equal(token1.length, 64);
  assert.notEqual(token1, token2);

  const hash1 = hashToken(token1);
  const hash1Again = hashToken(token1);
  assert.equal(hash1.length, 64);
  assert.equal(hash1, hash1Again);
  assert.notEqual(hash1, token1);
});