# ADR-0077: 자율 수집용 공개 조작 자료와 로컬 폼 선택

- **상태:** 승인 (사용자의 방법 선정 위임에 따른 수집 경로 결정; 최종 모델 선정 아님)
- **날짜:** 2026-10-29
- **결정자:** 김태민의 위임에 따라 Codex 검토
- **관련:** S15P31B103-214, ADR-0075·0076, EXP-0056

## 배경

실제 채용 사이트만으로 범용 행동을 모으면 사용자 로그인·본인인증 때문에 수집이 중단된다. 기존 자료250개는 문항28개/필드 대응222개이며 별도 행동은51개, 학습 분할18개뿐이었다. 앞선 LoRA는 문항/대응 과제였고 브라우저 행동 정책 학습이 아니었다. 사용자는 공개 조작 자료, 범용 폼, Playwright에 적합한 소형 모델을 직접 확인해 자율 수집 방식을 정하도록 요청했다.

## 검토한 선택지

| 선택지 | 확인한 장점 | 제한 |
| --- | --- | --- |
| 실제 채용 사이트만 수집 | 한국어·첨부·저장 결과를 직접 확인 | 인증 의존, 느린 수집, 같은 사용자/양식 중복 |
| Mind2Web train | 사람이 수행한 다양한 목표·사전 HTML·CLICK/TYPE/SELECT | 현재 DOM 자료이며 스크린샷 정책에 그대로 학습 불가, 저장 성공 증거 아님 |
| Multimodal-Mind2Web | 화면과 HTML을 함께 제공 | 원본 CC-BY와 달리 카드가 openrail; 별도 조건/영상 시점 검토 필요 |
| FormFactory | 범용 폼·참조 자료·정답 값·로컬 서버 | 확인 커밋 README는 MIT 명시하나 LICENSE 파일 미확인; 기본 코드의 제출 중심 저장과 우리 임시저장/재조회가 다름 |
| 자체 로컬 합성 폼 | 인증 없이 사진·증빙·반복행·조건부 표시·저장·재조회 실행 가능 | 합성 폼이며 실제 플랫폼 일반화의 증거가 아님 |
| MolmoWeb HumanSkills/HumanTrajs | 스크린샷과 인간 행동 시퀀스 공개 | ODC-BY 및 연구/교육 용도 안내, 지시문 생성 출처 조건을 따로 기록해야 함 |

## 결정

