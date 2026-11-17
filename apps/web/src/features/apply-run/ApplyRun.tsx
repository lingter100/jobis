"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { ROUTES } from "@/constants/routes";
import { readFormCheck, startFormCheck, type FormCheck } from "@/features/application-form/api";
import {
  pcCall,
  pcDevices,
  preferredPc,
  thisPcDeviceId,
  type PcJob,
} from "@/features/application-form/pc-api";
import {
  createWorkspace,
  readWorkspace,
  type Workspace,
} from "@/features/application-form/workspace-api";
import { applicationProfileApi } from "@/features/application-profile/api";
import { inputInfo, type StepState } from "@/features/apply-run/input-states";
import { matchNeeds, type Need } from "@/features/apply-run/needs";
import { writeRun, type RunMotion } from "@/features/apply-run/run-store";
import { PageHead, Ring } from "@/features/application-status/components/ApplicationBoard";
import { LoginGate } from "@/features/application-status/components/LoginGate";
import type { RingKind } from "@/features/application-status/status";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { requestCoverLetterSuggestion } from "@/features/cover-letter/ai-api";
import { materialApi } from "@/features/career-profile/api";
import { coverLetterApi, type StoredDraft } from "@/features/cover-letter/api";
import type { CoverLetterItem } from "@/features/cover-letter/types";
import { useJobPostings } from "@/features/job-posting/api";
import { personalRequest } from "@/features/personal-api";
import { desktopHoldsUnsavedForm, HELD_FORM_MESSAGE } from "@/lib/desktop";
import { cn } from "@/lib/utils";

/**
 * 자동 지원: 단추 한 번으로 PC 확인 → 문항 확인 → 자소서 초안 → 입력 승인 대기 → 입력 진행까지 잇는다.
 * 사람이 봐야 하는 두 곳(문항 확정, 채용 사이트에 넣는 것의 승인)에서만 멈춘다. 승인은 기존 자동 입력 화면에서 한다.
 */
type StepKey = "pc" | "questions" | "info" | "confirm" | "draft" | "approve" | "input";
const STEPS: { key: StepKey; label: string }[] = [
  { key: "pc", label: "PC 연결 확인" },
  { key: "questions", label: "지원서 문항 확인" },
  { key: "info", label: "지원서에 넣을 정보" },
  { key: "confirm", label: "문항 확정" },
  { key: "draft", label: "자기소개서 초안" },
  { key: "approve", label: "입력 승인" },
  { key: "input", label: "지원서 자동 입력" },
];
const RING: Record<StepState, RingKind> = {
  todo: "idle",
  run: "run",
  wait: "warn",
  done: "done",
  fail: "warn",
};

type Question = { text: string; maxLength: number; use: boolean };
type InputJob = {
  id: string;
  postingId: string;
  positionId: string;
  state: string;
  expiresAt: string;
};

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), reject(signal.reason)), {
      once: true,
    });
  });

/** 확인 기록에서 서술형 문항 후보만 꺼낸다 (범용 수집 결과). 다른 형식의 기록은 빈 목록으로 본다. */
function questionsOf(workspace: Workspace): Question[] {
  const observation = workspace.observation;
  if (!observation || !("collection" in observation)) return [];
  const collection = observation.collection;
  if (!("pages" in collection)) return [];
  const seen = new Set<string>();
  return collection.pages
    .flatMap((page) => page.questions)
    .filter(
      (question) => question.text.trim() && !seen.has(question.text) && seen.add(question.text),
    )
    .map((question) => ({
      text: question.text,
      maxLength: question.lengthUnit === "UTF16" && question.maxLength ? question.maxLength : 0,
      use: true,
    }));
}

export function ApplyRun() {
  const auth = useAuth();
  const [reload, setReload] = useState(0);
  if (auth.status === "loading") return <PageHead title="자동 지원" />;
  if (auth.status !== "authenticated" || !auth.user)
    return (
      <LoginGate title="자동 지원" demo="apply-ready">
        문항 확인부터 자기소개서 초안, 지원서 입력까지 한 번에 이어서 진행합니다. 로그인하면 내
        자료로 시작할 수 있어요.
      </LoginGate>
    );
  // 공고 목록을 불러오지 못했을 때 화면을 새로 만들어 다시 읽는다.
  return (
    <Run
      key={`${auth.user.id}:${reload}`}
      ownerId={String(auth.user.id)}
      onReload={() => setReload((value) => value + 1)}
    />
  );
}

