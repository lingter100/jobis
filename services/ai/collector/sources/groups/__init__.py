"""대기업 그룹 채용 사이트 수집 (플러그인 묶음). 규칙은 base.py 문서 참고."""
import importlib
import pkgutil
import time

from ... import browser_network, db

def plugins():
    mods = []
    for m in pkgutil.iter_modules(__path__):
        if m.name in ("base",) or m.name.startswith("_"):
            continue
        mod = importlib.import_module(f"{__name__}.{m.name}")
        if hasattr(mod, "SITE") and hasattr(mod, "collect"):
            mods.append(mod)
    return mods


def run(con, only=None):
    from playwright.sync_api import sync_playwright
    started = db.now()
    fetched = new = errors = 0
    with sync_playwright() as p:
        b = browser_network.launch(p.chromium)
        for mod in plugins():
            key = mod.SITE["key"]
            if only and key not in only:
                continue
            src = f"group:{key}"
            t0 = time.time()
            pg = b.new_page()
            try:
                res = mod.collect(pg)
                items, expected = res["items"], res.get("expected")
                n = 0
                for it in items:
                    n += db.upsert(con, src, it["id"], it.get("title"), it.get("org") or mod.SITE["name"], it.get("url"),
                                   posted=it.get("posted"), due=it.get("due"), provider=mod.SITE["name"], raw=it.get("raw"))
                con.commit()
                err = None if expected is None or len(items) >= expected else f"incomplete {len(items)}/{expected}"
                db.set_health(con, src, len(items), expected, err, time.time() - t0)
                fetched += len(items)
                new += n
                print(f"  [{src}] {len(items)}건 (표시 총계 {expected}), 새 {n}", flush=True)
            except Exception as e:
                errors += 1
                from ... import net
                from urllib.parse import urlparse
                msg = str(e)
                home = mod.SITE.get("home", "")
                base = f"{urlparse(home).scheme}://{urlparse(home).netloc}" if home else ""
                fetch_err = next((v for k, v in net.robots_fetch_errors.items() if k == base or k in msg), None)
                if isinstance(e, net.Disallowed) and fetch_err:
                    msg = f"robots.txt 받기 실패(접속 불안정, 다음 실행에 재시도): {fetch_err}"
                elif isinstance(e, net.Disallowed):
                    msg = f"robots.txt 차단(알려진 구멍): {msg}"
                db.set_health(con, src, 0, None, msg[:300], time.time() - t0)
                print(f"  [{src}] 실패: {str(e)[:150]}", flush=True)
            finally:
                pg.close()
        b.close()
    db.log_run(con, "groups", started, fetched, new, errors)
    return {"groups": (fetched, new)}
