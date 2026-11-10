import { randomUUID } from 'node:crypto';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const KINDS = new Set(['generic_input', 'generic_question']);
const fail = code => { throw new Error(code); };
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const reason = error => {
  const code = error?.message ?? '';
  if (['PC_APP_SESSION_UNAVAILABLE', 'PC_INTERACTION_OWNER_UNAVAILABLE'].includes(code)) return 'PC_INTERACTION_OWNER_UNAVAILABLE';
  if (/OWNER|ACCOUNT|PC_APP_/.test(code)) return 'PC_INTERACTION_ACCOUNT_CHANGED';
  if (/EXPIRED|LEASE_LOST|JOB_CANCELLED|JOB_STOPPED/.test(code)) return 'PC_INTERACTION_EXPIRED';
  if (/^PC_(?:GENERIC|QUESTION)_ORIGIN_CHANGED$/.test(code)) return 'PC_INTERACTION_PAGE_CHANGED';
  if (code === 'PC_INTERACTION_NATIVE_UNAVAILABLE') return 'PC_INTERACTION_WINDOW_UNAVAILABLE';
  if (/^PC_INTERACTION_(?:WINDOW_CLOSED|WINDOW_UNAVAILABLE|RETURN_FROM_APP_REQUIRED|PAGE_CHANGED|REVIEW_REQUIRED|CLOSED)$/.test(code)) return code;
  return 'PC_INTERACTION_REVIEW_REQUIRED';
};

const renewable = row => row.state === 'paused' || row.state === 'needs_review' &&
  ['PC_INTERACTION_EXPIRED', 'PC_INTERACTION_OWNER_UNAVAILABLE'].includes(row.reasonCode);
/** 같은 미저장 작업의 새 승인을 전달한다. 계정 조회 장애도 새 계정 확인 뒤에만 해제한다. */
export async function renewPausedInteraction(row,{jobId,ownerId,assertCurrent,getOwner}){
  if(!row||row.jobId!==jobId||row.ownerId!==String(ownerId)||!row.executionPaused||
    !renewable(row)||
    row.page.isClosed()||row.signal?.aborted||typeof assertCurrent!=='function'||typeof getOwner!=='function')fail('PC_INTERACTION_CHANGED');
  const readOwner=async()=>{try{return await getOwner();}catch{fail('PC_INTERACTION_OWNER_UNAVAILABLE');}};
  if(String(await readOwner())!==row.ownerId)fail('PC_INTERACTION_ACCOUNT_CHANGED');
  await assertCurrent();
  if(String(await readOwner())!==row.ownerId||row.page.isClosed()||row.signal?.aborted)fail('PC_INTERACTION_ACCOUNT_CHANGED');
  if(!row.executionPaused||!renewable(row))fail('PC_INTERACTION_CHANGED');
  row.assertCurrent=assertCurrent;
  if(row.state==='needs_review'){
    row.state='paused';row.reasonCode=undefined;row.blocked=deferred();row.revision++;
    row.wake.resolve();row.wake=deferred();
  }
}

