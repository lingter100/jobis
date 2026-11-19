// 평가용 가짜 지원자를 만든다. 실제 사람의 정보가 아니다. 값보다 구조(행 수, 빠진 구분, 헷갈리는 항목)를 다르게 한다.
// usage: node make-applicants.mjs <출력.json>
import { writeFileSync } from 'node:fs';

const person = (id, note, personal, rows) => ({
  id, note,
  rows: [{ kind: 'PERSONAL', title: '기본정보', tag: 'personal', values: personal }, ...rows]
    .map((row, index) => ({ id: `${id}-r${index}`, ...row, values: Object.fromEntries(Object.entries(row.values).filter(([, value]) => value !== undefined && value !== '')) })),
});
const base = (fullName, last, first, enLast, enFirst, birth, n, gender, extra = {}) => ({
  fullName, lastName: last, firstName: first, englishName: `${enFirst} ${enLast}`, englishLastName: enLast, englishFirstName: enFirst,
  birthDate: birth, email: `applicant${n}@example.com`, phone: `010-0000-10${String(n).padStart(2, '0')}`, postalCode: `0${4500 + n}`,
  address: ['서울특별시 중구 세종대로 110', '경기도 성남시 분당구 판교역로 166', '부산광역시 해운대구 센텀중앙로 79', '대전광역시 유성구 대학로 291'][n % 4],
  addressDetail: `${100 + n}동 ${1000 + n}호`, gender, nationality: '대한민국', applicationChannel: '회사 채용사이트',
  disabilityStatus: '비대상', veteranStatus: '비대상', ...extra,
});
const military = (status, more = {}) => ({ militaryStatus: status, ...more });
const served = { militaryServiceType: '현역병', militaryBranch: '육군', militaryRank: '병장', militaryDischargeType: '만기제대' };
const edu = (tag, title, values) => ({ kind: 'EDUCATION', title, tag, values });
const job = (title, values) => ({ kind: 'EMPLOYMENT', title, values });
const cert = (name, issuer, date, number, grade) => ({ kind: 'CERTIFICATION', title: name, values: { name, issuer, acquiredDate: date, certificateNumber: number, grade } });
const lang = (testName, language, score, maxScore, date, number) => ({ kind: 'LANGUAGE', title: testName, values: { testName, language, score, maxScore, testDate: date, registrationNumber: number } });
const activity = (name, organization, role, type, start, end, description) => ({ kind: 'ACTIVITY', title: name, values: { name, organization, role, activityType: type, startMonth: start, endMonth: end, description } });
const award = (name, issuer, date, description) => ({ kind: 'AWARD', title: name, values: { name, issuer, awardedDate: date, description } });
const training = (name, organization, start, end, hours, description) => ({ kind: 'TRAINING', title: name,
  values: { name, organization, startMonth: start, endMonth: end, startDate: `${start}-02`, endDate: `${end}-20`, hours, description } });
const link = (label, url) => ({ kind: 'LINK', title: label, values: { label, url } });
const high = (school, start, end, location = '서울') => edu('high', school, { school, graduationStatus: '졸업', startMonth: start, endMonth: end, startDate: `${start}-02`, endDate: `${end}-10`, schoolLocation: location, majorCategory: '인문계' });
const college = (tag, school, major, degree, status, start, end, gpa, more = {}) => edu(tag, school, { school, major, degree, graduationStatus: status, startMonth: start, endMonth: end,
  startDate: `${start}-02`, endDate: `${end}-20`, gpa, gpaScale: '4.5', schoolLocation: '서울', campusType: '본교', entranceType: '입학', dayOrNight: '주간', majorType: '주전공', country: '대한민국', ...more });

