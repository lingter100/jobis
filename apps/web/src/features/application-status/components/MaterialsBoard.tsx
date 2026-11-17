"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { ROUTES } from "@/constants/routes";
import { PageHead } from "@/components/layout/PageHead";
import { DEMO, DEMO_MATERIALS } from "@/features/application-status/demo";
import { applicationProfileApi } from "@/features/application-profile/api";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { materialApi } from "@/features/career-profile/api";
import { categoryLabel } from "@/features/career-profile/types";
import { coverLetterApi } from "@/features/cover-letter/api";
import { experienceApi } from "@/features/experience/api";
import { personalErrorMessage } from "@/features/personal-api";
import { cn } from "@/lib/utils";

type Entry = {
  key: string;
  cells: string[];
  sub: string;
  preview: string;
  edit: string;
  /** 지울 수 있는 자료의 저장 버전. 지금은 자기소개서만 지원한다. */
  revision?: number;
};
type TabKey = "letters" | "experiences" | "profile" | "files";
type Tab = {
  key: TabKey;
  label: string;
  columns: string;
  head: string[];
  empty: string;
  add: [string, string];
};

const TABS: Tab[] = [
  {
    key: "letters",
    label: "자기소개서",
    columns: "grid-cols-[minmax(0,1.4fr)_60px_100px_minmax(0,1fr)]",
    head: ["제목", "문항", "수정", "공고"],
    empty: "아직 쓴 자기소개서가 없습니다.",
    add: ["자소서 새로 쓰기", ROUTES.coverLetterNew],
  },
  {
    key: "experiences",
    label: "내 경험",
    columns: "grid-cols-[minmax(0,1.4fr)_150px_minmax(0,1fr)]",
    head: ["경험", "기간", "기술"],
    empty: "아직 적어 둔 경험이 없습니다.",
    add: ["경험 추가", ROUTES.experiences],
  },
  {
    key: "profile",
    label: "이력",
    columns: "grid-cols-[150px_minmax(0,1fr)]",
    head: ["항목", "내용"],
    empty: "아직 입력한 이력이 없습니다.",
    add: ["이력 입력", ROUTES.careerProfile],
  },
  {
    key: "files",
    label: "첨부",
    columns: "grid-cols-[minmax(0,1.4fr)_120px_100px]",
    head: ["파일", "종류", "수정"],
    empty: "아직 올린 첨부 파일이 없습니다.",
    add: ["첨부 올리기", ROUTES.careerProfile],
  },
];
const day = (iso: string) =>
  new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
  }).format(new Date(iso));

const demoEntries: Record<TabKey, Entry[]> = {
  letters: DEMO_MATERIALS.letters.map((row) => ({
    key: row[0],
    cells: row,
    sub: `${row[1]} 문항, ${row[2]} 수정`,
    preview:
      "저는 사용자의 불편을 코드로 줄이는 일에 끌려 SW개발 직무를 선택했습니다. 공고에서 본 서비스 운영 경험을 쌓고 싶어 지원했습니다.",
    edit: ROUTES.coverLetterNew,
  })),
  experiences: DEMO_MATERIALS.experiences.map((row) => ({
    key: row[0],
    cells: row,
    sub: row[1],
    preview:
      "무엇을, 어떤 기술로, 어떤 결과를 냈는지 적어 둔 경험입니다. 자소서 초안과 공고 추천에 쓰입니다.",
    edit: ROUTES.experiences,
  })),
  profile: DEMO_MATERIALS.profile.map((row) => ({
    key: row[0],
    cells: row,
    sub: "지원서의 해당 칸에 넣습니다",
    preview: row[1],
    edit: ROUTES.careerProfile,
  })),
  files: DEMO_MATERIALS.files.map((row) => ({
    key: row[0],
    cells: row,
    sub: row[1],
    preview: "지원서에 첨부 칸이 있으면 이 파일을 넣습니다.",
    edit: ROUTES.careerProfile,
  })),
};

