# DOM 우선 폼 에이전트 기준선

S15P31B103-214 / ADR-0080·0081 / EXP-0089·0074. **독립 합성 평가 모듈이며 제품 PC 앱에 연결한 기능이 아니다.**
기존 시각 모델·자료·LG adapter·중앙 API는 보존한다. EXP-0089은 무학습이며, 의미 선택 LoRA는 EXP-0090에서 별도 비교한다.

## 처리 경로

`DOM/ARIA 속성 → 현재 요소 참조 → 정확한 대응은 규칙, 미해결 의미 대응은 모델 → 허용 JSON → 원문/파일 실행 → 저장·새 context 재조회`

| 모듈 | 책임 |
| --- | --- |
| dom.py | 표준 입력, textarea, contenteditable, 허용 출처 iframe, open Shadow DOM 관찰. 비밀번호·입력 원문 제외 |
| materials.py | 실행기에만 원문/경로 보유. owner/application/revision/승인/hash 검사, 모델에는 설명·질문·길이·유형 제공 |
| policy.py | RulePolicy 정확한 문구 대응, ModelPolicy 전체 행동 비교, HybridPolicy 미해결 필드 하나만 모델에 질의 |
| matching.py / ReferencePolicy | 한 필드의 자료 ID 또는 없음만 모델이 선택. 동작·참조·권한은 코드가 결정 |
| executor.py | snapshot/요소/기존값 재검사, fill/select/check/upload/next/save_draft, 원문 보존·길이/첨부 제한 |
| lab.py | 개인정보 없는 9개 합성 사례와 별도 저장 서버. 실제 전달된 사진/PDF 바이트를 저장 oracle로 검사 |
| evaluate.py | 모든 실패를 분모에 포함. 모델의 done과 실제 저장·재조회 일치를 별도 판정 |
| selection_dataset.py / topics.py | 의미 유형별 고정 분할과 schema gold. 브라우저 입력·저장·재조회 확인 후 예제 생성 |
| match_evaluate.py / selection_train.py | 규칙 매칭 없이 의미 모델 평가, 정답 출력 토큰만 LoRA 학습, dev loss 선택, test 미사용 |
| selection_replay.py | 고정 모델 출력을 실제 합성 DOM에 실행하고 저장·새 context 재조회. 의미 정답과 원문 보존 별도 채점 |

JSON은 `snapshot_id, action, field_ref, material_ref, reason`만 허용한다. 모델이 원문·경로·selector·Playwright 코드를 생성하지 않는다. 참조는 현재 snapshot에서만 사용하며 다음 동작 전에 다시 관찰한다. 승인 없는 자료는 기본 거절한다. 최종 제출 도구는 없고 동의 입력도 차단한다.

기본 ReferencePolicy의 모델 출력은 더 좁은 `{material_ref: <ID 또는 __none__>}`다. 위 실행 JSON은 코드가 만든다. 이전 정책은 비교 재현용이다. `eligible_candidates`의 타입·UTF-16 분량·MIME 검사 성과를 모델 추론 성과와 혼동하지 않는다. 확장자만 적힌 `accept`와 반복 그룹·복잡한 선택 UI는 아직 보수적으로 보류한다.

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

의미 선택의 별도 자료 생성·평가·학습(모든 출력은 새 폴더):

```powershell
python -m modeling.form_agent.selection_dataset --out C:/private/selection-data
python -m modeling.form_agent.match_evaluate --data C:/private/selection-data `
  --out C:/private/selection-base-dev --split dev --endpoint http://127.0.0.1:8893/v1 `
  --model jobis-dom4b --model-ref '고정된-모델-revision'
python -m modeling.form_agent.evaluate --out C:/private/reference-smoke --policy reference `
  --endpoint http://127.0.0.1:8893/v1 --model jobis-dom4b --model-ref '고정된-모델-revision'
python -m modeling.form_agent.selection_replay --data C:/private/selection-data `
  --predictions C:/private/selection-base-dev --split dev --out C:/private/base-replay
