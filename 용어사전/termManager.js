/**
 * termManager.js
 * 기본 표준 사전(default_terms.json)과 사용자/교회별 커스텀 단어를
 * 병합하고 검색 및 AI 프롬프트 주입용 포맷으로 가공하는 핵심 매니저 모듈
 */

const fs = require('fs');
const path = require('path');

function escapeRegex(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

class TermManager {
  constructor(options = {}) {
    this.defaultPath = options.defaultPath || path.join(__dirname, 'default_terms.json');
    this.customPath = options.customPath || path.join(__dirname, 'custom_terms.json');
    this.customTermsList = []; // 웹/DB 등 메모리에서 직접 주입받는 커스텀 단어 목록
    this.termsMap = new Map();
    this.isLoaded = false;
  }

  /**
   * 사전 파일 로드 및 병합 (커스텀 사전 우선)
   * @param {Array} dynamicCustomTerms - 웹/DB 등에서 전달받은 동적 커스텀 단어 배열 (선택)
   */
  load(dynamicCustomTerms = null) {
    this.termsMap.clear();

    // 1. 기본 표준 사전 로드
    if (fs.existsSync(this.defaultPath)) {
      try {
        const raw = fs.readFileSync(this.defaultPath, 'utf8');
        const data = JSON.parse(raw);
        if (Array.isArray(data.terms)) {
          data.terms.forEach(item => {
            this.termsMap.set(item.term, { ...item, source: 'default' });
          });
        }
      } catch (err) {
        console.error('기본 사전 로드 실패:', err.message);
      }
    }

    // 2. 동적으로 주입된 커스텀 단어가 있으면 병합 (우선 적용)
    if (Array.isArray(dynamicCustomTerms)) {
      this.customTermsList = dynamicCustomTerms;
      dynamicCustomTerms.forEach(item => {
        if (item && item.term) {
          this.termsMap.set(item.term, { ...item, source: 'custom' });
        }
      });
    } else if (fs.existsSync(this.customPath)) {
      // 3. 파일 기반 커스텀 사전이 존재하는 경우 로드 (하위 호환)
      try {
        const raw = fs.readFileSync(this.customPath, 'utf8');
        const data = JSON.parse(raw);
        if (Array.isArray(data.terms)) {
          data.terms.forEach(item => {
            this.termsMap.set(item.term, { ...item, source: 'custom' });
          });
        }
      } catch (err) {
        console.error('커스텀 사전 로드 실패:', err.message);
      }
    }

    this.isLoaded = true;
    return this;
  }

  /**
   * 전체 용어 목록 반환
   */
  getAllTerms() {
    if (!this.isLoaded) this.load();
    return Array.from(this.termsMap.values());
  }

  /**
   * 표제어로 검색
   */
  getTerm(term) {
    if (!this.isLoaded) this.load();
    return this.termsMap.get(term) || null;
  }

  /**
   * 원고 텍스트에 포함되어 있거나 연관된 용어들만 필터링하여 반환
   * (AI 프롬프트의 토큰 낭비를 줄이기 위한 컨텍스트 기반 필터)
   */
  findRelevantTerms(text, maxCount = 50) {
    if (!this.isLoaded) this.load();
    const matched = [];

    // 조사나 흔한 음절(말, 아, 시 등 1~2글자 일반어) 오매칭 방지
    const ignoreShortWords = new Set(['말', '아', '시', '수', '호', '창', '출', '레', '민', '신', '옵', '욘', '암', '미', '나', '학', '슥', '갈', '롬', '엡', '빌', '골', '딛', '몬', '히', '약', '유', '계']);

    for (const [term, entry] of this.termsMap.entries()) {
      let isMatched = false;

      // 1글자 단어는 단독 어절 또는 성경 인명 호칭/조사 결합 패턴으로 엄격 매칭 (정규식 메타문자 이스케이프 처리)
      if (term.length === 1) {
        const safeTerm = escapeRegex(term);
        const singleCharRegex = new RegExp(`(?:^|[\\s"'\`(\\[{<])(${safeTerm})(?:[이가은는을를와과의도에서만]|(?:\\s*(?:선지자|사도|왕|제사장|족장|집사|권사|장로|목사))|[\\s.,!?'"\`)\\]}>]|$)`);
        if (singleCharRegex.test(text)) {
          isMatched = true;
        }
      } else {
        // 2글자 이상 표제어 직접 포함 여부
        if (text.includes(term)) {
          isMatched = true;
        }
      }

      // 2. 대표 오표기(Few-shot 힌트) 포함 여부
      if (!isMatched && entry.common_misspellings && entry.common_misspellings.length > 0) {
        const hasMisspelling = entry.common_misspellings.some(m => {
          if (ignoreShortWords.has(m) || m.length <= 1) return false;
          return text.includes(m);
        });
        if (hasMisspelling) {
          isMatched = true;
        }
      }

      if (isMatched) {
        matched.push(entry);
      }

      if (matched.length >= maxCount) break;
    }

    return matched;
  }

  /**
   * AI 교정·교열 프롬프트의 {{용어사전}} 자리에 주입할 텍스트 형식으로 변환
   */
  formatForPrompt(terms) {
    return terms.map(t => {
      const misspellInfo = (t.common_misspellings && t.common_misspellings.length > 0)
        ? ` (오표기 예시: ${t.common_misspellings.join(', ')})`
        : '';
      return `- [${t.category}] ${t.term}: ${t.definition}${misspellInfo}`;
    }).join('\n');
  }

  /**
   * 커스텀 단어 추가 및 저장
   */
  addCustomTerm(newTerm) {
    if (!this.isLoaded) this.load();

    let customData = { metadata: { title: "커스텀 사전", updated_at: new Date().toISOString() }, terms: [] };
    if (fs.existsSync(this.customPath)) {
      try {
        customData = JSON.parse(fs.readFileSync(this.customPath, 'utf8'));
      } catch (e) { }
    }

    const existingIdx = customData.terms.findIndex(t => t.term === newTerm.term);
    const itemToSave = {
      id: newTerm.id || `custom_${Date.now()}`,
      term: newTerm.term,
      category: newTerm.category || "사용자추가",
      definition: newTerm.definition || "",
      common_misspellings: newTerm.common_misspellings || [],
      basis: newTerm.basis || "사용자 직접 등록"
    };

    if (existingIdx !== -1) {
      customData.terms[existingIdx] = itemToSave;
    } else {
      customData.terms.push(itemToSave);
    }

    fs.writeFileSync(this.customPath, JSON.stringify(customData, null, 2), 'utf8');
    this.termsMap.set(newTerm.term, { ...itemToSave, source: 'custom' });
    return itemToSave;
  }
}

module.exports = TermManager;

if (require.main === module) {
  const manager = new TermManager();
  manager.load();
  console.log(`총 용어 수 (기본 + 커스텀): ${manager.getAllTerms().length}개`);

  // 테스트 문장 검색
  const sampleManuscript = "오늘 우리는 여호슈아 말씀을 통해 예배를 보러 가는 자가 아니라 예배를 드리는 자가 됩시다.";
  const relevant = manager.findRelevantTerms(sampleManuscript);
  console.log('\n[테스트 문장 관련 용어 추출 결과]:');
  console.log(manager.formatForPrompt(relevant));
}
