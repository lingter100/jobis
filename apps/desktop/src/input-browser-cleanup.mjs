/** 먼저 새 연결을 막고 이 입력 브라우저가 가진 연결만 정리한다. */
export async function closeInputBrowserResources(browser, proxy, sockets) {
  const closed = new Promise((resolve) => proxy.server.close(() => resolve()));
  for (const socket of sockets) socket.destroy();
  sockets.clear();
  proxy.server.closeAllConnections();
  await Promise.all([browser?.close().catch(() => {}), closed]);
}