const people = [
  person('a1', '신입 대졸, 군필, 자격 2·어학 1·활동 1·수상 1·교육 1',
    base('한서준', '한', '서준', 'Han', 'Seojun', '1999-03-14', 1, '남', { ...military('군필', { ...served, militaryStartDate: '2019-05-13', militaryEndDate: '2020-12-01', militaryRole: '통신병' }) }),
    [high('가람고등학교', '2015-03', '2018-02'), college('univ', '새빛대학교', '컴퓨터공학과', '학사', '졸업', '2018-03', '2024-02', '3.82', { majorCategory: '공학계열' }),
      cert('정보처리기사', '한국산업인력공단', '2023-06-09', '23201234567A', '기사'), cert('SQL 개발자', '한국데이터산업진흥원', '2022-12-16', 'SQLD-048812', undefined),
      lang('TOEIC', '영어', '865', '990', '2023-09-10', 'T-230910-4471'),
      activity('알고리즘 학회', '새빛대학교', '학회장', '교내활동', '2021-03', '2022-12', '주간 문제 풀이와 교내 대회 운영'),
      award('교내 해커톤 최우수상', '새빛대학교', '2022-11-18', '배달 경로 추천 서비스'), training('백엔드 개발자 과정', '한빛아카데미', '2023-07', '2023-12', '960', '하루 8시간 과정')]),
  person('a2', '경력 3건, 대학원 졸, 군 해당 없음, 어학 2, 링크 2, 자격 없음',
    base('윤지아', '윤', '지아', 'Yoon', 'Jia', '1991-11-02', 2, '여', { ...military('해당없음'), expectedSalary: '6800', previousSalary: '6200' }),
    [high('도담여자고등학교', '2007-03', '2010-02', '경기'), college('univ', '한울대학교', '통계학과', '학사', '졸업', '2010-03', '2014-02', '3.91', { majorCategory: '자연계열' }),
      college('grad', '한울대학교 대학원', '데이터사이언스학과', '석사', '졸업', '2014-03', '2016-02', '4.21', { majorCategory: '공학계열', advisor: '문정혁', laboratory: '통계학습 연구실' }),
      job('누리데이터', { company: '누리데이터', department: '분석팀', jobTitle: '데이터 분석가', employmentType: '정규직', startMonth: '2016-03', endMonth: '2018-08', startDate: '2016-03-02', endDate: '2018-08-31', workingStatus: '퇴사', retirementReason: '이직', duties: '고객 이탈 예측 모형 개발' }),
      job('마루커머스', { company: '마루커머스', department: '추천플랫폼팀', jobTitle: '머신러닝 엔지니어', employmentType: '정규직', startMonth: '2018-09', endMonth: '2022-04', startDate: '2018-09-03', endDate: '2022-04-29', workingStatus: '퇴사', retirementReason: '이직', duties: '상품 추천 모형 운영과 실험' }),
      job('온새미로', { company: '온새미로', department: 'AI랩', jobTitle: '시니어 머신러닝 엔지니어', employmentType: '정규직', startMonth: '2022-05', startDate: '2022-05-02', workingStatus: '재직', duties: '검색 순위 모형 개발과 팀 리드' }),
      lang('TOEIC', '영어', '945', '990', '2021-04-11', 'T-210411-9920'), lang('OPIc', '영어', 'IH', undefined, '2022-02-19', 'OP-220219-311'),
      link('GitHub', 'https://github.com/example-jia'), link('블로그', 'https://blog.example.com/jia')]),
  person('a3', '고졸, 경력 1건, 군 면제, 자격 3, 어학 없음',
    base('강태오', '강', '태오', 'Kang', 'Taeo', '1996-07-21', 3, '남', { ...military('면제') }),
    [edu('high', '미르공업고등학교', { school: '미르공업고등학교', major: '전기과', graduationStatus: '졸업', startMonth: '2012-03', endMonth: '2015-02', startDate: '2012-03-02', endDate: '2015-02-06', schoolLocation: '인천', majorCategory: '공업계' }),
      job('다온전기', { company: '다온전기', department: '설비관리팀', jobTitle: '전기 설비 기사', employmentType: '정규직', startMonth: '2015-03', endMonth: '2023-10', startDate: '2015-03-02', endDate: '2023-10-31', workingStatus: '퇴사', retirementReason: '계약 만료', duties: '수변전 설비 점검과 유지 보수' }),
      cert('전기기능사', '한국산업인력공단', '2014-10-17', '14404010123K', '기능사'), cert('전기산업기사', '한국산업인력공단', '2019-08-23', '19203040456B', '산업기사'), cert('1종 보통 운전면허', '경찰청', '2015-01-12', '11-15-012345-67', '1종 보통')]),
  person('a4', '편입(전문대 → 4년제), 신입, 군필(공군), 장애 대상',
    base('서하람', '서', '하람', 'Seo', 'Haram', '1998-01-30', 4, '남', { ...military('군필', { ...served, militaryBranch: '공군', militaryStartDate: '2018-08-20', militaryEndDate: '2020-07-19', militaryRole: '전산병' }), disabilityStatus: '대상' }),
    [high('솔빛고등학교', '2013-03', '2016-02', '대구'),
      college('college', '나래전문대학', '정보통신과', '전문학사', '졸업', '2016-03', '2021-02', '3.60', { majorCategory: '공학계열' }),
      college('univ', '가온대학교', '소프트웨어학과', '학사', '졸업', '2021-03', '2023-02', '3.95', { entranceType: '편입', majorCategory: '공학계열' }),
      lang('TOEIC Speaking', '영어', '150', '200', '2023-05-21', 'TS-230521-812'), cert('네트워크관리사 2급', '한국정보통신자격협회', '2020-11-06', 'NW2-2020-11872', '2급')]),
  person('a5', '졸업 예정 재학생, 같은 회사 인턴 2건(부서만 다름), 어학 JLPT, 수상 2',
    base('문가은', '문', '가은', 'Moon', 'Gaeun', '2002-09-08', 5, '여', { ...military('해당없음'), availableDate: '2027-03-02' }),
    [high('이든고등학교', '2018-03', '2021-02', '부산'), college('univ', '바른대학교', '경영학과', '학사', '졸업예정', '2021-03', '2027-02', '4.08', { majorCategory: '상경계열' }),
      job('세움컨설팅 (전략기획실)', { company: '세움컨설팅', department: '전략기획실', jobTitle: '인턴', employmentType: '인턴', startMonth: '2025-01', endMonth: '2025-02', startDate: '2025-01-06', endDate: '2025-02-28', workingStatus: '퇴사', retirementReason: '인턴 기간 종료', duties: '시장 조사 자료 정리' }),
      job('세움컨설팅 (마케팅팀)', { company: '세움컨설팅', department: '마케팅팀', jobTitle: '인턴', employmentType: '인턴', startMonth: '2025-07', endMonth: '2025-08', startDate: '2025-07-01', endDate: '2025-08-29', workingStatus: '퇴사', retirementReason: '인턴 기간 종료', duties: '캠페인 성과 보고서 작성' }),
      lang('JLPT', '일본어', 'N2', undefined, '2024-12-01', 'JL-241201-2205'),
      award('마케팅 공모전 우수상', '한국마케팅협회', '2025-10-24', '지역 상권 활성화 기획'), award('성적 우수 장학금', '바른대학교', '2024-03-04', '2023학년도 2학기 학과 수석')]),
  person('a6', '해외 대학 졸, 경력 2건, 어학 TOEFL, 자격 1',
    base('최이안', '최', '이안', 'Choi', 'Ian', '1993-04-17', 6, '남', { ...military('군필', { ...served, militaryBranch: '해군', militaryStartDate: '2013-02-18', militaryEndDate: '2014-12-17', militaryRole: '갑판병' }) }),
    [high('한별고등학교', '2009-03', '2012-02'), college('univ', 'University of Example State', 'Mechanical Engineering', '학사', '졸업', '2015-09', '2019-05', '3.70', { gpaScale: '4.0', country: '미국', schoolLocation: '해외', majorCategory: '공학계열' }),
      job('새론모빌리티', { company: '새론모빌리티', department: '구동설계팀', jobTitle: '기구 설계 엔지니어', employmentType: '정규직', startMonth: '2019-08', endMonth: '2022-12', startDate: '2019-08-05', endDate: '2022-12-30', workingStatus: '퇴사', retirementReason: '이직', duties: '감속기 하우징 설계' }),
      job('다솜로보틱스', { company: '다솜로보틱스', department: '하드웨어팀', jobTitle: '선임 연구원', employmentType: '정규직', startMonth: '2023-01', startDate: '2023-01-02', workingStatus: '재직', duties: '협동 로봇 관절 모듈 설계' }),
      lang('TOEFL', '영어', '104', '120', '2015-03-07', 'TF-150307-6610'), cert('일반기계기사', '한국산업인력공단', '2021-06-02', '21201050789C', '기사'), link('LinkedIn', 'https://www.linkedin.com/in/example-ian')]),
  person('a7', '최소 정보: 기본정보와 학력만',
    { fullName: '오세린', lastName: '오', firstName: '세린', birthDate: '2000-12-25', email: 'applicant7@example.com', phone: '010-0000-1007', gender: '여' },
    [high('늘봄고등학교', '2016-03', '2019-02'), college('univ', '다정대학교', '국어국문학과', '학사', '졸업', '2019-03', '2023-02', '3.45')]),
  // 넣기 시험용: 검색해서 고르는 칸(학교·회사·자격·시험)은 사이트 목록에 실제로 있는 이름이어야 고를 수 있다. 사람 정보는 지어낸 것이다.
  person('a8', '넣기 시험용. 학교·회사·자격·시험 이름은 실제 목록에 있는 이름',
    base('임도윤', '임', '도윤', 'Lim', 'Doyun', '1995-06-18', 8, '남', { ...military('군필', { ...served, militaryStartDate: '2015-03-09', militaryEndDate: '2016-12-08', militaryRole: '행정병' }) }),
    [high('경기고등학교', '2011-03', '2014-02'), college('univ', '한양대학교', '컴퓨터공학과', '학사', '졸업', '2014-03', '2020-02', '3.74', { majorCategory: '공학계열' }),
      job('안랩', { company: '(주)안랩', department: '보안관제팀', jobTitle: '선임연구원', employmentType: '정규직', startMonth: '2020-03', endMonth: '2024-06', startDate: '2020-03-02', endDate: '2024-06-28', workingStatus: '퇴사', retirementReason: '이직', duties: '보안 관제 탐지 규칙 개발' }),
      cert('정보처리기사', '한국산업인력공단', '2019-08-16', '19202010345B', '기사'), lang('TOEIC', '영어', '880', '990', '2019-11-24', 'T-191124-3317'),
      award('교내 프로그래밍 경진대회 금상', '한양대학교', '2018-11-09', '알고리즘 부문'), training('정보보호 전문가 과정', '한국인터넷진흥원', '2019-07', '2019-12', '480', '침해 대응 실습')]),
];
writeFileSync(process.argv[2], JSON.stringify(people, null, 1));
console.log(people.map(p => `${p.id}:${p.rows.length}행/${p.rows.reduce((sum, row) => sum + Object.keys(row.values).length, 0)}값`).join(' '));
