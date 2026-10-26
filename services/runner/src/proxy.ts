import http from "node:http";
import net from "node:net";
import { lookup } from "node:dns/promises";
import { publicAddress } from "./security.ts";

/** Chromium의 TLS 연결을 검증한 공인 IPv4에 고정한다. DNS 재결합으로 내부망에 닿지 않는다. */
export async function startEgressProxy() {
  const server = http.createServer((_req, res) => { res.writeHead(403); res.end(); });
  server.on("connect", async (req, client, head) => {
    let upstream: net.Socket | undefined;
    try {
      const u = new URL("https://" + req.url);
      if (u.port && u.port !== "443" || u.username || u.password) throw new Error();
      const addresses = await lookup(u.hostname, { all: true, family: 4 });
      if (!addresses.length || addresses.some(a => !publicAddress(a.address))) throw new Error();
      upstream = net.connect({ host: addresses[0].address, port: 443 });
      upstream.setTimeout(30_000, () => upstream?.destroy());
      upstream.on("error", () => client.destroy()); client.on("error", () => upstream?.destroy());
      client.on("close", () => upstream?.destroy());
      upstream.once("connect", () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) upstream!.write(head);
        client.pipe(upstream!); upstream!.pipe(client);
      });
    } catch { client.end("HTTP/1.1 403 Forbidden\r\n\r\n"); upstream?.destroy(); }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as net.AddressInfo;
  return { server, url: `http://127.0.0.1:${address.port}` };
}
