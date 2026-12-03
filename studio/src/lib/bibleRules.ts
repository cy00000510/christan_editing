import type { Suggestion } from '@/types';

export interface BibleBookEntry {
  name: string;
  abbrev: string;
}

// Canonical 66 Protestant Bible books and their standard Korean abbreviations
// matching studio/public/default_terms.json ('성경 66권').
export const BIBLE_BOOKS: readonly BibleBookEntry[] = [
  { name: '창세기', abbrev: '창' },
  { name: '출애굽기', abbrev: '출' },
  { name: '레위기', abbrev: '레' },
  { name: '민수기', abbrev: '민' },
  { name: '신명기', abbrev: '신' },
  { name: '여호수아', abbrev: '수' },
  { name: '사사기', abbrev: '삿' },
  { name: '룻기', abbrev: '룻' },
  { name: '사무엘상', abbrev: '삼상' },
  { name: '사무엘하', abbrev: '삼하' },
  { name: '열왕기상', abbrev: '왕상' },
  { name: '열왕기하', abbrev: '왕하' },
  { name: '역대상', abbrev: '대상' },
  { name: '역대하', abbrev: '대하' },
  { name: '에스라', abbrev: '스' },
  { name: '느헤미야', abbrev: '느' },
  { name: '에스더', abbrev: '에' },
  { name: '욥기', abbrev: '욥' },
  { name: '시편', abbrev: '시' },
  { name: '잠언', abbrev: '잠' },
  { name: '전도서', abbrev: '전' },
  { name: '아가', abbrev: '아' },
  { name: '이사야', abbrev: '사' },
  { name: '예레미야', abbrev: '렘' },
  { name: '예레미야애가', abbrev: '애' },
  { name: '에스겔', abbrev: '겔' },
  { name: '다니엘', abbrev: '단' },
  { name: '호세아', abbrev: '호' },
  { name: '요엘', abbrev: '욜' },
  { name: '아모스', abbrev: '암' },
  { name: '오바댜', abbrev: '옵' },
  { name: '요나', abbrev: '욘' },
  { name: '미가', abbrev: '미' },
  { name: '나훔', abbrev: '나' },
  { name: '하박국', abbrev: '합' },
  { name: '스바냐', abbrev: '습' },
  { name: '학개', abbrev: '학' },
  { name: '스가랴', abbrev: '슥' },
  { name: '말라기', abbrev: '말' },
  { name: '마태복음', abbrev: '마' },
  { name: '마가복음', abbrev: '막' },
  { name: '누가복음', abbrev: '눅' },
  { name: '요한복음', abbrev: '요' },
  { name: '사도행전', abbrev: '행' },
  { name: '로마서', abbrev: '롬' },
  { name: '고린도전서', abbrev: '고전' },
  { name: '고린도후서', abbrev: '고후' },
  { name: '갈라디아서', abbrev: '갈' },
  { name: '에베소서', abbrev: '엡' },
  { name: '빌립보서', abbrev: '빌' },
  { name: '골로새서', abbrev: '골' },
  { name: '데살로니가전서', abbrev: '살전' },
  { name: '데살로니가후서', abbrev: '살후' },
  { name: '디모데전서', abbrev: '딤전' },
  { name: '디모데후서', abbrev: '딤후' },
  { name: '디도서', abbrev: '딛' },
  { name: '빌레몬서', abbrev: '몬' },
  { name: '히브리서', abbrev: '히' },
  { name: '야고보서', abbrev: '약' },
  { name: '베드로전서', abbrev: '벧전' },
  { name: '베드로후서', abbrev: '벧후' },
  { name: '요한일서', abbrev: '요일' },
  { name: '요한이서', abbrev: '요이' },
  { name: '요한삼서', abbrev: '요삼' },
  { name: '유다서', abbrev: '유' },
  { name: '요한계시록', abbrev: '계' },
] as const;

export const BIBLE_BOOK_ABBREVIATIONS = new Set<string>(
  BIBLE_BOOKS.map((b) => b.abbrev)
);

export const BIBLE_BOOK_NAMES = new Set<string>(
  BIBLE_BOOKS.map((b) => b.name)
);

const WORD_CHAR_RE = /[\uAC00-\uD7A3\u3131-\u318Ea-zA-Z0-9]/;
const KOREAN_PARTICLE_CHAIN_RE =
  /^(?:에서도|에서만|에서부터|에서|에게로|에게도|에게만|에게|께서는|께서|께|으로는|으로도|으로만|으로|까지는|까지도|까지|부터는|부터|마저|조차|처럼|같이|보다|이라는|이라고|이라|이라는|이며|이고|이다|이나|이란|랑|이랑|은|는|이|가|을|를|의|에|로|와|과|도|만)+(?![\uAC00-\uD7A3\u3131-\u318Ea-zA-Z0-9])/;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isWordBoundaryChar(ch: string | undefined): boolean {
  return !ch || !WORD_CHAR_RE.test(ch);
}

/**
 * Checks whether a short (<=2 char) dictionary misspelling match is at a valid
 * Korean token boundary (left boundary clear; right boundary clear or followed
 * by a Korean particle chain).
 */
