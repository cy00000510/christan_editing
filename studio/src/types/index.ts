// Core types for the proofreading studio

export interface DefaultTerm {
  id: string;
  term: string;
  category: string;
  definition: string;
  common_misspellings: string[];
  basis: string;
}

export interface CustomTerm {
  id?: number;
  cloudId?: string;
  word: string;
  category: CustomTermCategory;
  createdAt?: Date;
}

export type CustomTermCategory =
  | '신학용어'
  | '부서명'
  | '행사명'
  | '장소명'
  | '교역자/직분자'
  | '기타';

export const CUSTOM_CATEGORIES: CustomTermCategory[] = [
  '신학용어',
  '부서명',
  '행사명',
  '장소명',
  '교역자/직분자',
  '기타',
];

export interface GrammarRule {
  id?: number;
  cloudId?: string;
  text: string;
  enabled: boolean;
  summary?: string;
  createdAt?: Date;
}

export interface QuotaStatus {
  used: number;
  limit: number;
  remaining: number;
  resetDate: string;
}

export type SuggestionCategory =
  | '용어사전'
  | '내 단어장'
  | '조건부 규칙'
  | '맞춤법·교열'
  | '기독교 용어';

export type SuggestionStatus = 'pending' | 'accepted' | 'rejected';

export interface Suggestion {
  id: string;
  start: number;
  end: number;
  original: string;
  corrected: string;
  category: SuggestionCategory;
  reason: string;
  caution?: string;
  status: SuggestionStatus;
  source: 'local' | 'ai';
}

export type StyleMode = '변경 안 함 (원문 유지)' | '경어체' | '해요체' | '평어체' | '설교체';

export const STYLE_MODES: StyleMode[] = [
  '변경 안 함 (원문 유지)',
  '경어체',
  '해요체',
  '평어체',
  '설교체',
];

export const STYLE_MODE_LABELS: Record<StyleMode, string> = {
  '변경 안 함 (원문 유지)': '변경 안 함 (원문 유지)',
  '경어체': '경어체(~입니다)',
  '해요체': '해요체(~에요)',
  '평어체': '평어체(~이다)',
  '설교체': '설교체(~합시다)',
};

export type FilterTab = '전체' | '검토 필요' | '용어사전' | '조건부 규칙' | '기독교 용어' | '맞춤법·교열';