/** 같은 작업 브라우저의 제어권만 교대한다. 페이지 원문·이미지·실행 권한을 만들거나 전송하지 않는다. */
export function createAutomationInteraction({ getOwner, onChange = () => {}, pollMs = 250 }) {
  if (typeof getOwner !== 'function' || !Number.isSafeInteger(pollMs) || pollMs < 5 || pollMs > 10000)
    fail('PC_INTERACTION_INVALID');
  let current = null;
  const changed = () => { try { onChange(); } catch { /* 화면 알림 실패는 제어권을 바꾸지 않는다. */ } };
  const wake = row => { row.wake.resolve(); row.wake = deferred(); };
  const transition = (row, state, reasonCode) => {
    if (row.state === 'closed') return;
    row.state = state; row.reasonCode = reasonCode; row.revision++; wake(row); changed();
  };
  const state = row => ({ available: row.supported && row.state !== 'closed', jobId: row.jobId,
    controlId: row.id, revision: row.revision, kind: row.kind, state: row.state,
    ...(row.executionPaused ? { executionPaused: true } : {}),
    ...(row.reasonCode ? { reasonCode: row.reasonCode } : {}) });
  const alive = row => {
    if (current !== row || row.state === 'closed') fail(row.reasonCode ?? 'PC_INTERACTION_CLOSED');
  };
  const interruptible = async (row, operation, includeBlocked = false) => {
    const options = [Promise.resolve(operation).then(value => ({ value })), row.closed.promise.then(() => ({ closed: true }))];
    if (includeBlocked) options.push(row.blocked.promise.then(() => ({ blocked: true })));
    const result = await Promise.race(options);
    if (result.closed) fail(row.reasonCode ?? 'PC_INTERACTION_CLOSED');
    if (result.blocked) fail(row.reasonCode ?? 'PC_INTERACTION_REVIEW_REQUIRED');
    alive(row); return result.value;
  };
  // show 도중 종료되더라도 그 show가 끝난 뒤 hide한다. 새 작업의 창을 조작하지 않는다.
  const windowOperation = (row, method, closing = false) => {
    const operation = row.windowWork.catch(() => {}).then(async () => {
      if (!closing) alive(row);
      return row.window?.[method]?.();
    });
    row.windowWork = operation.catch(() => {});
    return closing ? row.windowWork : interruptible(row, operation, true);
  };
  const close = (row, reasonCode = 'PC_INTERACTION_CLOSED') => {
    if (row.state === 'closed') return row.windowWork;
    if (reasonCode === 'PC_INTERACTION_CLOSED' && row.state === 'needs_review' && row.reasonCode) reasonCode = row.reasonCode;
    row.state = 'closed'; row.reasonCode = reasonCode; row.revision++;
    row.page.off('close', row.onClose); row.signal?.removeEventListener('abort', row.onAbort);
    row.closed.resolve(); wake(row); changed();
    return windowOperation(row, 'hide', true);
  };
  const block = (row, reasonCode = 'PC_INTERACTION_REVIEW_REQUIRED') => {
    if (current === row && row.state !== 'closed' && row.state !== 'needs_review') {
      transition(row, 'needs_review', reasonCode); row.blocked.resolve();
    }
    if (current === row && row.state !== 'closed' && reasonCode === 'PC_INTERACTION_OWNER_UNAVAILABLE') void windowOperation(row, 'hide', true);
  };
  const guard = async row => {
    alive(row);
    if (row.page.isClosed() || row.signal?.aborted) {
      void close(row); fail('PC_INTERACTION_CLOSED');
    }
    let owner;
    try { owner = await interruptible(row, getOwner()); }
    catch (error) { if (row.state === 'closed') throw error; block(row, 'PC_INTERACTION_OWNER_UNAVAILABLE'); fail('PC_INTERACTION_OWNER_UNAVAILABLE'); }
    if (!owner || String(owner) !== row.ownerId) {
      void close(row, 'PC_INTERACTION_ACCOUNT_CHANGED'); fail('PC_INTERACTION_ACCOUNT_CHANGED');
    }
    try { await interruptible(row, row.assertCurrent()); }
    catch (error) {
      if (row.state === 'closed') throw error;
      const code = reason(error);
      if (code === 'PC_INTERACTION_ACCOUNT_CHANGED') void close(row, code); else block(row, code);
      fail(code);
    }
    alive(row);
    if (row.state === 'needs_review') fail(row.reasonCode ?? 'PC_INTERACTION_REVIEW_REQUIRED');
  };
  const requested = async input => {
    if (!input || Object.keys(input).sort().join(',') !== 'controlId,jobId,revision' || !UUID.test(input.jobId) ||
        !UUID.test(input.controlId) || !Number.isSafeInteger(input.revision) || input.revision < 0) fail('PC_INTERACTION_INVALID');
    const row = current;
    if (!row) fail('PC_INTERACTION_CHANGED');
    await guard(row);
    if (row.id !== input.controlId || row.jobId !== input.jobId || row.revision !== input.revision) fail('PC_INTERACTION_CHANGED');
    if (!row.supported) fail('PC_INTERACTION_UNSUPPORTED');
    return row;
  };
  return {
    register({ ownerId, jobId, kind, page, window, assertCurrent, signal }) {
      if (!/^[1-9][0-9]*$/.test(String(ownerId)) || !UUID.test(jobId) || !KINDS.has(kind) || !page ||
          page.isClosed() || typeof assertCurrent !== 'function' || signal?.aborted) fail('PC_INTERACTION_INVALID');
      if (current && current.state !== 'closed') fail('PC_INTERACTION_BUSY');
      const supported = window?.supported === true && typeof window.show === 'function' && typeof window.hide === 'function';
      const row = { id: randomUUID(), ownerId: String(ownerId), jobId, kind, page, window, assertCurrent, signal,
        supported, state: 'ai_running', executionPaused: false, revision: 0, reasonCode: supported ? undefined : 'PC_INTERACTION_UNSUPPORTED',
        wake: deferred(), closed: deferred(), blocked: deferred(), windowWork: Promise.resolve(), checkpointBusy: false };
      row.onClose = () => { void close(row, 'PC_INTERACTION_WINDOW_CLOSED'); };
      row.onAbort = () => { void close(row); };
      page.on('close', row.onClose); signal?.addEventListener('abort', row.onAbort, { once: true });
      current = row; changed();
      return {
        /** 호출자는 이미 실행한 행동의 중앙 ACK 뒤, 그리고 다음 행동 실행 직전에 이 경계를 지난다. */
        async checkpoint({ beforeYield, afterReturn, signal: cycleSignal, assertCurrent: cycleCurrent } = {}) {
          if (row.executionPaused) fail('PC_INTERACTION_REVIEW_REQUIRED');
          if (row.checkpointBusy) fail('PC_INTERACTION_BUSY');
          row.checkpointBusy = true;
          let timer, monitoring = false;
          const cycleAborted = () => { void close(row); };
          cycleSignal?.addEventListener('abort', cycleAborted, { once: true });
          if (cycleSignal?.aborted) cycleAborted();
          const check = async () => {
            await guard(row);
            if (cycleCurrent) try { await interruptible(row, cycleCurrent()); }
            catch (error) {
              if (row.state === 'closed') throw error;
              const code = reason(error);
              if (code === 'PC_INTERACTION_ACCOUNT_CHANGED') void close(row, code); else block(row, code);
              fail(code);
            }
            alive(row);
            if (row.state === 'needs_review') fail(row.reasonCode ?? 'PC_INTERACTION_REVIEW_REQUIRED');
          };
          const monitor = async () => {
            if (monitoring) return; monitoring = true;
            try { await check(); } catch { /* guard가 종료/검토 상태를 기록하고 대기를 깨운다. */ }
            finally { monitoring = false; }
          };
          try {
            await check();
            if (row.state === 'ai_running') return { yielded: false };
            if (row.state !== 'pause_requested') fail('PC_INTERACTION_CHANGED');
            // 재관찰 없이 기존 제안으로 돌아가는 경로는 제공하지 않는다.
            if (typeof afterReturn !== 'function') fail('PC_INTERACTION_REVIEW_REQUIRED');
            timer = setInterval(() => { void monitor(); }, pollMs);
            if (beforeYield) await interruptible(row, beforeYield(), true);
            await check();
            if (row.state !== 'pause_requested') fail('PC_INTERACTION_CHANGED');
            await windowOperation(row, 'show'); await check();
            transition(row, 'user_control');
            while (row.state === 'user_control') await interruptible(row, row.wake.promise);
            await check();
            if (row.state !== 'resuming') fail('PC_INTERACTION_CHANGED');
            await windowOperation(row, 'hide'); await check();
            const observed = await interruptible(row, afterReturn(), true);
            await check();
            if (observed?.resumeAllowed !== true) fail('PC_INTERACTION_REVIEW_REQUIRED');
            transition(row, 'ai_running');
            // true면 이전 모델 제안·DOM 참조를 버리고 현재 관찰부터 다시 시작해야 한다.
            return { yielded: true };
          } catch (error) {
            if (row.state === 'closed') fail(row.reasonCode ?? 'PC_INTERACTION_CLOSED');
            const code = reason(error); block(row, code); fail(code);
          } finally { if (timer) clearInterval(timer); cycleSignal?.removeEventListener('abort', cycleAborted); row.checkpointBusy = false; }
        },
        async hold() {
          try { await guard(row); } catch (error) {
            // 실행기가 이미 쓰기를 차단하고 보존한 창이다. 조회 장애를 해제하거나 표시하지 않는다.
            if (row.state !== 'needs_review' || row.reasonCode !== 'PC_INTERACTION_OWNER_UNAVAILABLE' || row.checkpointBusy) throw error;
            row.executionPaused = true; await windowOperation(row, 'hide', true); changed(); return;
          }
          if (row.checkpointBusy || !['ai_running', 'pause_requested'].includes(row.state)) fail('PC_INTERACTION_CHANGED');
          // 실행 루프가 끝난 뒤의 화면 확인은 기존 실행 루프의 재개와 분리한다.
          row.executionPaused = true; transition(row, 'paused');
        },
        close: () => close(row),
        invalidate: () => { block(row); },
      };
    },
    async status() {
      const row = current; if (!row) return { available: false };
      // 닫힌 작업도 계정이 바뀌면 식별자/오류 상태를 새 사용자에게 보여주지 않는다.
      let owner;
      try { owner = await getOwner(); } catch { block(row, 'PC_INTERACTION_OWNER_UNAVAILABLE'); await row.windowWork; return { available: false }; }
      if (current !== row || !owner || String(owner) !== row.ownerId) {
        if (current === row) void close(row, 'PC_INTERACTION_ACCOUNT_CHANGED');
        return { available: false };
      }
      try { await guard(row); } catch { /* 만료/종료 이유만 반환하고 예외 원문은 노출하지 않는다. */ }
      if (['PC_INTERACTION_ACCOUNT_CHANGED', 'PC_INTERACTION_OWNER_UNAVAILABLE'].includes(row.reasonCode) || current !== row) return { available: false };
      return state(row);
    },
    async takeControl(input) {
      const row = await requested(input);
      if (!['ai_running', 'paused'].includes(row.state)) fail('PC_INTERACTION_CHANGED');
      transition(row, 'pause_requested');
      if (row.executionPaused) {
        try { await windowOperation(row, 'show'); await guard(row); transition(row, 'user_control'); }
        catch (error) { block(row, reason(error)); throw error; }
      }
      return state(row);
    },
    async returnControl(input) {
      const row = await requested(input);
      if (row.state !== 'user_control') fail('PC_INTERACTION_CHANGED');
      transition(row, 'resuming');
      if (row.executionPaused) {
        try { await windowOperation(row, 'hide'); await guard(row); transition(row, 'paused'); }
        catch (error) { block(row, reason(error)); throw error; }
      }
      return state(row);
    },
    async reserveResume(jobId,renewal) {
      if (!UUID.test(jobId)) fail('PC_INTERACTION_INVALID');
      const row = current;
      // 실제 창 조작을 지원하지 않는 실행에도 기존 보호 재개 검증은 적용된다.
      if (!row || row.state === 'closed') return null;
      if(renewal){
        try { await renewPausedInteraction(row,{...renewal,jobId,getOwner}); changed(); }
        catch (error) {
          const code = reason(error);
          if (code === 'PC_INTERACTION_ACCOUNT_CHANGED') await close(row, code);
          else if (code === 'PC_INTERACTION_OWNER_UNAVAILABLE') { block(row, code); await row.windowWork; }
          throw error;
        }
      }
      await guard(row);
      if (row.jobId !== jobId || !row.executionPaused || row.state !== 'paused') fail('PC_INTERACTION_CHANGED');
      transition(row, 'resuming');
      let released = false;
      return {
        async close() { released = true; await close(row); },
        async release() {
          if (released) return; released = true;
          if (current === row && row.state === 'resuming') transition(row, 'paused');
        },
      };
    },
    close() { return current ? close(current) : Promise.resolve(); },
  };
}
