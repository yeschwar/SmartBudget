'use strict';

// Rule-based category suggestion for expenses created from receipts (Feature 4.3).
// No external or paid service: a keyword dictionary plus per-user learned rules.
// Pure helpers only (no I/O), so they are easy to unit test.

// Each group lists the category names it can map to (most specific first)
// and the keywords found in a merchant name or in the receipt items.
const KEYWORD_GROUPS = [
  {
    id: 'groceries',
    names: ['מזון', 'סופר', 'מכולת', 'אוכל', 'קניות', 'groceries', 'food'],
    keywords: [
      'שופרסל', 'רמי לוי', 'יוחננוף', 'מגה', 'ויקטורי', 'אושר עד', 'טיב טעם', 'סופר', 'מכולת', 'מינימרקט',
      'חצי חינם', 'שוק', 'shufersal', 'rami levy', 'victory', 'mega', 'supermarket', 'grocery',
      'חלב', 'לחם', 'ירקות', 'פירות', 'גבינה', 'בשר', 'עוף', 'ביצים', 'milk', 'bread', 'eggs', 'vegetables'
    ]
  },
  {
    id: 'restaurants',
    names: ['מסעדות', 'מסעדה', 'בתי קפה', 'קפה', 'אוכל בחוץ', 'restaurants', 'dining', 'cafe'],
    keywords: [
      'מסעדה', 'קפה', 'ארומה', 'גרג', 'קופי בר', 'פיצה', 'דומינו', 'מקדונלד', 'בורגר', 'סושי', 'וולט', 'תן ביס',
      'פלאפל', 'שווארמה', 'בית קפה', 'aroma', 'cafe', 'coffee', 'pizza', 'burger', 'sushi', 'wolt', 'restaurant'
    ]
  },
  {
    id: 'fuel',
    names: ['דלק', 'רכב', 'fuel', 'car', 'תחבורה'],
    keywords: [
      'פז', 'סונול', 'דלק', 'דור אלון', 'טן', 'בנזין', 'סולר', 'תחנת דלק', 'חניה', 'כביש 6', 'אגרה',
      'paz', 'sonol', 'delek', 'fuel', 'gas station', 'petrol', 'parking'
    ]
  },
  {
    id: 'transport',
    names: ['תחבורה ציבורית', 'תחבורה', 'נסיעות', 'transport', 'travel'],
    keywords: [
      'רב קו', 'אגד', 'דן', 'אקסטרה', 'גט', 'מונית', 'רכבת', 'רכבת ישראל', 'אוטובוס',
      'gett', 'uber', 'bus', 'taxi', 'train', 'rav kav'
    ]
  },
  {
    id: 'health',
    names: ['בריאות', 'רפואה', 'תרופות', 'פארם', 'health', 'pharmacy'],
    keywords: [
      'סופר פארם', 'בית מרקחת', 'פארם', 'מכבי', 'כללית', 'מאוחדת', 'לאומית', 'רופא', 'שיניים', 'רפואי', 'תרופה',
      'super pharm', 'superpharm', 'pharmacy', 'clinic', 'doctor', 'dentist'
    ]
  },
  {
    id: 'entertainment',
    names: ['בילויים', 'פנאי', 'בידור', 'תרבות', 'entertainment', 'leisure'],
    keywords: [
      'סינמה סיטי', 'יס פלאנט', 'קולנוע', 'סרט', 'נטפליקס', 'ספוטיפיי', 'הצגה', 'תיאטרון', 'מופע', 'כרטיסים',
      'netflix', 'spotify', 'cinema', 'cinema city', 'yes planet', 'theater', 'concert'
    ]
  },
  {
    id: 'clothing',
    names: ['ביגוד', 'הלבשה', 'אופנה', 'clothing', 'fashion'],
    keywords: [
      'זארה', 'קסטרו', 'פוקס', 'גולף', 'רנואר', 'אמריקן איגל', 'נעליים', 'חולצה', 'מכנסיים', 'שמלה',
      'zara', 'h&m', 'castro', 'fox', 'golf', 'renuar', 'shoes', 'shirt', 'jeans'
    ]
  },
  {
    id: 'utilities',
    names: ['חשבונות', 'חשמל', 'מים', 'אינטרנט', 'תקשורת', 'utilities', 'bills'],
    keywords: [
      'חברת החשמל', 'חשמל', 'מקורות', 'עירייה', 'ארנונה', 'בזק', 'פרטנר', 'סלקום', 'הוט', 'פלאפון',
      'partner', 'cellcom', 'bezeq', 'electric', 'water', 'internet', 'electricity'
    ]
  },
  {
    id: 'home',
    names: ['בית', 'ריהוט', 'תחזוקה', 'home', 'household'],
    keywords: [
      'איקאה', 'אייס', 'הום סנטר', 'ריהוט', 'כלי בית', 'תיקון', 'אינסטלטור', 'חשמלאי',
      'ikea', 'ace', 'home center', 'furniture'
    ]
  },
  {
    id: 'education',
    names: ['חינוך', 'לימודים', 'ספרים', 'education', 'books'],
    keywords: [
      'סטימצקי', 'צומת ספרים', 'ספר', 'שכר לימוד', 'קורס', 'אוניברסיטה', 'מכללה',
      'book', 'tuition', 'course', 'udemy'
    ]
  }
];

