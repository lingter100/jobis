# TS-0021: 공식 로고 출처 누락과 포트폴리오 이미지 오인 방지

- **상태:** 해결(2개 기업), 미확인 로고 1개 보류
- **날짜:** 2026-10-28
- **영역:** ai/web
- **관련:** S15P31B103-177 후속, Jira 도구 미제공으로 반영 대기

## 증상·가설·확인
사용자가 인생2막 신입 FDE, 머스트엘더트리, 부산대학교치과병원 계약직 공고의 로고 누락을 제보했다. 세 기업의 공고 DB에서 앞 두 기업은 Demoday JobPosting에 logo/url 필드가 없었다. 병원은 ALIO 기관 CI URL이 있었으나 저장 기록은 failed=true였다. 원본이 모두 없다는 가설은 틀렸다.

머스트엘더트리의 원문 채용 연결과 잡코리아 엘더트리엔 회사 페이지가 안내하는 https://www.eldertreen.com/ 을 대조했다. 공식 사이트는 Home 링크 아래 CSS mask-image로 브랜드 SVG를 표시했다. 기존 수집기는 이 형식을 놓치고 /work/shinhan-dark-factory/logo.webp 고객사 포트폴리오 이미지를 후보로 삼았다. 이 오인 후보는 웹에 내보내지 않았다.

병원 루트는 페이지 이동 안내라 이미지가 없었다. 공식 진료절차 페이지 https://www.pnudh.co.kr/pnudh/contents/contents.do?cmnx=23 에서 병원명과 /resources/pnudh/images/layout/logo.png 를 확인했다. 직접 로고가 존재한다는 이유로 검토 등록부 적용을 건너뛰던 조건 때문에 실패한 ALIO 파일을 대체하지 못했다.

인생2막은 Demoday 39728 → Wanted 394932 → 회사 52155를 대조했다. 실제 공개 initialData.company.logo_image=null, 회사 프로필 logo는 /images/wdes/none, 홈페이지 link는 빈 값이었다. 잡코리아 공고 50252706의 회사 48740656도 로고 img src가 빈 값이었다. 배너는 로고로 대신 쓰지 않았다. 다른 동명 업체 홈페이지로 추정하지 않는다.

## 해결
검토된 공식 홈페이지 등록부에 머스트엘더트리(엘더트리엔 별칭)·부산대학교치과병원을 추가했다. 검토된 홈페이지를 실패한 직접 로고보다 우선하며 같은 기업의 이후 공고에서도 재사용한다. Home 링크의 CSS mask 로고를 읽고 /work·projects·partners·clients·cases 이미지 후보를 제외했다. 파서 버전 4로 이전 실패 캐시를 다시 확인한다.

## 결과·검증
실제 수집 attempted=2, stored=2, failed=0. 병원 공식 PNG와 머스트 브랜드 SVG를 정적 초기 자료에도 추가했다. 이번 변경은 두 기업만 내보냈으며 그 외 런타임에 새로 확보된 파일은 이 커밋에 포함하지 않았다.

pytest test_employer_homepages.py test_company_logos.py test_posting_metadata.py: 74 passed, 기존 Starlette/httpx 경고 1개. Ruff 변경 모듈·시험 통과. 신규 시험은 CSS mask 우선/고객사 제외와 실패한 직접 로고의 검토 홈페이지 대체를 검증한다. 첫 시험의 '<path' 문자열 비교는 SVG namespace 직렬화 때문에 실패하여 namespace와 무관하게 수정했고 재실행 통과했다.

Chrome 검색 결과에서 머스트엘더트리 MUST 브랜드 SVG와 부산대학교치과병원 공식 PNG의 실제 표시 및 complete=true·naturalWidth>0을 확인했다. 웹 정적 연결 시험도 3개 통과했다. 로컬 실행과 서버 배포를 구분하며 인생2막의 실제 로고 확보 완료로 보고하지 않는다.

## 해결 커밋·재발 방지
동일 브랜치의 fix(ai): 공식 브랜드 로고 추출과 출처 우선순위 수정 커밋. 근거가 확인된 공식 페이지에서만 별칭·브랜드를 연결하고 고객사 이미지를 로고로 대체하지 않는다.