export function isShortMisspellingMatchValid(
  text: string,
  start: number,
  end: number
): boolean {
  if (!isWordBoundaryChar(text[start - 1])) {
    return false;
  }
  const after = text.slice(end);
  if (isWordBoundaryChar(after[0])) {
    return true;
  }
  return KOREAN_PARTICLE_CHAIN_RE.test(after);
}

const ALL_BOOK_TOKENS = Array.from(
  new Set([
    ...BIBLE_BOOKS.map((b) => b.name),
    ...BIBLE_BOOKS.map((b) => b.abbrev),
  ])
).sort((a, b) => b.length - a.length);

const BOOK_ALTERNATION = ALL_BOOK_TOKENS.map(escapeRegex).join('|');

// Matches either "Book 3:16[-18|, 18]" or "Book 3장 16절[-18절]" (and 시편 "23편 1절")
const BIBLE_REF_REGEX = new RegExp(
  `(${BOOK_ALTERNATION})\\s*(\\d{1,3})\\s*(?::\\s*(\\d{1,3}(?:\\s*[-~]\\s*\\d{1,3}(?:\\s*:\\s*\\d{1,3})?|\\s*,\\s*\\d{1,3}(?:\\s*[-~]\\s*\\d{1,3})?)*)|(장|편)\\s*(\\d{1,3}(?:\\s*[-~]\\s*\\d{1,3}|\\s*,\\s*\\d{1,3})*)\\s*절)`,
  'g'
);

export interface TextRange {
  start: number;
  end: number;
}

export interface BibleReferenceMatch extends TextRange {
  raw: string;
  normalized: string;
  book: string;
  isAbbreviation: boolean;
}

export interface ProtectedBibleQuote extends TextRange {
  quoteText: string;
  reference: BibleReferenceMatch;
}

export function rangesOverlap(a: TextRange, b: TextRange): boolean {
  return a.start < b.end && a.end > b.start;
}

/**
 * Finds all Bible chapter:verse (or N장 N절 / N편 N절) references in text.
 * Requires a non-word left boundary so ordinary words ending in a 1-char
 * abbreviation (e.g. '점수 1:2', '행사 1:2') are never misidentified.
 */
export function findBibleReferences(text: string): BibleReferenceMatch[] {
  const matches: BibleReferenceMatch[] = [];
  BIBLE_REF_REGEX.lastIndex = 0;

  let m: RegExpExecArray | null;
  while ((m = BIBLE_REF_REGEX.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;

    if (!isWordBoundaryChar(text[start - 1])) {
      continue;
    }
    if (text[end] && /\d/.test(text[end])) {
      continue;
    }

    const book = m[1];
    const chapterStr = m[2];
    const chapterNum = Number.parseInt(chapterStr, 10);
    if (chapterNum < 1 || chapterNum > 150) {
      continue;
    }

    const colonVerseRest = m[3];
    const unit = m[4];
    const unitVerseRest = m[5];

    const firstVerseStr = (colonVerseRest || unitVerseRest || '').match(/^\d+/)?.[0];
    const firstVerseNum = firstVerseStr ? Number.parseInt(firstVerseStr, 10) : 0;
    if (firstVerseNum < 1 || firstVerseNum > 176) {
      continue;
    }

    let normalized: string;
    if (colonVerseRest !== undefined) {
      const cleanedVerse = colonVerseRest.replace(/\s*:\s*/g, ':').trim();
      normalized = `${book} ${chapterStr}:${cleanedVerse}`;
    } else {
      normalized = `${book} ${chapterStr}${unit} ${unitVerseRest.trim()}절`;
    }

    matches.push({
      start,
      end,
      raw: m[0],
      normalized,
      book,
      isAbbreviation: BIBLE_BOOK_ABBREVIATIONS.has(book),
    });
  }

  return matches;
}

const QUOTE_PAIRS: Record<string, string> = {
  '"': '"',
  '“': '”',
  "'": "'",
  '‘': '’',
  '「': '」',
  '『': '』',
};

const MAX_QUOTE_LEN = 1500;

interface QuoteSpan extends TextRange {
  text: string;
}

function findQuoteSpans(text: string): QuoteSpan[] {
  const spans: QuoteSpan[] = [];
  let i = 0;

  while (i < text.length) {
    const open = text[i];
    const close = QUOTE_PAIRS[open];
    if (!close) {
      i++;
      continue;
    }

    // Avoid treating English contractions/possessives (e.g. God's) as opening quotes
    if ((open === "'" || open === '"') && i > 0 && /[a-zA-Z0-9]/.test(text[i - 1])) {
      i++;
      continue;
    }

    let j = i + 1;
    let foundEnd = -1;
    const limit = Math.min(text.length, i + MAX_QUOTE_LEN);

    while (j < limit) {
      // Stop runaway unclosed quotes at paragraph breaks
      if (text[j] === '\n' && text[j + 1] === '\n') {
        break;
      }
      if (text[j] === close) {
        if ((close === "'" || close === '"') && /[a-zA-Z0-9]/.test(text[j + 1] || '')) {
          j++;
          continue;
        }
        foundEnd = j + 1;
        break;
      }
      j++;
    }

    if (foundEnd !== -1 && foundEnd - i >= 3) {
      spans.push({
        start: i,
        end: foundEnd,
        text: text.slice(i, foundEnd),
      });
      i = foundEnd;
    } else {
      i++;
    }
  }

  return spans;
}

const AFTER_QUOTE_PAREN_GAP_RE = /^\s*\([^)\n]*$/;
const AFTER_QUOTE_DIRECT_GAP_RE = /^\s*(?:[-–—,:]\s*)?$/;
const BEFORE_QUOTE_GAP_RE =
  /^(?:\s*절)?(?:\s*\))?\s*(?:에|에는|에서는|의|에\s*보면|에\s*기록된|에\s*따르면|말씀에|말씀처럼|에서|[,:\-–—])*\s*$/;

