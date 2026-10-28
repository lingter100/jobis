type Work = {
  signal: AbortSignal;
  run: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  cancel: () => void;
};

/** 보이는 카드의 파일만 한 번에 하나씩 읽는다. 계정 전환 시 대기 작업도 제거한다. */
export function createThumbnailQueue() {
  const pending: Work[] = [];
  let running = false;

  async function drain() {
    if (running) return;
    const work = pending.shift();
    if (!work) return;
    running = true;
    try {
      work.signal.throwIfAborted();
      const result = await work.run();
      work.signal.throwIfAborted();
      work.resolve(result);
    } catch (reason) {
      work.reject(reason);
    } finally {
      work.signal.removeEventListener("abort", work.cancel);
      running = false;
      void drain();
    }
  }

  return async function enqueue<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> {
    signal.throwIfAborted();
    return new Promise<T>((resolve, reject) => {
      const work: Work = {
        signal,
        run,
        resolve: (value) => resolve(value as T),
        reject,
        cancel: () => {
          const index = pending.indexOf(work);
          if (index >= 0) pending.splice(index, 1);
          signal.removeEventListener("abort", work.cancel);
          reject(signal.reason);
        },
      };
      signal.addEventListener("abort", work.cancel, { once: true });
      pending.push(work);
      void drain();
    });
  };
}

export async function waitForThumbnailRetry(signal: AbortSignal, milliseconds: number) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, milliseconds);
    signal.addEventListener("abort", cancel, { once: true });
  });
}