```

학습은 GPU 서버에서 `CUDA_VISIBLE_DEVICES=0`을 지정해 아래와 같이 실행한다. 기존 환경을 바꾸지 않고 모델·자료 해시를 확인한다. 이 명령은 학습 상한 외 8GiB 여유를 검사하며, 공유 실행은 사용자 승인 범위에서만 사용한다. PyTorch 상한 외 프로세스 전체 메모리·시간 감시도 별도 감독 프로세스로 유지한다.

```bash
CUDA_VISIBLE_DEVICES=0 python -m modeling.form_agent.selection_train \
  --data /private/selection-train-dev --model /private/base-model \
  --model-ref 'fixed-model-revision' --out /private/selection-lora \
  --epochs 2 --allow-shared-gpu --max-memory-gib 22
```

학습 입력 묶음에는 train/dev JSONL과 report만 전송하며 test 파일은 넣지 않는다. 후속 시험 추론은 field/candidates만 요청하고 gold/completion은 보내지 않는다. 전처리는 정답 토큰 경계를 실제 tokenizer로 확인하고 초과 입력을 자르지 않고 중단한다. BF16, r16/alpha32, 언어 attention만 학습하며 vision은 동결한다. 생성기 후보 560건에서 입력 중복4건 제외 후396/80/80이다. 긍정224건은 정확 입력·첨부·저장·새 context 재조회, 나머지는 미입력/미저장을 확인했다. **단일 필드 자료 수이며 전체 지원서 수가 아니다.**

구조는 train native/fieldset, dev Shadow DOM, test iframe으로 분리했다. 의미 모델에는 정규화된 필드가 전달되므로 이 구조 분리는 DOM 관찰 경로 검증이며 모델의 HTML 이해 성능을 뜻하지 않는다. 의미 유형은20/4/4개로 나누고 heldout 유형 설명을 train 후보에서도 제외했다. 새 양식의 반복 행·조건부 문항 전체를 대표하지 않는다.

위 endpoint는 모델이 평가 PC에서 접근 가능한 loopback에 있을 때의 예다. GPU는 서버 내부 모델 API와 기존 인증 브라우저의 작업 큐로 연결해 비교했다. 쿠키/토큰을 이 모듈에 전달하지 않는다. 원격 모델을 임의로 외부 공개하지 않는다. 실제 서버 모델과 `--model-ref`의 일치는 실행자가 검증해야 한다.

EXP-0089의 GPU 시험 조건: Device0, BF16, context 8192, max_num_seqs 1, temperature 0, seed 214, 출력 1024, thinking off, image/video 0. vLLM 0.32 요청 로그 비활성화 옵션은 `--no-enable-log-requests`다. 예산 0.10의 프로세스 VRAM 실측 피크 14,600MiB(약14.26GiB). 가중치만의 크기가 아니며 해당 추론 서버는 시험 후 종료했다. EXP-0090의 의미 선택은 출력128토큰이며 별도 측정값을 사용한다.

## 결과와 해석

EXP-0089의 같은 합성 9건(정상6/거절3)에서 규칙은 정상5/6, 전체 행동 모델은2/6, 결합은6/6이었다. 결합은 모델55회 대신2회 호출했으나 **답변이 없는 사례에서 무관한 답변을 저장한 실패1건**이 남았다. 따라서 이 결과를 실제 사이트 정확도·제품 배포 가능 판정으로 쓰지 않는다. 정확한 답변이 여러 개인 경우의 거절은 규칙의 성과다.

`manifest.json`은 사례·source hash·모델 revision을, `steps.json`은 관찰/행동/검증을, `calls.json`은 모델 원본 출력·사용량·요청 hash를 보관한다. calls의 server_seconds와 summary의 서버 지연 집계는 중계가 계측해 반환할 때만 제공한다. PC 왕복·전체 흐름 시간과 구분한다. 원문·파일/개인 자료로 실험할 경우 지금의 상세 로그를 그대로 사용하면 안 된다.

## 제품 연결 전 남은 조건

- 중앙의 실제 로그인 사용자·공고/직무·문항 binding·최신 revision/실행권/취소를 기존 계약으로 확인해야 한다. 현재 Materials는 합성 시험용 승인 자료 저장소이며 실제 권한 부여 기능이 아니다.
- 정확히 같은 라벨도 반복 학력/경력, 다른 회사·직무에서는 다른 자료일 수 있다. 문항/entry_id 바인딩 없이 제품에서 자동 확정하지 않는다. 현재 같은 frame/group/label/kind가 중복되면 중단한다. 반복 행·라디오 그룹 상태 추적은 후속이다.
- 버튼 문구만으로 실제 사이트의 저장 효과를 보장하지 못한다. 실제 임시저장/제출 경계, 파일 영속성, 신규 context의 인증 복구는 PC 실행기와 사이트별 결과 검증이 필요하다.
- DOM만으로 closed Shadow DOM·Canvas·복잡한 에디터·숨은 조건부 문항 존재를 보장하지 않는다. 현재 장문 필드 후보 검출을 전체 지원서 문항 F1로 보고하지 않는다. Vision fallback은 아직 연결하지 않았다.
- 답변 없음·유사하지만 다른 질문·복수 후보와 다양한 파일/반복 행을 중심으로 CPU 합성 학습 자료를 확장한다. 이 9건은 개발 smoke로 고정하고 학습에 넣지 않는다. 별도 구조/사이트 단위 holdout을 고정한 뒤 의미 대응/거절 LoRA를 비교한다.
- 일반 사이트 자동 입력은 의미 매칭 오답을 개선하고 기존 권한·저장·PC 회귀를 통과한 뒤에만 연결한다. 기능 완성 전 develop merge·배포하지 않는다.

## 회사·직무·반복·조건·단계 검증 (214 후속)

`scope.py`는 지원 대상(owner/application/company/posting/position/form_revision)과 단계·반복 항목에 승인 자료를 묶는다. 현재 승인 공급자는 후보 조회/실행/단계 이동 때 다시 호출된다. revision·원문/파일 해시뿐 아니라 자료 설명과 종류의 metadata hash도 확인한다. 이는 중앙 인증을 구현한 HTTP API가 아니며 독립 호출 계층의 Authority를 요구하는 실험 계약이다.

`flow.py`의 FlowController는 현재 DOM의 region/fieldset/ARIA group 문맥과 살아 있는 핸들로 반복 이력을 구분한다. FlowPlan에는 현재 대상, 정확한 URL, 단계·이력 항목 순서와 확인된 필수 필드 범위가 필요하다. 범위가 없는 상태를 완료로 추측하지 않는다. 모델은 제한된 후보에서 자료 ID만 선택할 수 있고 실행·진행 권한은 얻지 않는다. 기본 실험은 정확 라벨 선택만 사용한다.

- 동일 라벨의 두 경력을 서로 다른 entry에 연결하고 각 단계의 false 체크도 따로 확인한다.
- 새 행/다음 단계가 실제 나타나지 않으면 중단한다. 조건부 필수 문항이 늦게 나타나거나 누락되면 완료로 처리하지 않는다.
- 확인 안 된 기존 값, 동의, 행 재정렬, 처리한 필드 변경/재마운트, 권한 철회는 중단한다.
- save_draft 반환은 요청만 뜻한다. 실제 저장·새 context 재조회 검증 없이는 성공이 아니다.

실행 예 (services/ai, 개인정보 없는 로컬 Chromium만 사용):

```powershell
python -m modeling.form_agent.flow_evaluate --out <새 경로>/legacy --policy legacy
python -m modeling.form_agent.flow_evaluate --out <새 경로>/legacy-target --policy legacy-target
python -m modeling.form_agent.flow_evaluate --out <새 경로>/scoped --policy scoped
pytest tests/test_dom_material_scope.py tests/test_dom_scoped_flow.py
```

24개 사례는 회사 2 × 직무 2 × 구조 3 × 분기 2의 같은 생성기 변형이다. 3단계·반복 경력 2행·사진/증명서/회사별 포트폴리오를 저장하고 서버 수신 바이트 해시와 재조회 값을 비교한다. `legacy-target`은 회사/직무만 미리 제한한 기존 정책으로, 단계/반복 개선 효과를 구분하는 대조군이다.

결과는 manifest(소스 해시), gold, steps, result, summary와 성공한 `episodes.jsonl`이다. episode에는 Target·FlowPlan·문맥·제한된 후보·검증된 선택/행동을 담는다. `split=unassigned`, `split_group=scoped-flow-v1-generator`이며 기존 학습/평가 세트에 자동 편입하지 않는다. 한 생성기를 무작위 train/test로 나누어 일반화 점수를 만들지 않는다. 원본·사진·파일·실험 출력은 Git 밖에 둔다.

현재 계획과 필수 필드 범위는 합성 스키마가 제공한다. 범용 사이트의 계획 자동 발견, 중앙 승인·PC 제품 연결, 실제 사이트 저장 성공 및 모델 의미 선택 성능을 구현/측정했다고 보고하지 않는다. 결정과 실측은 ADR-0082·EXP-0091를 참고한다.

## 미학습 복합 양식의 기본/LoRA 비교

`heldout_forms.py`는 기존 train/dev/test 문구와 정확히 겹치지 않는 30개 새 복합 양식을 HTML·자료·gold·파일 해시와 함께 동결한다. 구조는 grid tabs/accordion/open Shadow DOM dialog이며 같은 생성기의 변형이다. 정상12/답변없음6/모호답변6/파일없음6, 반복2행·조건부 자료·3단계다. 의미 유형 일부는 기존 학습과 같으므로 모든 의미가 새로운 시험이라고 부르지 않는다.

`heldout_evaluate.py`는 같은 FlowController에 실제 SemanticMatcher를 연결한다. 자료 원문은 생성하지 않는다. 모델에는 field/candidates만 주고, gold는 선택 뒤 채점에만 사용한다. 원문 복사 성공, 적절한 자료 선택, 실제 저장·새 context 재조회 성공을 별도로 보고한다. `MATERIAL_MISSING` 조기 중단 이후의 미방문 문항을 정답으로 집계하지 않는다.

```powershell
python -m modeling.form_agent.heldout_evaluate --data <새 동결 경로> --build-from <기존 selection-data 경로>
python -m modeling.form_agent.heldout_evaluate --data <동결 경로> --out <기본 결과 경로> --endpoint http://127.0.0.1:8899/v1 --model jobis-dom4b --model-ref <고정 기본 revision>
# 같은 endpoint의 실제 모델 경로를 확인하고 LoRA로 순차 교체한 뒤 별도 out으로 동일 실행
python -m modeling.form_agent.heldout_probes --capture-from <동결 경로> --probes <새 probe 경로>
python -m modeling.form_agent.heldout_probes --probes <고정 probe 경로> --flow <모델 흐름 결과> --out <새 보조 결과> --endpoint http://127.0.0.1:8899/v1
pytest tests/test_heldout_form_data.py tests/test_heldout_form_evaluation.py
```

조기 중단에 따라 호출 수가 달라지므로 `heldout_probes`는 같은 양식의 성명·문항2·포트폴리오 총120개를 별도 고정한다. 동일 데이터 해시와 정확히 같은 field/candidates일 때만 기존 결과를 재사용하며 나머지는 추가 질의한다. 원래 흐름의 실패를 보조 평가 성공으로 덮지 않는다. 생성 스키마 정답을 반환하는 CPU oracle은 환경 검증용이며 모델 점수가 아니다.

문항 원문·길이·필수 검출은 DOM 코드의 결과다. 중앙 승인·단계/반복/조건부 계획은 합성 입력이다. 새 사이트 전체를 모델이 발견하고 조작하는 기능, 실제 사이트 정확도와 구분한다. 실측·공유 GPU 조건·실패 사례는 EXP-0076, 평가 결정은 ADR-0083에 남긴다.

EXP-0076 고정120개 자료 선택은 기본97/120에서 LoRA115/120, 정상 흐름의 저장·새 context 재조회는2/12에서9/12였다. LoRA는 오선택0이나 적합 답변 누락5건이 남았다. 양식·모델·프롬프트를 평가 중 조정하지 않았고 이 세트는 계속 평가 전용이다. 기존 자료·모델을 제품 기본값으로 승격하거나 합성 완주율을 실제 사이트 정확도로 해석하지 않는다.

## 표현 보충과 자료 ID 민감도 진단

`selection_stability`는 새 dev12원형을 만든 뒤 동일 입력 반복/후보 순서/ID/둘 다 변형을 각각5seed로 비교한다. 각 정책240요청은 독립 사례240개가 아니다. 기존 의미 유형을 재사용하며 정답은 채점에만 쓴다. `ShortReferenceMatcher`는 요청 내부에서만 자료 ID를 r0/r1로 축약하고 응답을 원래 승인 ID로 되돌린다. 답변·파일 원문, 회사·직무 범위와 실행 권한은 바꾸지 않는다. 기본 SemanticMatcher와 제품 경로는 자동 교체하지 않는다.

```powershell
python -m modeling.form_agent.selection_stability --data <새 진단 경로> --build-from <기존 selection-data>
python -m modeling.form_agent.selection_stability --data <진단 경로> --out <native 결과> --endpoint http://127.0.0.1:8899/v1 --model-ref <확인한 모델 revision> --policy native
python -m modeling.form_agent.selection_stability --data <진단 경로> --out <short 결과> --endpoint http://127.0.0.1:8899/v1 --model-ref <같은 모델 revision> --policy short
python -m modeling.form_agent.selection_augmentation --prior <기존 selection-data> --heldout <고정 30흐름 경로> --diagnostic <진단 경로> --out <새 보충 경로>
```

추가 표현40개 ×5조건의200개 단일 필드를 실제 입력/첨부/저장/재조회 또는 미입력/미저장으로 검증한다. 중복2개를 제외한198개를 기존 train396개에 추가해594개로 포장한다. 기존 dev80의 바이트를 유지하고 test는 포장하지 않는다. 기존 train/dev/test와 고정30흐름·새 진단의 필드 문구 정확 중복, dev/test 의미 유형 유입, 학습 메시지/정답/해시 불일치를 차단한다. 의미 유형은20개 그대로이고 독립 사이트가 추가되는 것은 아니다. 이 명령은 GPU 학습을 실행하지 않는다.

고정 회귀는 기존 평가 함수에 matcher만 전달한다. 각 evaluate 호출에는 별도 matcher를 생성해 호출 수를 섞지 않는다. probe의 flow 경로는 같은 정책으로 실행한 결과여야 한다.

```python
from pathlib import Path
from modeling.form_agent.matching import SemanticMatcher
from modeling.form_agent.reference_encoding import ShortReferenceMatcher
from modeling.form_agent.match_evaluate import evaluate as selection
from modeling.form_agent.heldout_evaluate import evaluate as flow
from modeling.form_agent.heldout_probes import evaluate as probes