function Run({ ownerId, onReload }: { ownerId: string; onReload: () => void }) {
  const params = useSearchParams();
  const postingId = params.get("jobId") ?? "";
  const [pickedPositionId, setPositionId] = useState(params.get("positionId") ?? "");
  const postings = useJobPostings();
  const posting =
    postings.status === "ready"
      ? postings.data.items.find((item) => item.id === postingId)
      : undefined;
  // 직무가 하나뿐인 공고는 고를 것이 없으므로 그 직무로 정한다.
  const positionId =
    pickedPositionId || (posting?.positions.length === 1 ? posting.positions[0].id : "");
  const position = posting?.positions.find((item) => item.id === positionId);

  const [states, setStates] = useState<Record<StepKey, StepState>>({
    pc: "todo",
    questions: "todo",
    info: "todo",
    confirm: "todo",
    draft: "todo",
    approve: "todo",
    input: "todo",
  });
  const [notes, setNotes] = useState<Partial<Record<StepKey, string>>>({});
  const [started, setStarted] = useState(false);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [extra, setExtra] = useState("");
  const [letter, setLetter] = useState<StoredDraft | null>(null);
  const [attempt, setAttempt] = useState(0);
  // 그만둔 작업에는 ‘확인하러 가기’를 보이지 않는다 (다음 할 일은 다시 시작이다).
  const [inputLink, setInputLink] = useState(true);
  const confirmed = useRef<((value: Question[]) => void) | null>(null);
  const [needs, setNeeds] = useState<Need[]>([]);
  const infoGate = useRef<((value: "recheck" | "skip") => void) | null>(null);
  // 실패한 단계를 찾기 위해 최신 상태를 따로 들고 있는다 (진행 함수는 처음 값만 본다).
  const statesRef = useRef(states);
  useEffect(() => {
    statesRef.current = states;
  }, [states]);
  const title = [posting?.companyName, position?.name].filter(Boolean).join(" ") || "지원서";
  const here = `/apply-run/?jobId=${encodeURIComponent(postingId)}&positionId=${encodeURIComponent(positionId)}`;
  const approveHref = `${ROUTES.autoApply}/?jobId=${encodeURIComponent(postingId)}&positionId=${encodeURIComponent(positionId)}`;

  const mark = useCallback(
    (key: StepKey, state: StepState, note: string, motion?: RunMotion, href?: string) => {
      setStates((prev) => ({ ...prev, [key]: state }));
      setNotes((prev) => ({ ...prev, [key]: note }));
      if (motion)
        writeRun({ ownerId, postingId, positionId, title, text: note, motion, href: href ?? here });
    },
    [ownerId, postingId, positionId, title, here],
  );

  // 단추를 누르면 여기서부터 끝까지 이어 간다. 화면을 떠나면 멈추고, 돌아와 다시 누르면 저장된 결과부터 이어 간다.
  useEffect(() => {
    if (!started || !postingId || !positionId) return;
    const controller = new AbortController();
    const { signal } = controller;
    let last: Parameters<typeof writeRun>[0] = null;
    const say = (
      key: StepKey,
      state: StepState,
      note: string,
      motion: RunMotion,
      href?: string,
    ) => {
      last = { ownerId, postingId, positionId, title, text: note, motion, href: href ?? here };
      mark(key, state, note, motion, href);
    };
    // 진행 중 신호는 주기적으로 다시 써서 다람쥐가 "살아 있는 진행"인지 알게 한다.
    const beat = setInterval(() => last?.motion === "filling" && writeRun(last), 5000);

    (async () => {
      // 1) PC
      say("pc", "run", "연결된 PC를 확인하고 있어요.", "filling");
      const devices = await pcDevices();
      // 이 앱의 PC가 켜져 있으면 그 PC로 보낸다. 없을 때만 온라인인 다른 PC를 쓴다.
      const mine = preferredPc(devices, await thisPcDeviceId());
      const device = mine?.online ? mine : devices.find((item) => item.online);
      if (!device) {
        say(
          "pc",
          "wait",
          "연결된 PC가 없어요. 이 앱을 내 계정에 연결해 주세요.",
          "check",
          "/pc-connect/",
        );
        return;
      }
      // 앱이 미저장 지원서 화면을 보관하는 동안에는 새 작업을 받지 않는다. 문항 확인이 대기만 하다 끝나지 않게 먼저 알린다.
      if (await desktopHoldsUnsavedForm()) {
        say("pc", "wait", HELD_FORM_MESSAGE, "check", `${ROUTES.inProgress}/`);
        return;
      }
      mark("pc", "done", `${device.label} · 온라인`);

      // 2) 문항
      say("questions", "run", "지원서 문항을 찾고 있어요.", "filling");
      let workspace = await createWorkspace(postingId, positionId);
      if (!workspace.observation) {
        let job = await pcCall<PcJob>(
          `application-form-workspaces/${workspace.applicationId}/pc-jobs`,
          { deviceId: device.deviceId, includeAuthenticated: false, forceRefresh: false },
        );
        for (let i = 0; i < 150 && ["queued", "running", "waiting_auth"].includes(job.state); i++) {
          if (job.state === "waiting_auth")
            say(
              "questions",
              "wait",
              "채용 사이트 로그인이 필요해요. PC 앱이 연 창에서 로그인해 주세요.",
              "check",
            );
          else say("questions", "run", "PC가 지원 페이지를 읽고 있어요.", "filling");
          await sleep(2000, signal);
          job = await pcCall<PcJob>(
            `application-form-workspaces/${workspace.applicationId}/pc-jobs/${job.jobId}`,
          );
        }
        if (!["succeeded", "cached"].includes(job.state)) {
          say(
            "questions",
            "fail",
            "문항을 끝까지 확인하지 못했어요. 문항을 직접 넣고 이어갈 수 있어요.",
            "check",
          );
        }
        workspace = await readWorkspace(workspace.applicationId);
      }
      let found = questionsOf(workspace);
      // 서버의 공개 양식 확인(읽기 전용)으로 지원서가 요구하는 항목 전체를 본다. 지원하지 않는 사이트면 PC가 읽은 결과만 쓴다.
      let form: FormCheck | null = null;
      try {
        form = await startFormCheck(workspace.applicationUrl, "prepare_draft", signal);
        for (let i = 0; i < 45 && ["queued", "running"].includes(form.status); i++) {
          await sleep(2000, signal);
          form = await readFormCheck(form.requestId, signal);
        }
      } catch (error) {
        if (signal.aborted) throw error;
        form = null;
      }
      const formKnown = form?.status === "ready" && !!form.observation;
      const fields = formKnown ? (form?.observation?.questions ?? []) : [];
      for (const field of fields.filter((item) => item.kind === "long_text"))
        if (!found.some((question) => question.text === field.label))
          found = [
            ...found,
            { text: field.label, maxLength: field.controls[0]?.html_maxlength ?? 0, use: true },
          ];
      setQuestions(found);
      mark(
        "questions",
        "done",
        found.length
          ? `문항 후보 ${found.length}개를 찾았어요.`
          : formKnown
            ? "이 지원서에는 서술형 문항이 없어요."
            : workspace.state === "observed_partial"
              ? "확인한 화면에는 서술형 문항이 없었어요. 지원서의 다음 단계는 열어 보지 못했어요."
              : "서술형 문항을 찾지 못했어요.",
      );

      // 3) 지원서에 넣을 정보: 내 자료에 있으면 그대로 진행하고, 없으면 알려서 채우게 한다.
      const others = fields.filter((item) => !["long_text", "hidden"].includes(item.kind));
      if (others.length) {
        say("info", "run", "지원서가 요구하는 정보를 내 자료와 맞춰 보고 있어요.", "filling");
        for (;;) {
          const [profile, materials] = await Promise.all([
            applicationProfileApi.get(ownerId, signal),
            materialApi.list(signal),
          ]);
          const list = matchNeeds(
            others,
            profile.rows,
            materials.map((item) => item.category),
          );
          setNeeds(list);
          const missing = list.filter((item) => item.required && item.have === false);
          if (!missing.length) {
            mark(
              "info",
              "done",
              `필수 항목 ${list.filter((item) => item.required).length}개를 채울 자료가 있어요. 입력 승인 때 함께 넣어요.`,
            );
            break;
          }
          say(
            "info",
            "wait",
            `지원서에 필요한 정보 ${missing.length}개가 내 자료에 없어요: ${missing
              .slice(0, 3)
              .map((item) => item.label)
              .join(", ")}${missing.length > 3 ? " 외" : ""}. 이력·첨부에 채워 주세요.`,
            "check",
            `${ROUTES.careerProfile}/`,
          );
          const answer = await new Promise<"recheck" | "skip">((resolve, reject) => {
            infoGate.current = resolve;
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
          });
          if (answer === "skip") {
            mark(
              "info",
              "done",
              `${missing.length}개 항목은 비워 둔 채로 이어가요. 입력이 그 칸에서 멈출 수 있어요.`,
            );
            break;
          }
          say("info", "run", "내 자료를 다시 확인하고 있어요.", "filling");
        }
      } else
        mark(
          "info",
          "done",
          formKnown
            ? "따로 넣을 항목이 없어요."
            : "지원서 항목을 미리 확인하지 못했어요. 입력 승인 화면에서 확인해 주세요.",
        );

      // 문항 확정 (사람). 지원서 전체를 읽었는데 서술형 문항이 없으면 묻지 않고 넘어간다.
      let chosen: Question[] = [];
      if (found.length || !formKnown) {
        say(
          "confirm",
          "wait",
          found.length
            ? `문항 후보 ${found.length}개를 찾았어요. 쓸 문항을 확인해 주세요.`
            : "문항을 찾지 못했어요. 지원서에 문항이 있으면 직접 넣고, 없으면 그대로 이어가 주세요.",
          "check",
        );
        chosen = await new Promise<Question[]>((resolve, reject) => {
          confirmed.current = resolve;
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
        mark(
          "confirm",
          "done",
          chosen.length ? `문항 ${chosen.length}개로 진행해요.` : "문항 없이 진행해요.",
        );
      } else mark("confirm", "done", "서술형 문항이 없어 건너뛰었어요.");

      // 4) 초안
      if (chosen.length) {
        say("draft", "run", "자기소개서를 준비하고 있어요.", "filling");
        const summaries = await coverLetterApi.list(signal);
        const existing = summaries
          .filter((item) => item.jobPostingId === postingId && item.positionId === positionId)
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
        // 저장된 자기소개서가 없으면 문항과 답변을 채운 뒤 한 번에 만든다. 서버는 문항이 없는 자기소개서를 받지 않는다
        // (빈 문서를 먼저 만들려다 '입력값을 확인해 주세요'로 멈췄다).
        const seed = existing
          ? await coverLetterApi.get(existing.id, signal)
          : { id: crypto.randomUUID(), title, revision: 0, items: [] as CoverLetterItem[] };
        // 이미 쓴 답변은 건드리지 않는다. 없는 문항만 더하고, 빈 답변만 초안을 받는다.
        const items: CoverLetterItem[] = seed.items.filter((item) => item.question.trim());
        for (const question of chosen)
          if (!items.some((item) => item.question === question.text))
            items.push({
              id: crypto.randomUUID(),
              question: question.text,
              answer: "",
              maxLength: question.maxLength,
            });
        let failed = 0;
        for (let i = 0; i < items.length; i++) {
          if (items[i].answer.trim()) continue;
          say("draft", "run", `${i + 1} / ${items.length} 문항의 초안을 쓰고 있어요.`, "filling");
          try {
            const suggestion = await requestCoverLetterSuggestion(
              {
                question: items[i].question,
                postingId,
                positionId,
                maxLength: items[i].maxLength,
                mode: "draft",
                currentAnswer: "",
                questionConfirmed: true,
              },
              signal,
            );
            items[i] = { ...items[i], answer: suggestion.answer };
          } catch (error) {
            if (signal.aborted) throw error;
            failed += 1;
          }
        }
        const draft = await coverLetterApi.save(
          {
            id: seed.id,
            title: seed.title || title,
            jobPostingId: postingId,
            positionId,
            items,
            expectedOwnerId: ownerId,
            revision: seed.revision,
          },
          Boolean(existing),
          signal,
        );
        setLetter(draft);
        const empty = draft.items.filter((item) => !item.answer.trim()).length;
        if (empty) {
          say(
            "draft",
            "wait",
            `${empty}개 문항은 초안을 만들지 못했어요${failed ? " (AI 초안 실패)" : ""}. 직접 채운 뒤 다시 이어가 주세요.`,
            "check",
            `${ROUTES.coverLetterNew}/?letterId=${encodeURIComponent(draft.id)}`,
          );
          return;
        }
        mark("draft", "done", `문항 ${draft.items.length}개의 답변을 저장했어요.`);
      } else mark("draft", "done", "서술형 문항이 없어 건너뛰었어요.");

      // 5) 승인 (사람) → 6) 입력 지켜보기
      const seenBefore = new Set(
        (await personalRequest<InputJob[]>("/automation-input/jobs", signal))
          .filter((job) => job.postingId === postingId && job.positionId === positionId)
          .map((job) => job.id),
      );
      say("approve", "wait", "넣을 자료를 확인하고 입력을 승인해 주세요.", "check", approveHref);
      for (;;) {
        await sleep(4000, signal);
        const mine = (await personalRequest<InputJob[]>("/automation-input/jobs", signal))
          .filter((job) => job.postingId === postingId && job.positionId === positionId)
          .sort((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt))[0];
        if (!mine || seenBefore.has(mine.id)) continue;
        mark("approve", "done", "입력을 승인했어요.");
        const info = inputInfo(mine.state);
        setInputLink(mine.state !== "cancelled");
        if (info.end) {
          // 끝난 작업(완료·실패·그만둠)은 다람쥐 안내를 남기지 않는다. 이후 상태는 다람쥐가 작업 목록에서 직접 읽는다.
          last = null;
          mark("input", info.state, info.text);
          writeRun(null);
          return;
        }
        say(
          "input",
          info.state,
          info.text,
          info.state === "wait" ? "check" : "filling",
          approveHref,
        );
      }
    })()
      .catch((error) => {
        if (signal.aborted) return;
        const key = STEPS.find((step) => statesRef.current[step.key] === "run")?.key ?? "pc";
        say(
          key,
          "fail",
          error instanceof Error ? error.message : "진행하지 못했어요. 다시 시도해 주세요.",
          "check",
        );
      })
      .finally(() => clearInterval(beat));
    return () => {
      controller.abort();
      clearInterval(beat);
    };
    // attempt: 다시 시도할 때마다 처음부터 (저장된 문항·자소서는 재사용된다)
  }, [started, attempt, postingId, positionId, ownerId, title, here, approveHref, mark]);

  const busy = started && Object.values(states).some((state) => state === "run");
  const waitingConfirm = states.confirm === "wait";
  const start = () => {
    setStates({
      pc: "todo",
      questions: "todo",
      info: "todo",
      confirm: "todo",
      draft: "todo",
      approve: "todo",
      input: "todo",
    });
    setNotes({});
    setInputLink(true);
    setStarted(true);
    setAttempt((value) => value + 1);
  };

  return (
    <div className="grid min-h-dvh flex-1 grid-cols-1 bg-white text-[#1c1d22] lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="min-w-0 border-[#ececea] lg:border-r">
        <PageHead title="자동 지원">
          <Link href={ROUTES.today} className="text-[13px] text-[#5c5e68] hover:text-[#1c1d22]">
            오늘 할 일
          </Link>
        </PageHead>
        <div className="mx-auto w-full max-w-[720px] px-6 py-6">
          <p className="text-xs text-[#8a8c95]">
            {posting?.companyName ??
              (!postingId
                ? "선택한 공고가 없어요"
                : postings.status === "loading"
                  ? "공고를 불러오는 중"
                  : postings.status === "error"
                    ? "공고를 불러오지 못했어요"
                    : "공고를 찾지 못했어요")}
          </p>
          {postingId && postings.status === "error" && (
            <p role="alert" className="mt-2 text-[13px] text-[#5c5e68]">
              {postings.message}{" "}
              <button type="button" onClick={onReload} className="underline underline-offset-2">
                다시 시도
              </button>
            </p>
          )}
          {(!postingId || (postings.status === "ready" && !posting)) && (
            <p className="mt-2 text-[13px] text-[#5c5e68]">
              공고 담기에서 지원할 공고를 고른 뒤 자동 지원을 시작해 주세요.{" "}
              <Link href={ROUTES.jobs} className="underline underline-offset-2">
                공고 담기로 이동
              </Link>
            </p>
          )}
          <h2 className="mt-1 text-[22px] leading-[1.3] font-bold tracking-[-0.02em]">
            {position?.name ??
              posting?.title ??
              (postingId && postings.status === "error"
                ? "공고 정보를 확인하지 못했어요"
                : "지원할 직무를 골라 주세요")}
          </h2>

          {posting && posting.positions.length > 1 && !started && (
            <label className="mt-4 grid grid-cols-[110px_minmax(0,1fr)] items-center border-y border-[#f0f0ee] py-2 text-[13px] text-[#5c5e68]">
              지원 직무
              <select
                aria-label="지원 직무"
                value={positionId}
                onChange={(event) => setPositionId(event.target.value)}
                className="h-8 min-w-0 cursor-pointer rounded-[5px] bg-transparent text-[13px] text-[#1c1d22] outline-none hover:bg-[#f4f4f2]"
              >
                <option value="">직무를 선택하세요</option>
                {posting.positions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <ol className="mt-6">
            {STEPS.map((step, index) => (
              <li
                key={step.key}
                className="grid grid-cols-[22px_minmax(0,1fr)] gap-x-3 border-t border-[#f0f0ee] py-3.5 first:border-t-0"
              >
                <span className="pt-0.5">
                  <Ring kind={RING[states[step.key]]} />
                </span>
                <div className="min-w-0">
                  <p
                    className={cn(
                      "text-sm font-semibold",
                      states[step.key] === "todo" && "font-normal text-[#8a8c95]",
                    )}
                  >
                    <span className="mr-2 text-xs font-normal text-[#8a8c95] tabular-nums">
                      {index + 1}
                    </span>
                    {step.label}
                  </p>
                  {notes[step.key] && (
                    <p
                      role={states[step.key] === "fail" ? "alert" : "status"}
                      className={cn(
                        "mt-0.5 text-[13px] leading-5 text-[#5c5e68]",
                        states[step.key] === "fail" && "text-[#b0452f]",
                      )}
                    >
                      {notes[step.key]}
                    </p>
                  )}

                  {step.key === "confirm" && waitingConfirm && (
                    <div className="mt-3">
                      {questions.map((question, i) => (
                        <label
                          key={question.text}
                          className="flex items-start gap-2.5 border-t border-[#f0f0ee] py-2.5 text-[13px] leading-5 first:border-t-0"
                        >
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={question.use}
                            onChange={(event) =>
                              setQuestions((prev) =>
                                prev.map((item, at) =>
                                  at === i ? { ...item, use: event.target.checked } : item,
                                ),
                              )
                            }
                          />
                          <span className="min-w-0">
                            {question.text}
                            {question.maxLength > 0 && (
                              <span className="ml-1.5 text-xs text-[#8a8c95]">
                                {question.maxLength.toLocaleString()}자
                              </span>
                            )}
                          </span>
                        </label>
                      ))}
                      <label className="mt-2 block text-xs text-[#5c5e68]">
                        문항 직접 넣기 (한 줄에 하나)
                        <textarea
                          aria-label="문항 직접 넣기"
                          value={extra}
                          onChange={(event) => setExtra(event.target.value)}
                          rows={2}
                          placeholder="지원서에 있는 문항을 그대로 적어 주세요"
                          className="mt-1.5 field-sizing-content min-h-[60px] w-full resize-none rounded-md border border-[#e2e2de] px-3 py-2 text-[13px] leading-5 text-[#1c1d22] outline-none placeholder:text-[#a8aab2] hover:border-[#c9c9c4] focus:border-[#1c1d22]"
                        />
                      </label>
                      <p className="mt-2 text-xs leading-5 text-[#8a8c95]">
                        모델이 찾은 후보라 학력·어학 같은 일반 질문이 섞일 수 있어요. 실제 지원서의
                        문항과 같은지 확인해 주세요.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const typed = extra
                            .split("\n")
                            .map((text) => text.trim())
                            .filter(Boolean)
                            .map((text) => ({ text, maxLength: 0, use: true }));
                          confirmed.current?.([...questions.filter((item) => item.use), ...typed]);
                          confirmed.current = null;
                        }}
                        className="mt-3 h-9 rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d]"
                      >
                        {questions.some((item) => item.use) || extra.trim()
                          ? "이 문항으로 이어가기"
                          : "문항 없이 이어가기"}
                      </button>
                    </div>
                  )}

                  {step.key === "info" && needs.length > 0 && states.info !== "todo" && (
                    <div className="mt-2.5">
                      {needs.map((need) => (
                        <div
                          key={need.label}
                          className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 border-t border-[#f0f0ee] py-2 text-[13px] first:border-t-0"
                        >
                          <Ring
                            kind={
                              need.have
                                ? "done"
                                : need.have === false && need.required
                                  ? "warn"
                                  : "idle"
                            }
                          />
                          <span className="min-w-0">
                            <span className="font-medium">{need.label}</span>
                            <span className="ml-2 text-xs text-[#8a8c95]">{need.source}</span>
                          </span>
                          <span
                            className={cn(
                              "text-xs",
                              need.have === false && need.required
                                ? "text-[#b0452f]"
                                : "text-[#8a8c95]",
                            )}
                          >
                            {need.required ? "필수" : "선택"} ·{" "}
                            {need.have ? "있음" : need.have === false ? "없음" : "직접 확인"}
                          </span>
                        </div>
                      ))}
                      {states.info === "wait" && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Link href={`${ROUTES.careerProfile}/`} className={cn(next, "mt-0")}>
                            이력·첨부 채우러 가기
                          </Link>
                          <button
                            type="button"
                            onClick={() => (
                              infoGate.current?.("recheck"),
                              (infoGate.current = null)
                            )}
                            className={cn(next, "mt-0")}
                          >
                            다시 확인
                          </button>
                          <button
                            type="button"
                            onClick={() => (infoGate.current?.("skip"), (infoGate.current = null))}
                            className="h-8 px-2 text-[13px] text-[#5c5e68] hover:text-[#1c1d22]"
                          >
                            없는 채로 이어가기
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {step.key === "pc" && states.pc === "wait" && (
                    <Link href="/pc-connect/" className={next}>
                      PC 연결하러 가기
                    </Link>
                  )}
                  {step.key === "draft" && states.draft === "wait" && letter && (
                    <Link
                      href={`${ROUTES.coverLetterNew}/?letterId=${encodeURIComponent(letter.id)}`}
                      className={next}
                    >
                      자기소개서 채우러 가기
                    </Link>
                  )}
                  {step.key === "approve" && states.approve === "wait" && (
                    <Link href={approveHref} className={next}>
                      자료 확인하고 입력 승인
                    </Link>
                  )}
                  {step.key === "input" &&
                    inputLink &&
                    ["wait", "done", "fail"].includes(states.input) && (
                      <Link href={approveHref} className={next}>
                        {states.input === "done" ? "입력 결과 보기" : "확인하러 가기"}
                      </Link>
                    )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <aside className="border-t border-[#ececea] px-5 py-5 lg:sticky lg:top-0 lg:h-dvh lg:border-t-0">
        <button
          type="button"
          disabled={!postingId || !positionId || busy || waitingConfirm}
          onClick={start}
          className="h-10 w-full rounded-md bg-[#1c1d22] text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
        >
          {!started ? "자동 지원 시작" : busy ? "진행 중…" : "다시 이어가기"}
        </button>
        <dl className="mt-5 text-[13px]">
          {(
            [
              ["멈추는 곳", "내 자료에 없는 정보, 문항 확정, 입력 승인, 채용 사이트 로그인"],
              ["하지 않는 것", "최종 제출 (직접 눌러야 합니다)"],
              ["진행 알림", "화면 구석의 다람쥐가 단계마다 알려 줍니다"],
            ] as const
          ).map(([name, value]) => (
            <div
              key={name}
              className="grid grid-cols-[84px_minmax(0,1fr)] gap-2 border-t border-[#f0f0ee] py-2.5 first:border-t-0"
            >
              <dt className="text-[#8a8c95]">{name}</dt>
              <dd className="text-[#3c3e47]">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-xs leading-5 text-[#8a8c95]">
          이 화면을 떠나면 진행이 멈춥니다. 돌아와 다시 누르면 확인한 문항과 저장한 답변부터 이어
          갑니다.
        </p>
      </aside>
    </div>
  );
}

const next =
  "mt-2.5 inline-flex h-8 items-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold hover:bg-[#f6f6f4]";
