import json
import threading
from http.server import ThreadingHTTPServer
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from modeling.question_navigation.browser_bridge import Bridge, handler


def test_bridge_requires_pair_origin_and_private_control():
    state = Bridge()
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler(state))
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def post(path, headers):
        request = Request(
            f"http://127.0.0.1:{server.server_port}" + path,
            data=b"{}",
            headers={"Content-Type": "application/json", **headers},
        )
        try:
            with urlopen(request, timeout=3) as r:
                return r.status, json.load(r)
        except HTTPError as e:
            return e.code, json.load(e)

    try:
        assert post("/connect", {"Origin": "https://evil.test", "X-Jobis-Pair": state.pair})[0] == 403
        good = {"Origin": "chrome-extension://test", "X-Jobis-Pair": state.pair}
        assert post("/connect", good)[0] == 200
        state.pending.put_nowait({"id": "expired-controller", "deadline": 0, "action": "click"})
        assert post("/poll", good) == (200, {"command": None})
        assert post("/poll", {**good, "Origin": "chrome-extension://different"})[0] == 403
        assert post("/command", {"Origin": "https://evil.test", "X-Jobis-Control": state.control})[0] == 403
        state.expires = 0
        assert post("/poll", good)[0] == 403
    finally:
        server.shutdown()
        server.server_close()
