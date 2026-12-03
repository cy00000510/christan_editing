/**
 * test_ai_prompt_pipeline.js
 * 교정.md 프롬프트의 {{용어사전}} 자리에 TermManager가 추출한 사전을 주입하고
 * AI에게 전달할 최종 프롬프트 페이로드를 생성·검증하는 테스트 스크립트
 */

const fs = require('fs');
const path = require('path');
const TermManager = require('./용어사전/termManager');

function runTest() {
  const manager = new TermManager();
  manager.load();

  // 1. 테스트 원고 (틀린 표기 및 관용구 오류 포함)
  const testManuscript = `
오늘 우리는 여호슈아 말씀을 통해 하나님의 뜻을 깨닫고자 합니다.
다윗왕 시절에도 하나님이 세상을 극진히 사랑하사 그의 백성을 돌보셨습니다.
성도 여러분, 주일마다 예배를 보러 가는 자가 아니라 온 마음으로 예배를 드리는 참된 예배자가 되어야 합니다.
홍길동목사님께서 전하신 말씀처럼 성령이 주시는 평안을 누립시다.
  `.trim();

  // 2. 테스트용 커스텀 단어 등록 (홍길동 목사)
  manager.addCustomTerm({
    term: "홍길동 목사",
    category: "교회인명/교역자",
    definition: "예시은혜교회 담임목사 성명. 직함 띄어쓰기 표준.",
    common_misspellings: ["홍길동목사", "홍길동담임목사"]
  });

  // 3. 원고 관련 용어 추출
  const relevantTerms = manager.findRelevantTerms(testManuscript);
  console.log(`[1] 원고 관련 추출 용어 수: ${relevantTerms.length}개`);
  
  const formattedDict = manager.formatForPrompt(relevantTerms);
  console.log('\n[2] 주입될 {{용어사전}} 텍스트:\n' + formattedDict);

  // 4. 교정.md 읽기 및 변수 치환
  const promptTemplate = fs.readFileSync('C:\\christan terms\\지침서\\교정.md', 'utf8');
  const finalPrompt = promptTemplate
    .replace('{{스타일시트}}', '성경 번역본: 개역개정, 표기 형식: 인명·지명 표준 표기 준수')
    .replace('{{용어사전}}', formattedDict)
    .replace('{{문체_기준}}', '하십시오체')
    .replace('{{원고}}', testManuscript);

  console.log('\n[3] 최종 완성된 교정 프롬프트 헤더 및 일부:');
  console.log(finalPrompt.slice(0, 800));

  // 결과 파일로 저장
  fs.writeFileSync('C:\\christan terms\\용어사전\\test_generated_prompt.txt', finalPrompt, 'utf8');
  console.log('\n[완료] test_generated_prompt.txt에 최종 프롬프트가 저장되었습니다.');
}

runTest();

