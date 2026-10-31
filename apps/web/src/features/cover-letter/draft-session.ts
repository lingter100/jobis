import type { DraftContent, DraftInput, StoredDraft } from "./api";

type Api = {
  get: (id: string, signal: AbortSignal) => Promise<StoredDraft>;
  save: (input: DraftInput, exists: boolean, signal: AbortSignal) => Promise<StoredDraft>;
};
export type DraftState = {
  draft: DraftContent;
  revision: number;
  exists: boolean;
  loading: boolean;
  busy: boolean;
  dirty: boolean;
  error: string;
  savedAt: string | null;
};
function content(row: StoredDraft): DraftContent {
  return {
    id: row.id,
    title: row.title,
    jobPostingId: row.jobPostingId,
    positionId: row.positionId,
    items: row.items,
  };
}
function fingerprint(draft: DraftContent) {
  return JSON.stringify([
    draft.id,
    draft.title,
    draft.jobPostingId,
    draft.positionId,
    draft.items.map((item) => [item.id, item.question, item.answer, item.maxLength]),
  ]);
}

/** 계정과 화면 수명에 묶인 저장 큐. 응답이 늦어도 그동안 입력한 내용을 덮어쓰지 않는다. */
export class DraftSession {
  private listeners = new Set<() => void>();
  private lifetime = new AbortController();
  private saved = "";
  private snapshot: DraftState;
  constructor(
    private ownerId: string,
    initial: DraftContent,
    exists: boolean,
    private api: Api,
  ) {
    this.snapshot = {
      draft: initial,
      revision: 0,
      exists,
      loading: exists,
      busy: false,
      dirty: false,
      error: "",
      savedAt: null,
    };
    this.saved = fingerprint(initial);
  }
  getSnapshot = () => this.snapshot;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  private publish(patch: Partial<DraftState>) {
    if (this.lifetime.signal.aborted) return;
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((fn) => fn());
  }
  activate() {
    if (this.lifetime.signal.aborted) this.lifetime = new AbortController();
  }
  dispose() {
    this.lifetime.abort();
  }
  change(draft: DraftContent) {
    if (
      this.snapshot.loading ||
      (this.snapshot.exists && this.snapshot.savedAt === null) ||
      draft.id !== this.snapshot.draft.id
    )
      return;
    this.publish({ draft, dirty: fingerprint(draft) !== this.saved });
  }
  async load() {
    if (!this.snapshot.exists) return;
    const signal = this.lifetime.signal;
    this.publish({ loading: true, error: "" });
    try {
      const row = await this.api.get(this.snapshot.draft.id, signal);
      if (signal.aborted) return;
      this.verifyOwner(row);
      const draft = content(row);
      this.saved = fingerprint(draft);
      this.publish({
        draft,
        revision: row.revision,
        loading: false,
        dirty: false,
        savedAt: row.updatedAt,
      });
    } catch (e) {
      if (signal.aborted) return;
      // 조회 실패 시 빈 새 문서로 자동 저장하지 않는다.
      this.publish({ loading: false, error: message(e) });
    }
  }
  private verifyOwner(row: StoredDraft) {
    if (String(row.ownerId) !== this.ownerId || row.id !== this.snapshot.draft.id)
      throw new Error("로그인 계정 또는 문서가 변경됐습니다. 새로고침 후 확인해 주세요.");
  }
  async save() {
    const before = this.snapshot;
    const signal = this.lifetime.signal;
    if (
      before.loading ||
      before.busy ||
      !before.dirty ||
      signal.aborted ||
      (before.exists && before.savedAt === null)
    )
      return;
    this.publish({ busy: true, error: "" });
    try {
      const row = await this.api.save(
        { ...before.draft, expectedOwnerId: this.ownerId, revision: before.revision },
        before.exists,
        signal,
      );
      if (signal.aborted) return;
      this.verifyOwner(row);
      if (fingerprint(content(row)) !== fingerprint(before.draft))
        throw new Error(
          "저장 응답과 입력 원문이 다릅니다. 입력 내용을 보관하고 저장본을 확인해 주세요.",
        );
      this.saved = fingerprint(before.draft);
      this.publish({
        exists: true,
        revision: row.revision,
        busy: false,
        savedAt: row.updatedAt,
        dirty: fingerprint(this.snapshot.draft) !== this.saved,
      });
    } catch (e) {
      if (signal.aborted) return;
      this.publish({ busy: false, error: message(e) });
    }
  }
}
function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "저장하지 못했습니다. 작성 내용은 화면에 유지됩니다.";
}
