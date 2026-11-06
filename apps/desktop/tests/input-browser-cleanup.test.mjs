import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { once } from "node:events";
import { closeInputBrowserResources } from "../src/input-browser-cleanup.mjs";

test(
  "종료 전에 새 연결을 막고 CONNECT 소켓과 브라우저를 함께 정리한다",
  { timeout: 3000 },
  async () => {
    const server = http.createServer(),
      sockets = new Set();
    server.on("connection", (socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
    });
    server.on("connect", (_request, socket) =>
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n"),
    );
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const socket = net.connect(server.address().port, "127.0.0.1");
    await once(socket, "connect");
    socket.write(
      "CONNECT example.test:443 HTTP/1.1\r\nHost: example.test:443\r\n\r\n",
    );
    await once(socket, "data");
    let browserClosed = false;
    await closeInputBrowserResources(
      {
        close: async () => {
          assert.equal(server.listening, false);
          assert.equal(sockets.size, 0);
          browserClosed = true;
        },
      },
      { server },
      sockets,
    );
    assert.equal(browserClosed, true);
    assert.equal(server.listening, false);
    socket.destroy();
  },
);