/**
 * Finds quoted Bible verses (any standard quote pair paired with a Bible
 * reference immediately before or after the quote).
 * Returns only the quoted verse body ranges so adjacent citations can still
 * undergo spacing normalization.
 */
export function findProtectedBibleQuotes(
  text: string,
  precomputedRefs?: BibleReferenceMatch[]
): ProtectedBibleQuote[] {
  const refs = precomputedRefs ?? findBibleReferences(text);
  if (refs.length === 0) return [];

  const quotes = findQuoteSpans(text);
  const protectedQuotes: ProtectedBibleQuote[] = [];

  for (const q of quotes) {
    let matchedRef: BibleReferenceMatch | undefined;

    // 1. Reference immediately after the quote (e.g. "..." (요 3:16) or "..." - 요 3:16)
    for (const ref of refs) {
      if (ref.start < q.end) continue;
      if (ref.start - q.end > 160) break;

      const gap = text.slice(q.end, ref.start);
      if (AFTER_QUOTE_PAREN_GAP_RE.test(gap)) {
        // Ensure the reference sits before the closing ')' of this parenthetical
        const closeParenIdx = text.indexOf(')', ref.end);
        const newlineIdx = text.indexOf('\n', q.end);
        if (closeParenIdx !== -1 && (newlineIdx === -1 || closeParenIdx < newlineIdx)) {
          matchedRef = ref;
          break;
        }
      } else if (AFTER_QUOTE_DIRECT_GAP_RE.test(gap)) {
        matchedRef = ref;
        break;
      }
    }

    // 2. Reference immediately before the quote (e.g. 요한복음 3:16에 "...")
    if (!matchedRef) {
      for (let r = refs.length - 1; r >= 0; r--) {
        const ref = refs[r];
        if (ref.end > q.start) continue;
        if (q.start - ref.end > 40) break;

        const gap = text.slice(ref.end, q.start);
        if (BEFORE_QUOTE_GAP_RE.test(gap)) {
          matchedRef = ref;
          break;
        }
      }
    }

    if (matchedRef) {
      protectedQuotes.push({
        start: q.start,
        end: q.end,
        quoteText: q.text,
        reference: matchedRef,
      });
    }
  }

  return protectedQuotes;
}

/**
 * Reconciles AI proofreading suggestions with Bible quote protection and
 * Bible reference rules:
 * - Drops AI suggestions overlapping existing suggestions.
 * - Blocks AI edits inside protected Bible quotes and replaces them with an
 *   info-only review notice ('성경 인용문 확인 필요', original === corrected).
 * - Blocks AI attempts to expand valid Bible abbreviations (e.g. 요 3:16 -> 요한복음 3:16).
 */
export function reconcileAISuggestions(
  sourceText: string,
  existing: Suggestion[],
  incoming: Suggestion[]
): Suggestion[] {
  const refs = findBibleReferences(sourceText);
  const protectedQuotes = findProtectedBibleQuotes(sourceText, refs);

  const result = [...existing];

  for (const aiS of incoming) {
    if (result.some((s) => rangesOverlap(aiS, s))) {
      continue;
    }

    // Check if AI tried to modify text inside a protected Bible quote
    const hitQuote = protectedQuotes.find((q) => rangesOverlap(aiS, q));
    if (hitQuote) {
      result.push({
        id: `bible-quote-notice-${aiS.start}-${aiS.end}`,
        start: aiS.start,
        end: aiS.end,
        original: aiS.original,
        corrected: aiS.original,
        category: '조건부 규칙',
        reason: `성경 인용문(${hitQuote.reference.normalized}) 보호: AI가 '${aiS.original}' → '${aiS.corrected}' 수정을 제안했으나 성경 구절 원문 보호를 위해 차단했습니다.`,
        caution: '성경 인용문 확인 필요',
        status: 'pending',
        source: 'ai',
      });
      continue;
    }

    // Check if AI tried to expand/rewrite a valid Bible reference (abbreviation preservation)
    const hitRef = refs.find((r) => rangesOverlap(aiS, r));
    if (hitRef) {
      // Allow spacing normalization only if it matches our canonical format;
      // never allow expanding an abbreviation into the full book name.
      if (aiS.corrected.trim() !== hitRef.normalized) {
        continue;
      }
    }

    result.push(aiS);
  }

  return result.sort((a, b) => a.start - b.start);
}