def matcher():
    return ShortReferenceMatcher(SemanticMatcher('http://127.0.0.1:8899/v1', 'jobis-dom4b'))

# 데이터/출력 경로와 model_ref는 실제 고정 묶음에 맞춰 설정한다.
model_ref = '확인한 모델 revision/short-reference-v1'
selection(Path('selection-data'), 'test', Path('새-test-결과'), matcher(), model_ref)
flow(Path('고정-30흐름'), Path('새-flow-결과'), matcher(), model_ref)
probes(Path('고정-probes'), Path('새-flow-결과'), Path('새-probe-결과'), matcher())
```

실측·원본 위치·제한은 EXP-0077, 결정은 ADR-0087를 참고한다. EXP-0077 당시에는 추가 LoRA 대조 학습 전이라 새 자료의 효과가 확인되지 않았다. 후속 비교는 아래와 EXP-0092에 남겼다. 이 고정 세트는 이미 실패를 분석한 회귀 자료이며 새로운 독립 평가로 재명명하지 않는다.

## 보충 학습 전 새 시험 고정과 같은 예산 비교

`prospective_forms`는 추가 학습 전에 새 문구·자료 후보·회사/직무·자료 ID를 고정한다. 표준 label, 중첩 fieldset, iframe 안 open Shadow DOM의 3개 구조 × 대상 2개 × 조건 5개로 30흐름을 만든다. 모델에 물어보는 성명·문항 2개·포트폴리오 문구는 기존 자료와 정확 중복을 검사한다. 의미 유형 일부와 규칙으로 처리하는 이력 라벨, 저장 실행 코드는 재사용한다. 따라서 독립 사이트 30개 또는 모든 의미가 처음인 시험이라고 부르지 않는다.

```powershell
python -m modeling.form_agent.prospective_forms --prior <기존 train-dev-test> --augmented <594건 train-dev> --old-heldout <기존 복합양식> --diagnostic <dev12 진단자료> --out <새 시험 경로>
python -m modeling.form_agent.heldout_probes --capture-from <새 시험 경로> --probes <새 probe 경로>
pytest tests/test_prospective_forms.py tests/test_heldout_form_data.py tests/test_heldout_form_evaluation.py
```

CPU 정답 실행기로 양식의 입력·저장·재조회를 확인하고 manifest/probes 해시와 동결 시점을 남긴 **뒤** 모델을 평가한다. CPU 정답 실행 성공은 시험 환경 확인이며 모델 성적이 아니다. 새 시험에서도 위의 `ShortReferenceMatcher`를 동일하게 사용한다. iframe의 상태·저장·재조회는 실제 내부 문서에서 확인한다.

추가 LoRA는 같은 기본 모델에서 두 번 독립 시작한다. 594건 × 2회와 기존 396건 × 3회를 비교하면 둘 다 1,188예제·150 optimizer step이다. 읽은 토큰 수와 epoch 경계는 같지 않으며 `encode-check.json`에 토큰 수를 별도 기록한다. 실제 시간까지 같은 실험은 아니다. GPU는 Device0에서 한 작업씩 쓰고 외부 감독기로 전체 프로세스 사용량·남은 공간을 확인한다.

```powershell
# GPU 서버에서 사전 여유 확인·프로세스 감독 아래 실행한다. 두 명령을 동시에 시작하지 않는다.
python -m modeling.form_agent.selection_train --data <594건 train-dev> --model <고정 기본 모델> --model-ref <기본 revision> --out <새 C2 경로> --epochs 2 --allow-shared-gpu --max-memory-gib 22 --checkpoint-selection final
python -m modeling.form_agent.selection_train --data <396건 train-dev> --model <같은 고정 기본 모델> --model-ref <같은 revision> --out <새 C1 경로> --epochs 3 --allow-shared-gpu --max-memory-gib 22 --checkpoint-selection final
```

`--checkpoint-selection final`은 마지막 epoch를 **학습 전에** 선택하는 비교용 옵션이다. 기본 옵션 `minimum-dev-loss`는 기존 동작을 유지한다. `best_epoch`는 dev 손실이 가장 작았던 epoch이고, 실제 평가할 모델은 `selected_epoch`다. `adapter-best` 디렉터리 이름은 호환성을 위해 유지했으므로 이름만 보고 최소 dev 모델이라고 판단하지 않는다. 실제 선택 규칙·epoch·가중치 해시를 함께 확인한다.

기존 396건 LoRA(C0), 같은 예산 반복(C1), 보충 학습(C2)을 새 고정 시험으로 비교한다. C1/C2는 기존 test 80건과 복합 30흐름도 동일하게 회귀한다. C1의 회귀 추가는 새 모델의 추론 결과를 보기 전에 정했고 EXP-0092에 시점과 이유를 남겼다. 시험 점수에 따라 중간 모델·학습량·프롬프트를 다시 고르지 않는다. 성적이 같으면 개선을 증명하지 못한 것으로 남긴다. 구체적인 사전 조건과 실측은 EXP-0092, 선택 이유는 ADR-0085를 따른다.

EXP-0092 결과는 기존 test 80 정답 C0 76/C1 77/C2 73개였다. C2는 새 양식에서 잘못된 파일 저장도 1건 나와 미채택한다. C1은 오선택 1건이 남아 후속 독립 검증 후보로만 보관한다. 기존 실험 자료를 보존하며, 제품 기본 모델을 자동으로 설정하지 않는다. C0도 첫 LoRA 후보 이름이며 훈련 전 기본 가중치와 다르다.

## 실제 제품 설명 계약의 평가와 보강

제품의 중앙 API는 실제 회원의 선택 자료에서 자소서 본문/파일 바이트를 빼고 문항·자료 설명과 임시 참조만 전달한다. AI 내부 경로는 `app/ai/material_match_router.py`, 공통 프롬프트는 `app/ai/material_selection_protocol.py`다. 자세한 요청·권한·환경 설정은 [중앙 자료 계약](../../../../docs/contracts/central-automation-materials.md)을 따른다. 기본은 비활성이다. 제품의 후보 필터와 실행 승인은 모델 점수와 별도로 유지한다.

```powershell
# 기존 test의 원문/정답은 유지하고 제품 최소 설명으로 고정. 새 독립 시험이 아니다.
python -m modeling.form_agent.product_evaluate --source <dataset-v3> --data <새-평가-경로>
python -m modeling.form_agent.product_evaluate --data <새-평가-경로> --out <새-결과-경로> --endpoint http://127.0.0.1:8893/v1 --model-ref <확인한-checkpoint>
# train/dev만 읽어 형식·후보 순서를 보강. test와 개인 원문은 넣지 않는다.
python -m modeling.form_agent.product_training --source <dataset-v3> --out <새-train-dev-경로>
# 제품 혼합 후보·반복 이력의 12상황 × 순서3. 생성 뒤 C1/C3 비교 전에 hash 고정.
python -m modeling.form_agent.product_probes --out <새-진단-경로>
```

EXP-0104의 제품 형식 80건은 기본 54/C1 74 정답이다. 모델을 부르지 않은 빈 후보 8개를 빼면 각각 46/72, 66/72다. C1 오선택 2·누락 4가 남아 제품 승격을 보류한다. 이전 풍부한 관찰 형식의 77/80과 직접 같은 조건이라고 비교하면 안 된다. 단일 문항 선택 성적을 전체 지원서 저장 성공률로 부르지 않는다.

제품 형식 보강은 원래 정답의 자료 정체성을 유지한 채 설명을 줄이고 후보 순서를 바꾼다. 396개 원본에 588개 변형을 추가한 train984와 dev147을 만들었다. 새로운 588개 사이트/브라우저 시연을 수집했다는 뜻은 아니다. 기존 원본의 실행 검증을 상속한 의미 선택 자료 변환이다. 제품 형식 LoRA 사전 조건과 결과는 EXP-0105에 남긴다.

EXP-0105의 C3는 75/80이나 오선택 2건을 줄이지 못했고, 혼합 진단은 C1 32/36 대비 C3 31/36으로 미채택했다. 추가 학습 완료 자체를 개선으로 표시하지 않는다. EXP-0106에서는 C1에 `--policy order_consensus`를 적용해 새 추론으로 비교했다. 80건은 정답 73·오선택 2·누락 5, 36건은 정답 33·오선택 0·누락 3이다. 이는 전체 정답 증가가 아니라 오선택/누락 절충이다. `single`과 동일 조건으로 비교하고 `model_decisions`(문항 수), `inference_requests`(추론 요청 시도 수)를 나눠 기록한다. 옛 `model_calls`는 호환용 문항 수이므로 비용 계산에 쓰지 않는다. 실제 제품은 기능 기본 비활성을 유지하며 켰을 때만 순서 교차 확인 정책을 사용한다. 실제 기업 전체 저장 성공률은 아직 이 점수로 설명할 수 없다.

## 파일 용도 실행 검증 (174·214 후속)

`executor.execute`는 첨부 전 파일의 용도를 별도로 검사한다. 중앙 자료의 승인된 `purpose`를
`Material`에 연결하며 이 값은 자료 승인 메타데이터 해시에 포함된다. 알 수 없는 용도나 여러
종류를 동시에 요구하는 칸은 사용자 확인으로 넘긴다. 자유 파일 제목이나 모델 설명으로
`OTHER` 자료를 포트폴리오로 바꾸지 않는다. 기존 고정 실험 자료는 정해진 8개 종류의 라벨만
호환한다. 새 제품 자료의 유형은 중앙 category에서 전달해야 한다.

이는 모델 정확도 개선이 아니라 오입력 차단이다. 질문·답변 의미, 모든 파일 종류 및 실제
사이트 저장 성공을 보장하지 않는다. 고정 평가 원본은 바꾸지 않고 실행기 버전을 구분한다.
근거: ADR-0088, EXP-0093. `tests/test_file_purpose_guard.py`에서 잘못된 PDF가 브라우저에
전달되지 않는지와 승인 뒤 유형 변경 거부를 검증한다.
