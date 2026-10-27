"""회원 요청을 중앙에서 임대받아 실제 공개 양식을 확인하는 CPU 작업자."""

import logging
import os
import re
import threading
from urllib.parse import urlsplit

import httpx

from .form_observation import FormObservation
from .greenhouse_form import ObservationError
from .public_form import observe, target

LOG = logging.getLogger(__name__)


class FormCheckWorker:
    def __init__(self, endpoint, token, *, client=None, observer=observe):
        parsed = urlsplit(endpoint)
        if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
                or parsed.query or parsed.fragment or parsed.path != "/internal/application-form-observations"
                or any(ord(c) < 33 for c in endpoint) or len(token) < 32 or "\n" in token or "\r" in token):
            raise ValueError("양식 작업자의 HTTPS 중앙 주소와 전용 인증 설정을 확인하세요")
        self.endpoint = endpoint
        self.headers = {"Authorization": "Bearer " + token}
        self.client = client or httpx.Client(timeout=20, trust_env=False)
        self.owns_client = client is None
        self.observer = observer
        self.stop = threading.Event()
        self.thread = None

    def step(self):
        response = self.client.post(self.endpoint + "/jobs/claim", headers=self.headers, follow_redirects=False)
        if response.status_code != 200:
            return "claim_unavailable"
        job = response.json()
        if job.get("status") == "idle":
            return "idle"
        if (job.get("status") != "claimed" or not re.fullmatch(r"[0-9a-f]{64}", job.get("jobId", ""))
                or not re.fullmatch(r"[0-9a-f-]{36}", job.get("leaseToken", ""))):
            return "invalid_claim"
        # 중앙이 제공한 주소도 다시 검사한다. 외부 사이트에 중앙 인증을 보내지 않는다.
        try:
            target(job["applicationUrl"])
            observation = FormObservation.model_validate(self.observer(job["applicationUrl"]).model_dump())
            if observation.application_url != job["applicationUrl"]:
                raise ValueError()
        except ObservationError as exc:
            return self._fail(job, str(exc))
        except (ValueError, TypeError, KeyError, AttributeError):
            return self._fail(job, "OBSERVATION_INVALID")
        headers = {**self.headers, "X-Form-Lease": job["leaseToken"],
                   "Idempotency-Key": observation.observation_sha256, "Content-Type": "application/json"}
        body = observation.model_dump_json().encode()
        # 응답 소실 시 같은 관찰만 재전송한다. 다시 원문을 수집하지 않는다.
        for attempt in range(3):
            try:
                result = self.client.post(self.endpoint + "/jobs/" + job["jobId"] + "/complete",
                                          content=body, headers=headers, follow_redirects=False)
                if result.status_code == 200:
                    receipt = result.json()
                    if (receipt.get("status") != "stored"
                            or receipt.get("observationId") != observation.observation_sha256
                            or receipt.get("observationSha256") != observation.observation_sha256):
                        return "completion_unconfirmed"
                    saved = self.client.get(self.endpoint + "/" + observation.observation_sha256,
                                            headers=self.headers, follow_redirects=False)
                    if saved.status_code == 200 and FormObservation.model_validate(saved.json()["observation"]) == observation:
                        return "stored"
                elif result.status_code < 500:
                    return "completion_rejected"
            except (httpx.HTTPError, ValueError, KeyError, TypeError):
                pass
            if attempt < 2 and self.stop.wait(1):
                break
        return "completion_unconfirmed"

    def _fail(self, job, code):
        # 표준 코드 이외의 원문/개인 데이터가 오류 메시지에 유입되지 않게 제한한다.
        safe = code if re.fullmatch(r"[A-Z_]{1,80}", code) else "WORKER_FAILED"
        self.client.post(self.endpoint + "/jobs/" + job["jobId"] + "/fail", json={"code": safe},
                         headers={**self.headers, "X-Form-Lease": job["leaseToken"]}, follow_redirects=False)
        return "failed"

    def start(self):
        def run():
            while not self.stop.is_set():
                try:
                    state = self.step()
                    if state not in {"idle", "stored"}:
                        LOG.warning("form_check_worker state=%s", state)
                except Exception:  # noqa: BLE001 - 작업자 스레드 보존, 출력 비공개, 임대 만료로 복구
                    # 타임아웃·응답 이상·세션 단절은 임대 만료 후 중앙에서 제한 회수한다.
                    LOG.warning("form_check_worker state=central_unavailable")
                self.stop.wait(2)
            if self.owns_client:
                self.client.close()
        self.thread = threading.Thread(target=run, name="form-check-worker", daemon=True)
        self.thread.start()
        return self

    def close(self):
        self.stop.set()
        if self.thread:
            self.thread.join(timeout=1)
        elif self.owns_client:
            self.client.close()


def configured_worker():
    if os.environ.get("FORM_CHECK_WORKER_ENABLED") != "1":
        return None
    return FormCheckWorker(os.environ.get("FORM_CHECK_CENTRAL_ENDPOINT", ""),
                           os.environ.get("FORM_OBSERVATION_TOKEN", "")).start()
