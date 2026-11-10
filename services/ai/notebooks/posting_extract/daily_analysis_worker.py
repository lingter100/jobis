"""매일 새 공고 분석 GPU 작업자 (S15P31B103-332, ADR-0148).

개발 AI의 /api/v1/analysis-worker/pending 으로 분석이 없는 진행 중 직무 공고를 받아, 공개 상세·원문 캡처 API로
입력(manifest + tiles)을 만들고 서비스 모델(8B G1-500, 후처리 v3.7, EXP-0162 한도)로 분석해 /results 로 돌려준다.
입력 규칙은 build_site_manifest.py(EXP-0163)와 같다. 원문이 없거나 짧은 공고도 '입력 없음' 실패로 알려
서버가 3일 동안 다시 내주지 않게 한다(같은 공고에 GPU·네트워크를 반복해 쓰지 않는다).

- 모델은 라운드마다 별도 프로세스(run_teacher.py)로 띄우고 끝나면 내린다. Device0에 상주하지 않아 팀원 작업과 겹치지 않는다.
- GPU 서버는 개발 HTTPS로 직접 나갈 수 없어 ADR-0143 SSH local forward 포트(ANALYSIS_WORKER_CONNECT_PORT)로 접속한다.
  원래 Host·SNI·인증서 검증은 유지한다. 본문 속 외부 이미지는 GPU에서 직접 받는다.
- 토큰 원문은 ~/.jobis-workers/analysis.token(worker_token.py로 생성)에만 있고 로그에 남기지 않는다.
  로그에는 개수·시간·오류 종류만 남기고 공고 원문·결과는 남기지 않는다.

  python daily_analysis_worker.py --check   # 연결·대기 수만 확인
  python daily_analysis_worker.py --once    # 한 라운드만
  python daily_analysis_worker.py           # 계속 (gpu_workers.sh start analysis)
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path
from urllib.parse import quote, urljoin

import httpx
from build_serving_manifest import IMAGE_TEXT, MAX_TEXT, MIN_TEXT, html_to_text
from build_site_manifest import IMG_SRC, UA, tiles_from, tiles_from_urls

HERE = Path(__file__).resolve().parent
DEFAULT_ORIGIN = "https://k15b103.p.ssafy.io:28443"
GPU0 = "GPU-f5fc89b4-6604-73d7-8d8a-b8840acf53a0"  # 배정 Device0만 쓴다
MAX_POST_ITEMS, MAX_POST_BYTES = 50, 3 * 1024 * 1024


def log(*parts):
    print(f"[daily] {time.strftime('%F %T')}", *parts, flush=True)


def read_token():
    token = os.environ.get("ANALYSIS_WORKER_TOKEN", "")
    path = Path(os.path.expanduser(os.environ.get("ANALYSIS_WORKER_TOKEN_FILE", "~/.jobis-workers/analysis.token")))
    if not token and path.exists():
        token = path.read_text().strip()
    return token


class Api:
    """개발 사이트 연결. 터널 포트가 있으면 127.0.0.1:포트로 붙되 Host·SNI는 원래 주소를 쓴다."""

    def __init__(self, origin, connect_port, token):
        self.origin = origin.rstrip("/")
        url = httpx.URL(self.origin)
        if connect_port:
            self.base = f"https://127.0.0.1:{int(connect_port)}"
            self.headers = {"Host": url.netloc.decode("ascii")}
            self.ext = {"sni_hostname": url.raw_host.decode("ascii")}
        else:
            self.base, self.headers, self.ext = self.origin, {}, {}
        self.token = token
        self.site = httpx.Client(verify=True, trust_env=False, follow_redirects=False, timeout=60)
        self.web = httpx.Client(verify=True, follow_redirects=True, timeout=30, headers=UA)  # 외부 이미지

    def _url(self, path):
        return self.base + path

    def worker(self, method, path, **kw):
        headers = {**self.headers, "x-analysis-worker-token": self.token}
        return self.site.request(method, self._url(path), headers=headers, extensions=self.ext, **kw)

    def public(self, path):
        return self.site.get(self._url(path), headers={**self.headers, **UA}, extensions=self.ext)

    def get(self, url, headers=None, timeout=30):
        """tiles_from_urls용: 개발 사이트 주소는 터널로, 그 밖의 이미지는 직접 받는다."""
        if url.startswith(self.origin + "/"):
            return self.public(url[len(self.origin):])
        return self.web.get(url, headers=headers or UA, timeout=timeout)


def build_inputs(api, items, out, max_tiles):
    """대기 직무 → manifest 행(id = 개발 행 번호). 입력을 못 만든 직무는 {rowId: 사유}."""
    tile_dir = out / "tiles"
    tile_dir.mkdir(parents=True, exist_ok=True)
    records, missing = [], {}
    by_posting = {}
    for it in items:
        by_posting.setdefault(it["postingId"], []).append(it)
    for posting_id, group in by_posting.items():
        try:
            r = api.public(f"/api/v1/job-postings/{quote(posting_id, safe='')}")
            detail = r.json() if r.status_code == 200 else None
        except (httpx.HTTPError, ValueError):
            detail = None
        if detail is None:
            missing.update({it["rowId"]: "detail_failed" for it in group})
            continue
        positions = {p.get("id"): p for p in detail.get("positions", [])}
        for it in group:
            pos = positions.get(it["positionId"])
            if pos is None or pos.get("contentStatus") != "ok":
                missing[it["rowId"]] = "no_content"
                continue
            text = html_to_text(pos.get("content") or "")
            meta = {"title": detail.get("title"), "org": detail.get("companyName"), "url": it["url"],
                    "posted": (pos.get("startAt") or "").replace("-", "")[:8],
                    "due": (pos.get("endAt") or "").replace("-", "")[:8]}
            rec = {"id": it["rowId"], "source": it["source"], "org": (detail.get("companyName") or "").strip(),
                   "rule_questions": [], "meta": meta, "split": "daily"}
            image = None
            if pos.get("imageUrl"):
                try:
                    image = api.public(pos["imageUrl"])
                except httpx.HTTPError:
                    image = None
            if image is not None and image.status_code == 200 and image.headers.get("content-type", "").startswith("image/"):
                rec.update(mode="image", text=text[:IMAGE_TEXT])
                rec["tiles"], rec["too_long"] = tiles_from(image.content, tile_dir, out, it["rowId"], max_tiles)
            elif len(text) >= MIN_TEXT:
                rec.update(mode="text", text=text[:MAX_TEXT])
            else:
                urls = [urljoin(api.origin + "/", u) for u in IMG_SRC.findall(pos.get("content") or "")]
                tiles = tiles_from_urls(api, urls, tile_dir, out, it["rowId"], max_tiles)
                if not tiles:
                    missing[it["rowId"]] = "short_text_no_image"
                    continue
                rec.update(mode="image", text=text[:IMAGE_TEXT], tiles=tiles, too_long=False, image_source="content")
            records.append(rec)
    with (out / "manifest_daily.jsonl").open("w", encoding="utf-8") as f:
        for rec in records:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    return records, missing


def free_mib():
    try:
        out = subprocess.run(["nvidia-smi", f"--id={GPU0}", "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=30, check=False).stdout
        return int(out.strip().splitlines()[0])
    except (OSError, ValueError, IndexError, subprocess.SubprocessError):
        return 0


def run_model(a, manifest, labels):
    env = {**os.environ, "CUDA_VISIBLE_DEVICES": GPU0, "CUDA_DEVICE_ORDER": "PCI_BUS_ID", "HF_HUB_OFFLINE": "1"}
    cmd = [sys.executable, str(HERE / "run_teacher.py"), "--extract-module", "extract_v37", "--manifest", str(manifest),
           "--out", str(labels), "--model", a.model, "--batch", "64", "--gpu-mem", str(a.gpu_mem),
           "--max-images", "40", "--max-tokens", "24576", "--max-model-len", "98304"]  # EXP-0162 채택 한도
    with (a.log_dir / "daily_model.log").open("a", encoding="utf-8") as f:
        return subprocess.run(cmd, cwd=HERE, env=env, stdout=f, stderr=subprocess.STDOUT, timeout=a.model_timeout, check=False).returncode


def results_of(labels, records):
    best = {}
    if labels.exists():
        with labels.open(encoding="utf-8") as f:
            for line in f:
                try:
                    r = json.loads(line)
                except ValueError:
                    continue
                if r.get("status") == "ok" or r["id"] not in best:
                    best[r["id"]] = r
    modes = {rec["id"]: rec["mode"] for rec in records}
    return best, modes


def post(api, a, items, versions):
    """크기·개수 한도로 나눠 보낸다. 서버 응답 집계를 합쳐 돌려준다."""
    total = Counter()
    chunk, size = [], 0
    for it in items + [None]:
        body_len = len(json.dumps(it, ensure_ascii=False).encode()) if it else 0
        if it is None or len(chunk) >= MAX_POST_ITEMS or (chunk and size + body_len > MAX_POST_BYTES):
            if chunk:
                body = {"run": a.run_name, "model": a.model_name, **versions, "items": chunk}
                for attempt in range(3):
                    r = api.worker("POST", "/api/v1/analysis-worker/results", json=body)
                    if r.status_code == 200:
                        res = r.json()
                        total["stored"] += res["stored"]
                        total["failedRecorded"] += res["failedRecorded"]
                        total.update({f"rejected:{k}": v for k, v in res["rejected"].items()})
                        break
                    log("결과 전송 재시도", r.status_code)
                    time.sleep(10 * (attempt + 1))
                else:
                    total["post_failed"] += len(chunk)
            chunk, size = [], 0
        if it is not None:
            chunk.append(it)
            size += body_len
    return total


def one_round(api, a):
    params = {"limit": a.limit}
    if a.reanalyze:
        params["reanalyze"] = a.reanalyze  # 분석 없는 공고를 다 한 뒤 남는 자리에 옛 후처리 버전 분석을 다시 한다
    r = api.worker("GET", "/api/v1/analysis-worker/pending", params=params)
    if r.status_code != 200:
        raise RuntimeError(f"pending HTTP {r.status_code}")  # 404면 토큰·서버 설정 불일치
    body = r.json()
    items = body["items"]
    log(f"대기 {body['total']}건(새 {body.get('missing')}·재분석 {body.get('stale')}), 이번 {len(items)}건, "
        f"로컬 분석 {body.get('local')}")
    if not items:
        return False
    if free_mib() < a.need_gib * 1024:
        log(f"Device0 여유 메모리 부족({free_mib()}MiB), 다음 라운드로 미룬다")
        return False
    a.run_name = time.strftime("daily-%Y%m%d-%H%M")
    work = a.work_dir / a.run_name
    work.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    records, missing = build_inputs(api, items, work, a.max_tiles)
    log(f"입력 {len(records)}건, 입력 없음 {dict(Counter(missing.values()))}, {time.time() - t0:.0f}초")
    best, versions, code = {}, {}, 0
    if records:
        t1 = time.time()
        code = run_model(a, work / "manifest_daily.jsonl", work / "labels_daily.jsonl")
        best, _ = results_of(work / "labels_daily.jsonl", records)
        log(f"모델 종료 코드 {code}, 결과 {len(best)}건, {time.time() - t1:.0f}초")
        first = next(iter(best.values()), {})
        versions = {"promptVersion": first.get("prompt_version"), "postprocessVersion": first.get("postprocess_version")}
    url_of = {it["rowId"]: it["url"] for it in items}
    mode_of = {rec["id"]: rec["mode"] for rec in records}
    stamp = time.strftime("%Y-%m-%d %H:%M:%S")
    out = []
    for rid, reason in missing.items():
        if reason == "detail_failed":
            continue  # 일시적인 조회 실패는 기록하지 않고 다음 라운드에 다시 받는다(3일 지연 대상 아님)
        out.append({"rowId": rid, "url": url_of[rid], "status": "failed", "error": f"no_input:{reason}", "analyzedAt": stamp})
    for rec in records:
        r = best.get(rec["id"])
        if r is None:
            continue  # 모델이 처리하지 못한 행은 알리지 않고 다음 라운드에 다시 받는다
        item = {"rowId": rec["id"], "url": url_of[rec["id"]], "status": "ok" if r.get("status") == "ok" else "failed",
                "inputMode": mode_of[rec["id"]], "analyzedAt": (r.get("created_at") or stamp).replace("T", " ")}
        if item["status"] == "ok":
            item["label"] = r["label"]
        else:
            item["error"] = str(r.get("error") or "model_failed")[:200]
        out.append(item)
    counts = post(api, a, out, versions)
    log(f"전송 {dict(counts)}, 라운드 {time.time() - t0:.0f}초")
    if not a.keep:
        shutil.rmtree(work, ignore_errors=True)  # 타일·원문은 GPU에 쌓아 두지 않는다
    # 한도만큼 받았고 모델이 정상 종료했을 때만 바로 다음 라운드. 모델이 실패하면 쉬었다가 다시 한다(연속 재시작 방지)
    return len(items) >= a.limit and code == 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--origin", default=os.environ.get("ANALYSIS_WORKER_ORIGIN", DEFAULT_ORIGIN))
    ap.add_argument("--connect-port", default=os.environ.get("ANALYSIS_WORKER_CONNECT_PORT"))
    ap.add_argument("--model", default=os.environ.get("ANALYSIS_WORKER_MODEL", str(HERE / "ckpt/8b-g1-500/merged")))
    ap.add_argument("--model-name", default="8b-g1-500")
    ap.add_argument("--gpu-mem", type=float, default=0.30)  # serve_site.sh와 같다(약 43GB)
    ap.add_argument("--need-gib", type=int, default=50, help="Device0 여유 메모리가 이보다 적으면 라운드를 미룬다")
    ap.add_argument("--limit", type=int, default=200, help="한 라운드 최대 직무 수")
    ap.add_argument("--reanalyze", nargs="*", default=[v for v in os.environ.get("ANALYSIS_WORKER_REANALYZE", "").split(",") if v],
                    help="새 공고가 없을 때 다시 분석할 옛 후처리 버전(예: v3.5). 환경 변수 ANALYSIS_WORKER_REANALYZE=v3.5")
    ap.add_argument("--interval", type=int, default=1800, help="할 일이 없을 때 쉬는 초")
    ap.add_argument("--max-tiles", type=int, default=40)
    ap.add_argument("--model-timeout", type=int, default=3 * 3600)
    ap.add_argument("--work-dir", type=Path, default=HERE / "data/daily")
    ap.add_argument("--log-dir", type=Path, default=HERE / "logs")
    ap.add_argument("--keep", action="store_true", help="라운드 입력·결과 폴더를 지우지 않는다(점검용)")
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    token = read_token()
    if len(token) < 43:
        sys.exit("작업자 토큰이 없다: python worker_token.py analysis 로 만들고 해시를 서버 관리자에게 전달한다")
    a.log_dir.mkdir(parents=True, exist_ok=True)
    api = Api(a.origin, a.connect_port, token)
    if a.check:
        r = api.worker("GET", "/api/v1/analysis-worker/pending", params={"limit": 1})
        log("확인", r.status_code, {k: v for k, v in (r.json() if r.status_code == 200 else {}).items() if k != "items"})
        return
    backoff = 60
    while True:
        try:
            more = one_round(api, a)
            backoff = 60
            if a.once:
                return
            if not more:
                time.sleep(a.interval)
        except Exception as exc:  # 망·서버 재시작은 잠시 뒤 다시 붙는다
            log("오류", type(exc).__name__, str(exc)[:120])
            if a.once:
                raise
            time.sleep(backoff)
            backoff = min(backoff * 2, a.interval)


if __name__ == "__main__":
    main()