type Loaded =
  | { status: "loading" }
  | { status: "guest" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      /** 이 결과를 읽은 요청 차수. 다시 불러오는 중인지 가린다. */
      version: number;
      data: Record<TabKey, Entry[]>;
      /** 읽지 못한 종류. 빈 목록과 구분해 "없음"으로 보이지 않게 한다. */
      failed: TabKey[];
    };

/** 자기소개서, 경험, 이력, 첨부를 한꺼번에 읽는다. 하나가 실패해도 나머지는 보여 준다. */
function useMaterials(version: number): Loaded {
  const auth = useAuth();
  const [state, setState] = useState<Loaded>({ status: "loading" });
  const ownerId = auth.user ? String(auth.user.id) : "";
  useEffect(() => {
    if (auth.status !== "authenticated" || !ownerId) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const failed: TabKey[] = [];
    const safe = <T,>(key: TabKey, promise: Promise<T>, fallback: T) =>
      promise.catch(() => {
        failed.push(key);
        return fallback;
      });
    Promise.all([
      safe("letters", coverLetterApi.list(signal), []),
      safe("experiences", experienceApi.list(), []),
      safe("profile", applicationProfileApi.get(ownerId, signal), null),
      safe("files", materialApi.list(signal), []),
    ])
      .then(([letters, experiences, profile, files]) => {
        if (signal.aborted) return;
        setState({
          status: "ready",
          version,
          failed,
          data: {
            letters: letters.map((item) => ({
              key: item.id,
              cells: [
                item.title || "제목 없음",
                `${item.itemCount}개`,
                day(item.updatedAt),
                item.jobPostingId ? "공고 연결됨" : "공통",
              ],
              sub: `${item.itemCount}개 문항, ${day(item.updatedAt)} 수정`,
              preview: "편집을 누르면 문항과 답변을 볼 수 있습니다.",
              edit: `${ROUTES.coverLetterNew}/?letterId=${encodeURIComponent(item.id)}`,
              revision: item.revision,
            })),
            experiences: experiences.map((item) => ({
              key: item.id,
              cells: [
                item.title,
                [item.startYm, item.endYm].filter(Boolean).join(" – "),
                item.skills.join(" · "),
              ],
              sub: item.role || "역할을 적지 않음",
              preview: item.content || item.action || "내용을 적지 않았습니다.",
              edit: ROUTES.experiences,
            })),
            profile: (profile?.rows ?? []).map((item) => ({
              key: item.id,
              cells: [
                item.title || item.kind,
                Object.values(item.values).filter(Boolean).join(" · "),
              ],
              sub: "지원서의 해당 칸에 넣습니다",
              preview:
                Object.values(item.values).filter(Boolean).join(" · ") || "값이 비어 있습니다.",
              edit: ROUTES.careerProfile,
            })),
            files: files.map((item) => ({
              key: item.id,
              cells: [item.currentFile.name, categoryLabel(item.category), day(item.updatedAt)],
              sub: item.title,
              preview: item.description || "지원서에 첨부 칸이 있으면 이 파일을 넣습니다.",
              edit: ROUTES.careerProfile,
            })),
          },
        });
      })
      .catch(
        (error) =>
          !signal.aborted &&
          setState({
            status: "error",
            message: error instanceof Error ? error.message : "자료를 불러오지 못했습니다.",
          }),
      );
    return () => controller.abort();
  }, [auth.status, ownerId, version]);
  if (auth.status === "loading") return { status: "loading" };
  if (auth.status !== "authenticated")
    return DEMO ? { status: "ready", version, data: demoEntries, failed: [] } : { status: "guest" };
  return state;
}