1. **공개 train + 로컬 실행 검증 + 실제 채용 특화 자료**의 세 경로로 분리한다. 인증이 필요한 실사이트는 기본 행동 자료의 필수 경로가 아니다. 사용자 재로그인 없이 수행 가능한 앞의 두 경로를 먼저 확대한다.
2. Mind2Web `osunlp/Mind2Web@17ece8eb89862368edc0cc806acee6fca5163474`의 공식 train만 받는다. 파일별 원격 LFS SHA-256/크기를 검증하고 출처·CC-BY-4.0 고지를 보존한다. test.zip, scores pickle, 세션/HAR는 받지 않는다. 공개 train 안에서도 후속 분할은 작업/사이트 단위이며 기존 실제 사이트 분할을 이동하지 않는다.
3. 변환 입력은 작업 목표·행동 직전 관찰·과거 행동뿐이다. 전체 action_reprs, 현재 정답 후보 표시, 미래 결과를 입력에 넣지 않는다. original HOVER를 CLICK으로 바꾸지 않고 관찰에서 정답 요소를 찾지 못하면 제외한다. 개인정보·내용·입력 길이·모델 계약 검수 전에는 격리 자료로 유지한다. 다운로드/기계적 변환을 학습 준비 완료로 세지 않는다.
4. 로컬 합성 양식은 우리 코드로 작성한다. FormFactory 코드를 복사하거나 PyAutoGUI 실행기를 설치하지 않는다. 합성 자료만 사용하고 loopback 외 요청을 차단한 headless Playwright에서 실제 파일 입력·저장·새 context 재조회를 실행한다. 스크롤·동작 전 화면·DOM·과거 행동·후속 값·파일 바이트 해시를 보존한다. 모델 입력용 자료에는 내부 필드 정답표 대신 사용자가 제공한 의미별 자료를 넣는다.
5. 템플릿 구성과 데이터 변형을 구분한다. 이번8개 구성은 같은 자체 렌더러를 공유하며 독립 플랫폼8개를 뜻하지 않는다. train6/dev1/test1 구성을 사전 고정하고 같은 구성의 변형을 서로 다른 분할에 넣지 않는다. 실제 사이트 완주/자료250개/행동51개와 별도 집계한다.
6. **Fara1.5-4B를 첫 행동 모델 비교 후보로 선정한다.** 공식 카드가 화면+행동 이력으로 다음 행동을 예측하고 공식 실행기가 Playwright를 사용한다. 모델 revision은 `776a33ae5b2ad503796a97ae20fdc66f61d2feea`, MIT다. 일반 Qwen3-VL의 결과 과제 시험을 이 모델의 브라우저 실력으로 해석하지 않는다.
7. 같은4B급 **MolmoWeb-4B**(`c96d1cc05ae7dcb850f4156f5656849961fece14`)를 다음 비교 대상으로 두고 UI-TARS-1.5-7B는 추가 대안으로 둔다. MolmoWeb은 화면 행동·학습 코드·공개 시연을 함께 제공하지만 공식 문서에 vLLM attention 호환 주의가 있으므로 공용 vLLM 환경에 바로 설치하지 않는다. 모델을 동시 상주시킨다는 뜻이 아니며 최종 지원 자동화 모델은1개다. 32B는 계속 제외한다.
8. 화면 정책에는 HTML만 있는 Mind2Web을 직접 같은 학습 예제로 넣지 않는다. 공개 DOM 자료는 의미 대응/DOM 기준선용으로, 로컬 화면+행동은 시각 정책용으로 사용한다. 시각 공개 자료는 원본 화면과 행동 시점·출처 조건을 확인한 뒤 추가한다. Fara의 공식 입력/도구 계약과 로컬 추상 행동을 연결·검증하기 전에는 학습하지 않는다.
9. 모델 선택은 공개 점수보다 **한국어 문항 정확도/누락, 필드·자료 일치, 사진/증빙 배치, 새 context 저장 유지, 전체 흐름 성공률, 속도/VRAM**으로 결정한다. 스크립트 성공률은 모델 정확도가 아니다. 결과 검사는 실제 값/파일 해시로 하며 유료 LLM 심판에 의존하지 않는다.
10. 후속 자율 수집에는 MIT 공개 MiniWoB 환경(commit `33c3b4ddef8c6eb67c57a29663d844b1eda7e614`)의 텍스트·체크박스·라디오·탭·달력 과제를 추가한다. 소스/라이선스/해시를 보존하고 loopback 외 요청을 막는다. 정답 변수·점수 함수를 모델 관찰에 넣거나 수정하지 않으며, 화면에 보이는 지시문으로 시연하고 원래의 완료/원점수1을 검사한다. 표시 확대·타이머 변경을 명시하고 공식 벤치마크 점수나 채용 지원 임시저장 검증으로 세지 않는다. 모델 형식 검수 전에는 현재 학습/평가에 섞지 않는다.

## 결과

기본 자료 확보에 사용자 로그인이 필요 없어졌다. 실제 계정·지원서·팀원 모델은 이번 경로에서 변경하지 않는다. 원본/Trace/화면/가중치는 Git 밖에 두고 코드·출처·집계만 커밋한다. 이번 단계는 CPU 수집이며 새 GPU 추론/학습은 실행하지 않았다. 기능 완성 전 merge하지 않는다.

## 공식 근거

- [Mind2Web](https://github.com/OSU-NLP-Group/Mind2Web), [고정 데이터 카드](https://huggingface.co/datasets/osunlp/Mind2Web/blob/17ece8eb89862368edc0cc806acee6fca5163474/README.md)
- [Fara 실행기](https://github.com/microsoft/fara), [Fara1.5-4B 카드](https://huggingface.co/microsoft/Fara1.5-4B/blob/776a33ae5b2ad503796a97ae20fdc66f61d2feea/README.md)
- [MolmoWeb 코드/학습/데이터 안내](https://github.com/allenai/molmoweb), [HumanSkills](https://huggingface.co/datasets/allenai/MolmoWeb-HumanSkills), [HumanTrajs](https://huggingface.co/datasets/allenai/MolmoWeb-HumanTrajs)
- [UI-TARS-1.5-7B](https://huggingface.co/ByteDance-Seed/UI-TARS-1.5-7B)
- [FormFactory 확인 커밋](https://github.com/formfactory-ai/formfactory/tree/b7ef0d669d77d2afd41ff4d51ab31becbdeff30b)
- [MiniWoB 고정 소스와 MIT 라이선스](https://github.com/Farama-Foundation/MiniWoB-plusplus/tree/33c3b4ddef8c6eb67c57a29663d844b1eda7e614)
