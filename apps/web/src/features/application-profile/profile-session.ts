import type { ApplicationProfile, ProfileInput, ProfileRow } from "./api";
import { profileFingerprint } from "./api";

type Api = {
  get: (ownerId: string, signal: AbortSignal) => Promise<ApplicationProfile>;
  save: (input: ProfileInput, signal: AbortSignal) => Promise<ApplicationProfile>;
};
type State = {
  rows: ProfileRow[];
  revision: number;
  loaded: boolean;
  busy: boolean;
  dirty: boolean;
  error: string;
  updatedAt: string | null;
  latest: ApplicationProfile | null;
};
/** 원본 재조회는 작성 중인 내용을 덮지 않는다. 충돌의 두 저장본을 사용자가 비교한다. */
export class ProfileSession {
  private lifetime = new AbortController();
  private listeners = new Set<() => void>();
  private saved = profileFingerprint([]);
  private state: State = {
    rows: [],
    revision: 0,
    loaded: false,
    busy: false,
    dirty: false,
    error: "",
    updatedAt: null,
    latest: null,
  };
  constructor(
    private ownerId: string,
    private api: Api,
  ) {}
  getSnapshot = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  activate() {
    if (this.lifetime.signal.aborted) {
      this.lifetime = new AbortController();
      this.publish({ busy: false });
    }
  }
  dispose() {
    this.lifetime.abort();
  }
  private publish(patch: Partial<State>) {
    if (this.lifetime.signal.aborted) return;
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }
  private verify(row: ApplicationProfile) {
    if (row.ownerId !== this.ownerId)
      throw new Error("로그인 계정이 변경됐습니다. 다시 확인해 주세요.");
  }
  change(rows: ProfileRow[]) {
    if (!this.state.loaded || this.state.busy) return;
    this.publish({ rows, dirty: profileFingerprint(rows) !== this.saved });
  }
  async load() {
    if (this.state.busy && !this.lifetime.signal.aborted) return;
    const signal = this.lifetime.signal;
    this.publish({ busy: true, error: "" });
    try {
      const row = await this.api.get(this.ownerId, signal);
      if (signal.aborted) return;
      this.verify(row);
      if (this.state.loaded && this.state.dirty) this.publish({ latest: row, busy: false });
      else this.accept(row);
    } catch (error) {
      if (!signal.aborted) this.publish({ busy: false, error: message(error) });
    }
  }
  private accept(row: ApplicationProfile) {
    this.saved = profileFingerprint(row.rows);
    this.publish({
      rows: row.rows,
      revision: row.revision,
      loaded: true,
      busy: false,
      dirty: false,
      updatedAt: row.updatedAt,
      latest: null,
      error: "",
    });
  }
  acceptLatest() {
    if (this.state.latest && !this.state.busy) this.accept(this.state.latest);
  }
  keepDraftAfterReview() {
    if (!this.state.latest || this.state.busy) return;
    const latest = this.state.latest;
    this.saved = profileFingerprint(latest.rows);
    this.publish({
      revision: latest.revision,
      updatedAt: latest.updatedAt,
      latest: null,
      dirty: profileFingerprint(this.state.rows) !== this.saved,
      error: "",
    });
  }
  async save() {
    const before = this.state,
      signal = this.lifetime.signal;
    if (!before.loaded || before.busy || !before.dirty || before.latest || signal.aborted) return;
    this.publish({ busy: true, error: "" });
    try {
      const row = await this.api.save(
        { expectedOwnerId: this.ownerId, revision: before.revision, rows: before.rows },
        signal,
      );
      if (signal.aborted) return;
      this.verify(row);
      if (profileFingerprint(row.rows) !== profileFingerprint(before.rows))
        throw new Error(
          "저장 응답이 원문과 다릅니다. 작성 내용을 보관하고 저장본을 다시 확인해 주세요.",
        );
      this.accept(row);
    } catch (error) {
      if (!signal.aborted) this.publish({ busy: false, error: message(error) });
    }
  }
}
function message(error: unknown) {
  return error instanceof Error ? error.message : "저장하지 못했습니다. 작성 내용은 유지됩니다.";
}
