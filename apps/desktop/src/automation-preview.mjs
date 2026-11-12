import { randomUUID } from 'node:crypto';
import { inputAuthenticationRequired } from './input-authentication.mjs';

const PHASES = new Set(['observing', 'thinking', 'applying', 'reading_back', 'waiting_user', 'authentication']);
const KINDS = new Set(['generic_input', 'generic_question']);
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const unavailable = () => ({ available: false });
const fail = code => { throw new Error(code); };
const AUTH_CONTROLS = 'input[type="password"],[autocomplete="current-password"],[autocomplete="new-password"],[autocomplete="one-time-code"]';
const AUTH_HEADING = /^(?:로그인|본인 인증|본인인증|인증번호 확인|sign in|log in|verify your identity)$/i;
function frameOrigin(frame) {
  while (['about:blank', 'about:srcdoc'].includes(frame.url()) && frame.parentFrame()) frame = frame.parentFrame();
  // 주소가 아직 정해지지 않은 프레임은 출처를 확인하지 못한 것으로 보고 화면을 차단한다.
  return URL.canParse(frame.url()) ? new URL(frame.url()).origin : null;
}

/** 로그인·인증 및 확인하지 못한 외부 프레임은 화면 전체를 차단한다. 값을 읽지 않는다. */
export async function previewAuthenticationRequired(page, origin) {
  if (await inputAuthenticationRequired(page, origin)) return true;
  for (const frame of page.frames()) {
    if (frame !== page.mainFrame()) {
      const element = await frame.frameElement();
      try {
        if (!await element.isVisible()) continue;
        const sandbox = await element.getAttribute('sandbox');
        if (frameOrigin(frame) !== origin || sandbox !== null && !sandbox.split(/\s+/).includes('allow-same-origin')) return true;
      } finally { await element.dispose(); }
    }
    if (await frame.locator(`:is(${AUTH_CONTROLS}):visible,iframe[title*="captcha" i]:visible`).count() > 0 ||
        await frame.getByRole('heading', { name: AUTH_HEADING }).count() > 0) return true;
  }
  return false;
}

/** 작업 페이지 참조만 보관한다. 이미지·쿠키·페이지 원문을 저장하거나 전송하지 않는다. */
export function createAutomationPreview({ getOwner, onChange = () => {}, authenticationRequired = previewAuthenticationRequired, now = Date.now }) {
  let current = null;
  let capturing = false;
  const changed = () => { try { onChange(); } catch { /* 닫힌 앱 화면은 실행에 영향을 주지 않는다. */ } };
  const clear = () => {
    const row = current;
    current = null;
    row?.page.off('close', row.closed);
    row?.page.off('framenavigated', row.navigated);
    changed();
  };
  async function owned() {
    const row = current;
    if (!row) return null;
    let owner;
    try { owner = await getOwner(); } catch { clear(); return null; }
    if (!row || row !== current) return null;
    if (!owner || String(owner) !== row.ownerId || row.page.isClosed()) { clear(); return null; }
    return row;
  }
  const publicState = row => ({ available: true, previewId: row.id, jobId: row.jobId, kind: row.kind,
    phase: row.phase, revision: row.revision, captureAllowed: row.phase !== 'authentication' });
  return {
    clear,
    register({ ownerId, jobId, kind, page, phase = 'observing' }) {
      clear();
      if (!/^[1-9][0-9]*$/.test(String(ownerId)) || !UUID.test(jobId) || !KINDS.has(kind) || !PHASES.has(phase) || !page || page.isClosed())
        fail('PC_PREVIEW_INVALID');
      const origin = new URL(page.url()).origin;
      if (!/^https?:\/\//.test(origin)) fail('PC_PREVIEW_INVALID');
      const row = { id: randomUUID(), ownerId: String(ownerId), jobId, kind, page, phase, origin, revision: 0 };
      row.closed = () => { if (current === row) clear(); };
      row.navigated = () => { if (current === row) { row.revision++; changed(); } };
      current = row;
      page.on('close', row.closed);
      page.on('framenavigated', row.navigated);
      changed();
      return {
        setPhase(value) { if (current === row && PHASES.has(value) && row.phase !== value) { row.phase = value; row.revision++; changed(); } },
        close() { if (current === row) clear(); },
      };
    },
    async status() { const row = await owned(); return row ? publicState(row) : unavailable(); },
    async capture(request) {
      if (!request || Object.keys(request).sort().join(',') !== 'jobId,previewId,revision' || !UUID.test(request.jobId) || !UUID.test(request.previewId) || !Number.isSafeInteger(request.revision))
        fail('PC_PREVIEW_INVALID');
      if (capturing) fail('PC_PREVIEW_BUSY');
      capturing = true;
      try {
        const row = await owned();
        if (!row || row.jobId !== request.jobId || row.id !== request.previewId || row.revision !== request.revision) fail('PC_PREVIEW_CHANGED');
        const revision = row.revision;
        const valid = () => current === row && row.revision === revision && !row.page.isClosed();
        if (row.phase === 'authentication' || await authenticationRequired(row.page, row.origin)) fail('PC_PREVIEW_AUTHENTICATION');
        if (!valid()) fail('PC_PREVIEW_CHANGED');
        // path/fullPage/bringToFront를 사용하지 않으며 입력이나 창 제어도 하지 않는다.
        const bytes = await row.page.screenshot({ type: 'jpeg', quality: 65, fullPage: false, timeout: 3000, scale: 'css',
          // 검사 직후 일시적으로 나타나는 인증 입력도 스크린샷 안에서 가린다.
          mask: row.page.frames().map(frame => frame.locator(AUTH_CONTROLS)), maskColor: '#000000' });
        if (bytes.length > 2 * 1024 * 1024) fail('PC_PREVIEW_TOO_LARGE');
        if (await authenticationRequired(row.page, row.origin)) fail('PC_PREVIEW_AUTHENTICATION');
        if (await owned() !== row || !valid()) fail('PC_PREVIEW_CHANGED');
        return { ...publicState(row), capturedAt: new Date(now()).toISOString(), imageDataUrl: 'data:image/jpeg;base64,' + bytes.toString('base64') };
      } catch (error) {
        // 브라우저 오류의 URL·개인 원문을 IPC 오류로 내보내지 않는다.
        if (/^PC_PREVIEW_[A-Z_]+$/.test(error?.message ?? '')) throw error;
        fail('PC_PREVIEW_UNAVAILABLE');
      } finally { capturing = false; }
    },
  };
}
