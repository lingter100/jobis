# DOM 우선 폼 에이전트 기준선

S15P31B103-214 / ADR-0080 / EXP-0066. **독립 합성 평가 모듈이며 제품 PC 앱에 연결한 기능이 아니다.**
기존 시각 모델·자료·LG adapter·중앙 API는 보존한다. 새 Qwen3.5-4B는 이번에 학습하지 않았다.

## 처리 경로

`DOM/ARIA 속성 → 현재 요소 참조 → 정확한 대응은 규칙, 미해결 의미 대응은 모델 → 허용 JSON → 원문/파일 실행 → 저장·새 context 재조회`

| 모듈 | 책임 |
| --- | --- |
| dom.py | 표준 입력, textarea, contenteditable, 허용 출처 iframe, open Shadow DOM 관찰. 비밀번호·입력 원문 제외 |
| materials.py | 실행기에만 원문/경로 보유. owner/application/revision/승인/hash 검사, 모델에는 설명·질문·길이·유형 제공 |
| policy.py | RulePolicy 정확한 문구 대응, ModelPolicy 전체 행동 비교, HybridPolicy 미해결 필드 하나만 모델에 질의 |
| executor.py | snapshot/요소/기존값 재검사, fill/select/check/upload/next/save_draft, 원문 보존·길이/첨부 제한 |
| lab.py | 개인정보 없는 9개 합성 사례와 별도 저장 서버. 실제 전달된 사진/PDF 바이트를 저장 oracle로 검사 |
| evaluate.py | 모든 실패를 분모에 포함. 모델의 done과 실제 저장·재조회 일치를 별도 판정 |

JSON은 `snapshot_id, action, field_ref, material_ref, reason`만 허용한다. 모델이 원문·경로·selector·Playwright 코드를 생성하지 않는다. 참조는 현재 snapshot에서만 사용하며 다음 동작 전에 다시 관찰한다. 승인 없는 자료는 기본 거절한다. 최종 제출 도구는 없고 동의 입력도 차단한다.

## 실행

`services/ai`에서 기존 Python/Playwright 환경을 사용한다. 별도 패키지 추가는 없다. 출력은 Git 밖의 새 폴더를 지정하며 기존 결과를 덮어쓰지 않는다.

```powershell
$env:PYTHONUTF8='1'
$env:PYTHONPATH=(Get-Location).Path
python -m modeling.form_agent.evaluate --out C:/private/dom-rule --policy rule
python -m modeling.form_agent.evaluate --out C:/private/dom-hybrid `
  --endpoint http://127.0.0.1:8893/v1 --model jobis-dom4b `
  --model-ref Qwen/Qwen3.5-4B@851bf6e806efd8d0a36b00ddf55e13ccb7b8cd0a --policy hybrid
python -m pytest tests/test_dom_form_agent.py -q
```

위 endpoint는 모델이 평가 PC에서 접근 가능한 loopback에 있을 때의 예다. GPU는 서버 내부 모델 API와 기존 인증 브라우저의 작업 큐로 연결해 비교했다. 쿠키/토큰을 이 모듈에 전달하지 않는다. 원격 모델을 임의로 외부 공개하지 않는다. 실제 서버 모델과 `--model-ref`의 일치는 실행자가 검증해야 한다.

GPU 시험 조건: Device0, BF16, context 8192, max_num_seqs 1, temperature 0, seed 214, 출력 1024, thinking off, image/video 0. vLLM 0.32 요청 로그 비활성화 옵션은 `--no-enable-log-requests`다. 예산 0.10의 프로세스 VRAM 실측 피크 14,600MiB(약14.26GiB). 가중치만의 크기가 아니며 이번 추론 서버는 시험 후 종료했다.

## 결과와 해석

EXP-0066의 같은 합성 9건(정상6/거절3)에서 규칙은 정상5/6, 전체 행동 모델은2/6, 결합은6/6이었다. 결합은 모델55회 대신2회 호출했으나 **답변이 없는 사례에서 무관한 답변을 저장한 실패1건**이 남았다. 따라서 이 결과를 실제 사이트 정확도·제품 배포 가능 판정으로 쓰지 않는다. 정확한 답변이 여러 개인 경우의 거절은 규칙의 성과다.

`manifest.json`은 사례·source hash·모델 revision을, `steps.json`은 관찰/행동/검증을, `calls.json`은 모델 원본 출력·사용량·요청 hash를 보관한다. calls의 server_seconds와 summary의 서버 지연 집계는 중계가 계측해 반환할 때만 제공한다. PC 왕복·전체 흐름 시간과 구분한다. 원문·파일/개인 자료로 실험할 경우 지금의 상세 로그를 그대로 사용하면 안 된다.

## 제품 연결 전 남은 조건

- 중앙의 실제 로그인 사용자·공고/직무·문항 binding·최신 revision/실행권/취소를 기존 계약으로 확인해야 한다. 현재 Materials는 합성 시험용 승인 자료 저장소이며 실제 권한 부여 기능이 아니다.
- 정확히 같은 라벨도 반복 학력/경력, 다른 회사·직무에서는 다른 자료일 수 있다. 문항/entry_id 바인딩 없이 제품에서 자동 확정하지 않는다. 현재 같은 frame/group/label/kind가 중복되면 중단한다. 반복 행·라디오 그룹 상태 추적은 후속이다.
- 버튼 문구만으로 실제 사이트의 저장 효과를 보장하지 못한다. 실제 임시저장/제출 경계, 파일 영속성, 신규 context의 인증 복구는 PC 실행기와 사이트별 결과 검증이 필요하다.
- DOM만으로 closed Shadow DOM·Canvas·복잡한 에디터·숨은 조건부 문항 존재를 보장하지 않는다. 현재 장문 필드 후보 검출을 전체 지원서 문항 F1로 보고하지 않는다. Vision fallback은 아직 연결하지 않았다.
- 답변 없음·유사하지만 다른 질문·복수 후보와 다양한 파일/반복 행을 중심으로 CPU 합성 학습 자료를 확장한다. 이 9건은 개발 smoke로 고정하고 학습에 넣지 않는다. 별도 구조/사이트 단위 holdout을 고정한 뒤 의미 대응/거절 LoRA를 비교한다.
- 일반 사이트 자동 입력은 의미 매칭 오답을 개선하고 기존 권한·저장·PC 회귀를 통과한 뒤에만 연결한다. 기능 완성 전 develop merge·배포하지 않는다.