/** 내 자료 (시안 12번): 자기소개서·경험·이력·첨부를 한 곳에 모은다. */
export function MaterialsBoard() {
  const auth = useAuth();
  const [version, setVersion] = useState(0);
  const state = useMaterials(version);
  const [tabKey, setTabKey] = useState<TabKey>("letters");
  // 삭제는 한 번 더 확인한 뒤에만 보낸다. 다른 자료를 고르면 확인 상태를 버린다.
  const [removing, setRemoving] = useState<{ key: string; busy: boolean; error: string } | null>(
    null,
  );
  const [picked, setPicked] = useState("");
  const [query, setQuery] = useState("");
  const tab = TABS.find((item) => item.key === tabKey)!;
  const all = state.status === "ready" ? state.data[tabKey] : [];
  const failed = state.status === "ready" ? state.failed : [];
  const reloading = state.status === "ready" && state.version !== version;
  const q = query.trim().toLowerCase();
  const entries = q ? all.filter((entry) => entry.cells.join(" ").toLowerCase().includes(q)) : all;
  const selected = entries.find((entry) => entry.key === picked) ?? entries[0];
  const button = "inline-flex h-9 w-full items-center justify-center rounded-md font-semibold";
  const confirming = !!selected && removing?.key === selected.key;

  async function remove(entry: Entry) {
    if (entry.revision === undefined || !auth.user) return;
    setRemoving({ key: entry.key, busy: true, error: "" });
    try {
      await coverLetterApi.remove(
        entry.key,
        entry.revision,
        String(auth.user.id),
        new AbortController().signal,
      );
      setRemoving(null);
      setPicked("");
      setVersion((value) => value + 1);
    } catch (error) {
      setRemoving({ key: entry.key, busy: false, error: personalErrorMessage(error) });
    }
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="min-w-0 border-[#ececea] pb-4 lg:border-r">
        <PageHead title="내 자료">
          <Link
            href={tab.add[1]}
            className="inline-flex h-[30px] items-center rounded-md bg-[#1c1d22] px-[11px] text-[13px] font-semibold text-white hover:bg-[#33353d]"
          >
            {tab.add[0]}
          </Link>
        </PageHead>
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-3 pb-0.5">
          <div className="inline-flex gap-0.5" role="tablist" aria-label="자료 종류">
            {TABS.map((item) => (
              <button
                type="button"
                role="tab"
                key={item.key}
                aria-selected={item.key === tabKey}
                onClick={() => (setTabKey(item.key), setPicked(""))}
                className={cn(
                  "rounded-[5px] px-2.5 py-1 text-[13px] font-medium text-[#5c5e68] hover:bg-[#f4f4f2]",
                  item.key === tabKey &&
                    "bg-[#ececea] font-semibold text-[#1c1d22] hover:bg-[#ececea]",
                )}
              >
                {item.label}{" "}
                {state.status === "ready" && !failed.includes(item.key)
                  ? state.data[item.key].length
                  : ""}
              </button>
            ))}
          </div>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="제목이나 내용 검색"
            placeholder="제목이나 내용 검색"
            className="h-[30px] w-[220px] rounded-md border border-[#d8d8d4] px-2.5 text-[13px] outline-none focus:border-[#1c1d22]"
          />
        </div>
        <div className="px-5">
          <div
            className={cn(
              "grid h-[34px] items-center gap-2.5 border-b border-[#ececea] text-[12.5px] font-medium text-[#5c5e68]",
              tab.columns,
            )}
          >
            {tab.head.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
          {state.status === "loading" && (
            <p role="status" className="py-10 text-center text-[#6a6c76]">
              자료를 불러오고 있습니다.
            </p>
          )}
          {state.status === "error" && (
            <p role="alert" className="py-10 text-center text-[#6a6c76]">
              {state.message}
            </p>
          )}
          {state.status === "guest" && (
            <p className="py-10 text-center text-[#6a6c76]">
              로그인하면 저장한 자료를 볼 수 있습니다.{" "}
              <Link
                href={ROUTES.auth}
                className="font-semibold text-[#1c1d22] underline underline-offset-[3px]"
              >
                로그인
              </Link>
            </p>
          )}
          {entries.map((entry) => (
            <button
              type="button"
              key={entry.key}
              onClick={() => setPicked(entry.key)}
              aria-pressed={entry.key === selected?.key}
              className={cn(
                "-mx-5 grid min-h-[42px] w-[calc(100%+40px)] items-center gap-2.5 border-b border-[#f3f3f1] px-5 text-left hover:bg-[#f8f8f6]",
                tab.columns,
                entry.key === selected?.key && "bg-[#f1f1ee] hover:bg-[#f1f1ee]",
              )}
            >
              {entry.cells.map((cell, index) => (
                <span key={index} className={cn("truncate", index === 0 && "font-semibold")}>
                  {cell}
                </span>
              ))}
            </button>
          ))}
          {failed.includes(tabKey) && (
            <p role="alert" className="py-10 text-center text-[#6a6c76]">
              {tab.label} 자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.{" "}
              <button
                type="button"
                disabled={reloading}
                onClick={() => setVersion((value) => value + 1)}
                className="font-semibold text-[#1c1d22] underline underline-offset-[3px] disabled:opacity-50"
              >
                {reloading ? "다시 불러오는 중" : "다시 불러오기"}
              </button>
            </p>
          )}
          {state.status === "ready" && !failed.includes(tabKey) && entries.length === 0 && (
            <p className="py-10 text-center text-[#6a6c76]">
              {q ? "검색 결과가 없습니다." : tab.empty}
            </p>
          )}
        </div>
      </section>
      <aside className="flex min-h-0 flex-col p-[22px] lg:sticky lg:top-0 lg:h-dvh lg:self-start lg:overflow-auto">
        {selected ? (
          <>
            <h2 className="text-[19px] leading-[1.3] font-[650] tracking-[-0.01em] break-words">
              {selected.cells[0]}
            </h2>
            <p className="mb-3.5 text-[#5c5e68]">{selected.sub}</p>
            <div className="mb-1.5 line-clamp-[8] rounded-[7px] bg-[#f6f6f4] p-3 text-[15px] leading-[1.75]">
              {selected.preview}
            </div>
            <Link
              href={selected.edit}
              className={cn(button, "mt-2 border border-[#d8d8d4] bg-white hover:bg-[#f6f6f4]")}
            >
              편집
            </Link>
            {tabKey === "letters" && (
              <Link
                href={selected.edit}
                className={cn(button, "mt-2 font-medium text-[#3c3e47] hover:bg-[#f6f6f4]")}
              >
                첨삭 받기
              </Link>
            )}
            {tabKey === "letters" && selected.revision !== undefined && !confirming && (
              <button
                type="button"
                onClick={() => setRemoving({ key: selected.key, busy: false, error: "" })}
                className={cn(button, "mt-2 font-medium text-[#b0452f] hover:bg-[#fbeeea]")}
              >
                삭제
              </button>
            )}
            {confirming && (
              <div className="mt-3 rounded-[7px] border border-[#ecd2c9] bg-[#fbeeea] p-3 text-[13px]">
                <p className="text-[#7a2f1f]">
                  이 자기소개서를 지웁니다. 문항과 답변을 되돌릴 수 없습니다.
                </p>
                {removing?.error && (
                  <p role="alert" className="mt-1.5 text-[#b0452f]">
                    {removing.error}
                  </p>
                )}
                <div className="mt-2.5 flex gap-2">
                  <button
                    type="button"
                    disabled={removing?.busy}
                    onClick={() => void remove(selected)}
                    className="inline-flex h-8 flex-1 items-center justify-center rounded-md bg-[#b0452f] font-semibold text-white hover:bg-[#963a27] disabled:opacity-50"
                  >
                    {removing?.busy ? "지우는 중" : "지우기"}
                  </button>
                  <button
                    type="button"
                    disabled={removing?.busy}
                    onClick={() => setRemoving(null)}
                    className="inline-flex h-8 flex-1 items-center justify-center rounded-md border border-[#d8d8d4] bg-white font-semibold hover:bg-[#f6f6f4] disabled:opacity-50"
                  >
                    취소
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="text-[#5c5e68]">목록에서 자료를 고르면 여기에 보입니다.</p>
        )}
      </aside>
    </div>
  );
}
