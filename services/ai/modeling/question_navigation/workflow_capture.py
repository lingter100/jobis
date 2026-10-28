"""로그인 뒤 전용 Playwright 페이지의 관찰·행동·결과를 비공개로 기록한다."""

from contextlib import asynccontextmanager
from datetime import UTC, datetime

from .trace_capture import record_trace, write_json

KINDS = {"observe", "inspect", "extract_questions", "fill", "select", "upload", "save_draft", "reopen", "verify_saved"}


def now():
    return datetime.now(UTC).isoformat()


async def observe(page):
    """값은 원본 증거에만 보관한다. 이 반환값을 학습 JSONL에 그대로 넣지 않는다."""
    return {
        "at": now(),
        "url": page.url,
        "snapshot": await page.locator("body").aria_snapshot(),
        "fields": await page.locator("input,textarea,select").evaluate_all(
            """elements => elements.filter(e => e.type !== 'password').map(e => ({
                tag: e.tagName, type: e.type, name: e.name, id: e.id,
                value: e.value, checked: e.checked, disabled: e.disabled,
                files: e.files ? [...e.files].map(f => ({name:f.name,size:f.size,type:f.type})) : null
            }))"""
        ),
    }


class WorkflowRecorder:
    def __init__(self, page, folder, site, group, observer=observe):
        self.page, self.folder, self.observer = page, folder, observer
        self.record = {
            "schema_version": "jobis-private-workflow-record.v1",
            "site": site,
            "group": group,
            "startedAt": now(),
            "events": [],
            "sensitive_raw": True,
            "training_use": "not_approved",
            "coverage": "wrapped_steps_only; trace covers context calls during recording",
        }
        self.flush()

    def flush(self):
        write_json(self.folder / "workflow.json", self.record)

    async def step(self, action, operation):
        """operation은 호출자가 승인 범위를 지켜 제공한다. 기록기는 실행 권한 검증기가 아니다."""
        if action.get("kind") not in KINDS:
            raise ValueError("UNSUPPORTED_WORKFLOW_ACTION")
        if not set(action) <= {"kind", "target", "purpose", "material_ref", "mode"}:
            raise ValueError("ACTION_METADATA_INVALID")
        # 관찰에 실패하면 입력을 실행하지 않는다. 성공 시 실행 전에 디스크에 남긴다.
        before = await self.observer(self.page)
        event = {
            "id": f"step-{len(self.record['events']) + 1:03}",
            "action": action,
            "before": before,
            "startedAt": now(),
            "status": "running",
        }
        self.record["events"].append(event)
        self.flush()
        operation_failed = False
        try:
            result = await operation()
            event["status"] = "completed"
            return result
        except BaseException as error:
            operation_failed = True
            event.update(status="failed", error_type=type(error).__name__)
            raise
        finally:
            event["finishedAt"] = now()
            try:
                event["after"] = await self.observer(self.page)
            except BaseException as error:
                event.update(after=None, after_error_type=type(error).__name__)
                if not operation_failed:
                    event["status"] = "unverified"
                    raise
            finally:
                self.flush()


@asynccontextmanager
async def record_workflow(page, output_root, *, site, group):
    """로그인 완료 뒤 새 전용 컨텍스트에서 사용. 로그인 자체는 기록하지 않는다."""
    async with record_trace(page.context, output_root) as folder:
        recorder = WorkflowRecorder(page, folder, site, group)
        try:
            yield recorder
        finally:
            recorder.record["finishedAt"] = now()
            recorder.flush()
