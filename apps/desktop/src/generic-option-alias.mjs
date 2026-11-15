/**
 * 승인 원문과 사이트 선택지의 표기가 다를 때 쓰는 대응표(2026-11-13 윈스 "관계"·"성별").
 * 같은 묶음 안의 표기만 같은 뜻으로 본다. 대응 결과가 선택지 하나로 정해질 때만 쓰고,
 * 둘 이상이거나 없으면 null을 돌려 지금처럼 '확인 필요'로 남긴다(예: '부모'는 '부'·'모' 둘 다라 정하지 않음).
 */
const GROUPS = [
  ['부', '아버지', '부친', '아빠'],
  ['모', '어머니', '모친', '엄마'],
  ['조부', '할아버지', '친조부'],
  ['조모', '할머니', '친조모'],
  ['외조부', '외할아버지'],
  ['외조모', '외할머니'],
  ['배우자', '남편', '아내', '부인'],
  ['자녀', '아들', '딸'],
  ['남', '남성', '남자', 'male', 'm'],
  ['여', '여성', '여자', 'female', 'f'],
  ['대한민국', '한국', '대한민국(한국)', 'korea', 'south korea', 'republic of korea'],
  ['군필', '병역필', '필', '만기전역', '전역'],
  ['만기전역', '만기제대', '만기'],
  ['미필', '병역미필'],
  ['면제', '병역면제'],
  ['비대상', '해당없음', '해당 없음', '대상아님', '대상 아님'],
  // 2026-11-16 그리팅 다우데이타·캐시워크 '병역구분'(복무 형태).
  ['현역병', '현역'], ['사회복무요원', '공익근무요원', '공익'], ['상근예비역', '상근'],
  // 2026-11-14 윈스 2단계: 입학구분·재직상태·고용형태·고등학교 계열.
  ['입학', '신입학', '신입'],
  ['편입', '편입학'],
  ['퇴사', '퇴직'],
  ['재직중', '재직', '재직 중'],
  ['정규직', '정규'],
  ['인문', '인문계', '문과', '인문계열'],
  ['자연', '자연계', '이과', '자연계열', '자연과학계열'],
  // 2026-11-14 그리팅 다우데이타: 전공계열·지원경로.
  ['공학', '공학계', '공학계열'],
  ['사회', '사회계', '사회계열'],
  ['교육', '교육계', '교육계열'],
  ['예체능', '예체능계', '예체능계열'],
  ['채용 홈페이지', '회사 채용사이트 (자사 홈페이지)', '자사 홈페이지', '회사 홈페이지', '당사 홈페이지', '채용사이트', '채용 사이트', '홈페이지'],
];

// 띄어쓰기는 비교하지 않는다('회사 채용사이트 (자사 홈페이지)' ↔ '회사 채용사이트(자사 홈페이지)', 2026-11-15 슈프리마 지원경로).
const normalize = value => String(value ?? '').normalize('NFC').replace(/\s+/g, '').toLowerCase();
// 회사 자체 채용 홈페이지를 뜻하는 선택지는 회사마다 표기가 다르다('당사 채용 홈페이지', '채용 홈페이지(자사)').
const HOMEPAGE = /홈페이지|채용사이트/, PORTAL = /사람인|잡코리아|인크루트|원티드|링크드인|잡플래닛|포털|포탈|외부|기타/;

/** labels 중 text와 같은 뜻의 선택지 하나. 정확히 같은 선택지가 있으면 그것을 쓴다. */
export function genericOptionAlias(text, labels) {
  const wanted = normalize(text);
  const exact = labels.filter(label => normalize(label) === wanted);
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  // 원문이 든 묶음이 여럿일 수 있다('만기전역'은 병역 여부로는 군필, 제대구분으로는 만기제대). 그 묶음들 가운데 선택지와 닿는 것을 모두 본다.
  const groups = GROUPS.filter(row => row.some(item => normalize(item) === wanted));
  if (!groups.length) return null;
  const matched = labels.filter(label => groups.some(group => group.some(item => normalize(item) === normalize(label))));
  if (matched.length) return matched.length === 1 ? matched[0] : null;
  // 원문이 '채용 홈페이지' 묶음이고 표에 없는 표기뿐이면, 회사 홈페이지를 뜻하는 선택지가 하나일 때만 그것을 쓴다.
  // 채용 포털을 나열한 선택지('채용사이트(사람인, 잡코리아)')는 세지 않는다.
  if (groups.some(group => group.includes('채용 홈페이지'))) {
    const near = labels.filter(label => HOMEPAGE.test(normalize(label)) && !PORTAL.test(normalize(label)));
    return near.length === 1 ? near[0] : null;
  }
  return null;
}

/** 원문이 이 선택지 하나와 같은 뜻인가(라디오처럼 선택지 하나를 고르는 칸). */
export function genericOptionAliasEquals(text, label) {
  return genericOptionAlias(text, [label]) === label;
}

// 법인 표기('(주)', '㈜', '주식회사', '(유)', '유한회사')만 다른 회사 이름은 같은 회사로 본다
// (2026-11-15 그리팅 다우데이타 회사명: 저장한 '(주)안랩'과 검색 목록의 '주식회사 안랩'이 달라 값이 있는데도 물음).
const corporate = value => String(value ?? '').normalize('NFC').replace(/㈜|\(\s*[주유]\s*\)|주식회사|유한책임회사|유한회사/g, '').replace(/\s+/g, '').toLowerCase();
const CORPORATE_MARK = /㈜|\(\s*[주유]\s*\)|주식회사|유한책임회사|유한회사/;

/**
 * 두 이름이 법인 표기만 다르고 나머지는 같은가. 저장한 원문(text)에 법인 표기가 있을 때만 같다고 본다.
 * 원문에 법인 표기가 없으면('예시소프트') 법인 표기가 붙은 등록 항목('예시소프트(주)')을 임의로 고르지 않고 사용자에게 넘긴다.
 */
export function genericCorporateNameEquals(text, label) {
  const a = corporate(text), b = corporate(label);
  return a.length >= 2 && a === b && CORPORATE_MARK.test(String(text ?? ''));
}
