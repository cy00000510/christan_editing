import type { DefaultTerm, CustomTerm, GrammarRule, Suggestion, SuggestionCategory } from '@/types';
import {
  BIBLE_BOOK_ABBREVIATIONS,
  findBibleReferences,
  findProtectedBibleQuotes,
  isShortMisspellingMatchValid,
} from '@/lib/bibleRules';

let defaultTermsCache: DefaultTerm[] | null = null;

export async function loadDefaultTerms(): Promise<DefaultTerm[]> {
  if (defaultTermsCache) return defaultTermsCache;
  const res = await fetch('/default_terms.json');
  const data = await res.json();
  defaultTermsCache = data.terms as DefaultTerm[];
  return defaultTermsCache;
}

type MisspellingMap = Map<string, { correct: string; category: string; basis: string; source: 'default' | 'custom' }>;

function buildMisspellingMap(
  defaultTerms: DefaultTerm[],
  customTerms: CustomTerm[]
): MisspellingMap {
  const map: MisspellingMap = new Map();

  // From default dictionary: common_misspellings → term
  // Exclude Bible book abbreviations (matched only in chapter:verse context) and 1-char entries.
  for (const term of defaultTerms) {
    for (const misspelling of term.common_misspellings) {
      if (!misspelling || misspelling === term.term) continue;
      if (misspelling.length <= 1) continue;
      if (term.category === '성경 66권' && BIBLE_BOOK_ABBREVIATIONS.has(misspelling)) {
        continue;
      }
      map.set(misspelling, {
        correct: term.term,
        category: '기독교 용어',
        basis: term.basis,
        source: 'default',
      });
    }
  }

  // Custom terms: AI detects variants automatically via AI pipeline
  // But we also do exact-match for user's typed words
  for (const term of customTerms) {
    // For custom terms, we detect exact misspellings in AI pipeline
    // Here we just ensure the standard term itself is recognized
    map.set(term.word + '__custom__', {
      correct: term.word,
      category: '내 단어장',
      basis: `내 단어장 (${term.category})`,
      source: 'custom',
    });
  }

  return map;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function runLocalCorrections(
  text: string,
  customTerms: CustomTerm[],
  grammarRules: GrammarRule[]
): Promise<Suggestion[]> {
  const defaultTerms = await loadDefaultTerms();
  const map = buildMisspellingMap(defaultTerms, customTerms);

  const suggestions: Suggestion[] = [];
  const usedRanges: Array<[number, number]> = [];

  function rangeOverlaps(start: number, end: number): boolean {
    return usedRanges.some(([s, e]) => start < e && end > s);
  }

  // 1. Detect Bible references (book/abbreviation + chapter:verse or N장 N절)
  // Keep book form as written, suggest spacing/colon normalization only, and shield from general matching.
  const bibleRefs = findBibleReferences(text);
  for (const ref of bibleRefs) {
    if (rangeOverlaps(ref.start, ref.end)) continue;
    usedRanges.push([ref.start, ref.end]);
    if (ref.raw !== ref.normalized) {
      suggestions.push({
        id: `bible-format-${ref.start}-${ref.end}`,
        start: ref.start,
        end: ref.end,
        original: ref.raw,
        corrected: ref.normalized,
        category: '기독교 용어',
        reason: `성경 장절 표기의 띄어쓰기 및 콜론(:) 공백을 표준 형식('${ref.normalized}')으로 정리합니다.`,
        status: 'pending',
        source: 'local',
      });
    }
  }

  // 2. Protect quoted Bible verses from local dictionary and grammar corrections
  const protectedQuotes = findProtectedBibleQuotes(text, bibleRefs);
  for (const q of protectedQuotes) {
    usedRanges.push([q.start, q.end]);
  }

  // Sort misspellings by length descending (longest match first)
  const misspellings = [...map.entries()]
    .filter(([k]) => !k.endsWith('__custom__'))
    .sort((a, b) => b[0].length - a[0].length);

  for (const [misspelling, info] of misspellings) {
    const pattern = new RegExp(escapeRegex(misspelling), 'g');
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const start = match.index;
      const end = start + misspelling.length;
      if (misspelling.length <= 2 && !isShortMisspellingMatchValid(text, start, end)) {
        continue;
      }
      if (rangeOverlaps(start, end)) continue;
      usedRanges.push([start, end]);
      suggestions.push({
        id: `local-${start}-${end}`,
        start,
        end,
        original: misspelling,
        corrected: info.correct,
        category: info.category as SuggestionCategory,
        reason: `[${info.category}] '${misspelling}' → '${info.correct}'`,
        status: 'pending',
        source: 'local',
      });
    }
  }

  // Grammar rules: honorific subject agreement (이/가 → 께서 for 하나님/예수님/성령님)
  const divineNames = ['하나님', '예수님', '예수 그리스도', '성령님', '주님', '여호와'];
  for (const name of divineNames) {
    // Check for "이/가" after divine name within short window
    const pattern = new RegExp(`(${escapeRegex(name)})(이|가)(?!\\s*께서)`, 'g');
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const start = match.index + match[1].length;
      const end = start + match[2].length;
      if (rangeOverlaps(start, end)) continue;
      usedRanges.push([start, end]);
      suggestions.push({
        id: `grammar-honorific-${start}`,
        start,
        end,
        original: match[2],
        corrected: '께서',
        category: '조건부 규칙',
        reason: `주격 조사 '이/가' 대신 최고 존칭 '께서' 사용`,
        caution: '뒤에 \'이\' 확인',
        status: 'pending',
        source: 'local',
      });
    }
  }

  // Check "예배를 보다" → "예배드리다"
  const worshipPattern = /예배를\s*(보다|봤|보고|보며|볼)/g;
  let match;
  while ((match = worshipPattern.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (!rangeOverlaps(start, end)) {
      usedRanges.push([start, end]);
      const replacement = match[1].startsWith('봤') ? '예배드렸' :
        match[1].startsWith('보고') ? '예배드리고' :
        match[1].startsWith('보며') ? '예배드리며' :
        match[1].startsWith('볼') ? '예배드릴' : '예배드리다';
      suggestions.push({
        id: `grammar-worship-${start}`,
        start,
        end,
        original: match[0],
        corrected: replacement,
        category: '조건부 규칙',
        reason: `'예배를 보다'는 비신앙적 표현, '예배드리다'로 교정`,
        status: 'pending',
        source: 'local',
      });
    }
  }

  // Sort by position
  suggestions.sort((a, b) => a.start - b.start);
  return suggestions;
}

// Mask Bible quotes before AI processing (utility retained for optional masking workflows)
export function maskBibleQuotes(text: string): { masked: string; quotes: string[] } {
  const protectedQuotes = findProtectedBibleQuotes(text);
  if (protectedQuotes.length === 0) return { masked: text, quotes: [] };

  const quotes: string[] = [];
  let masked = '';
  let cursor = 0;

  for (const q of protectedQuotes) {
    if (q.start < cursor) continue;
    masked += text.slice(cursor, q.start);
    const idx = quotes.length;
    quotes.push(q.quoteText);
    masked += `<<<BIBLE_QUOTE_${idx}>>>`;
    cursor = q.end;
  }
  masked += text.slice(cursor);

  return { masked, quotes };
}

export function restoreBibleQuotes(text: string, quotes: string[]): string {
  return text.replace(/<<<BIBLE_QUOTE_(\d+)>>>/g, (_, idx) => quotes[parseInt(idx)] || '');
}