const MERCHANT_WEIGHT = 3;
const ITEM_WEIGHT = 1;
const MAX_TEXT_LENGTH = 200;
const MAX_ITEMS = 50;

// Lower-cases, removes punctuation and collapses spaces. Keeps Hebrew letters, Latin letters, digits and "&".
function normalizeText(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}&\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT_LENGTH);
}

// The key under which a learned correction is stored for a merchant.
function normalizeMerchant(value) {
  return normalizeText(value);
}

// Items can be an array or a comma / newline separated string.
function normalizeItems(items) {
  let list = [];
  if (Array.isArray(items)) list = items;
  else if (typeof items === 'string') list = items.split(/[,\n;]/);
  return list
    .map((item) => normalizeText(typeof item === 'object' && item ? item.description || item.name : item))
    .filter(Boolean)
    .slice(0, MAX_ITEMS);
}

// A keyword matches as a whole word / phrase; longer keywords may also match inside a word
// (Hebrew prefixes such as "ב" or "ל" are attached to the word).
function containsKeyword(text, keyword) {
  const k = normalizeText(keyword);
  if (!k || !text) return false;
  if ((` ${text} `).includes(` ${k} `)) return true;
  return k.length >= 4 && text.includes(k);
}

function scoreGroups(merchant, items) {
  const merchantText = normalizeText(merchant);
  const itemTexts = normalizeItems(items);
  return KEYWORD_GROUPS.map((group) => {
    let score = 0;
    for (const keyword of group.keywords) {
      if (containsKeyword(merchantText, keyword)) score += MERCHANT_WEIGHT;
      for (const itemText of itemTexts) {
        if (containsKeyword(itemText, keyword)) score += ITEM_WEIGHT;
      }
    }
    return { group, score };
  }).filter((entry) => entry.score > 0);
}

// Finds the user's own category that corresponds to a keyword group.
function findUserCategory(group, categories) {
  const prepared = (categories || []).map((cat) => ({ cat, name: normalizeText(cat.name) }));
  for (const wanted of group.names) {
    const w = normalizeText(wanted);
    const exact = prepared.find((p) => p.name === w);
    if (exact) return exact.cat;
  }
  for (const wanted of group.names) {
    const w = normalizeText(wanted);
    if (w.length < 3) continue;
    const partial = prepared.find((p) => p.name.includes(w) || (p.name.length >= 3 && w.includes(p.name)));
    if (partial) return partial.cat;
  }
  return null;
}

// Returns exactly one suggested category (one of the user's categories) or "no category".
// learnedRules: [{ merchant_key, category_id }]. A rule learned from a user correction always wins.
function suggestCategory({ merchant, items, categories, learnedRules } = {}) {
  const cats = Array.isArray(categories) ? categories : [];
  const none = { category_id: null, category_name: null, source: 'none' };
  if (cats.length === 0) return none;

  const key = normalizeMerchant(merchant);
  if (key) {
    const rule = (learnedRules || []).find((r) => r.merchant_key === key);
    if (rule) {
      const cat = cats.find((c) => c.id === rule.category_id);
      if (cat) return { category_id: cat.id, category_name: cat.name, source: 'learned' };
    }
  }

  const scored = scoreGroups(merchant, items).sort((a, b) => b.score - a.score);
  for (const entry of scored) {
    const cat = findUserCategory(entry.group, cats);
    if (cat) return { category_id: cat.id, category_name: cat.name, source: 'keywords' };
  }
  return none;
}

module.exports = {
  KEYWORD_GROUPS,
  normalizeText,
  normalizeMerchant,
  normalizeItems,
  containsKeyword,
  suggestCategory
};
