"use client";

import { useEffect, useRef, useState } from "react";

import { ROUTES } from "@/constants/routes";
import { DEMO, demoHref } from "@/features/application-status/demo";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { useFavorites } from "@/features/favorites/FavoritesProvider";
import { useJobPosting } from "@/features/job-posting/api";
import { personalRequest } from "@/features/personal-api";
import { readRun, subscribeRun, type RunSignal } from "@/features/apply-run/run-store";
import { usePetPrefs } from "@/features/pet/pet-prefs";
import { usePetWindow } from "@/features/pet/pet-window";
import { ACORN_SVG, SQUIRREL_SVG } from "@/features/pet/squirrel";
import "@/features/pet/pet.css";
import type { NeedsInputSummary } from "@/lib/desktop";
import { PetNeedsInput } from "@/features/pet/PetNeedsInput";

/** 다람쥐의 움직임. 시안의 다섯 가지와 같다. */
type Motion = "idle" | "filling" | "check" | "notice" | "done";
type Say = { title: string; text: string; href: string } | null;
type Scene = { motion: Exclude<Motion, "notice">; say: Say; needs?: NeedsInputSummary };

const FACE: Record<Motion, [eyes: string, mouth: string]> = {
  idle: ["eyesOpen", "mouthDash"],
  filling: ["eyesOpen", "mouthDash"],
  check: ["eyesOpen", "mouthO"],
  notice: ["eyesOpen", "mouthO"],
  done: ["eyesHappy", "mouthSmile"],
};

/** 자동 입력 작업 상태(중앙 API) → 다람쥐 움직임과 말풍선. 앞에 있을수록 먼저 알린다. */
const JOB: Record<string, { motion: Scene["motion"]; rank: number; text: string }> = {
  needs_review: { motion: "check", rank: 0, text: "입력 내용을 확인해 주세요" },
  waiting_auth: { motion: "check", rank: 0, text: "채용 사이트 로그인이 필요해요" },
  awaiting_approval: { motion: "check", rank: 0, text: "문항과 자료 연결을 승인해 주세요" },
  expired: { motion: "check", rank: 0, text: "기한이 끝났어요. 다시 확인해 주세요" },
  applying: { motion: "filling", rank: 1, text: "지원서를 채우는 중" },
  input_queued: { motion: "filling", rank: 1, text: "입력을 시작해요" },
  observing: { motion: "filling", rank: 1, text: "지원서 문항을 찾는 중" },
  queued: { motion: "filling", rank: 1, text: "PC가 작업을 받는 중" },
  input_verified: { motion: "done", rank: 2, text: "다 채웠어요. 확인하고 제출해 주세요" },
};
/** 지금 진행 중인 작업 상태. 이 상태의 작업만 말풍선에 계속 띄운다. */
const RUNNING = new Set([
  "queued",
  "observing",
  "waiting_auth",
  "awaiting_approval",
  "input_queued",
  "applying",
]);
type InputJob = {
  id: string;
  postingId: string;
  positionId: string;
  state: string;
  expiresAt: string;
};

/** 말풍선이 지켜보는 작업. ended가 true면 방금 끝나거나 멈춘 작업이다. */
type Watch = { id: string; ended: boolean } | null;

/** 작업 목록을 새로 받을 때마다 지켜볼 작업을 정한다. 진행 중인 작업이 없고 지켜보던 작업이 멈췄으면 '방금 끝남'으로 바꾼다. */
function nextWatch(previous: Watch, jobs: InputJob[]): Watch {
  const running = jobs
    .filter((job) => RUNNING.has(job.state))
    .sort((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt))[0];
  if (running) return { id: running.id, ended: false };
  if (!previous || previous.ended) return previous;
  const job = jobs.find((item) => item.id === previous.id);
  return job && JOB[job.state] ? { id: previous.id, ended: true } : null;
}

const IDLE: Scene = { motion: "idle", say: null };

/** 로그인 없이 볼 때의 예시 흐름 (시안의 예시 지원과 같다). [장면, 머무는 시간] */
const DEMO_SCENES: [Scene, number][] = [
  [IDLE, 3500],
  ...[3, 4, 5].map((n): [Scene, number] => [
    {
      motion: "filling",
      say: {
        title: "네이버 백엔드",
        text: `${n} / 6 문항 채우는 중`,
        href: demoHref("apply-running"),
      },
    },
    1800,
  ]),
  [
    {
      motion: "check",
      say: {
        title: "LG전자 SW개발",
        text: "3번 문항이 20자 넘었어요",
        href: demoHref("apply-check"),
      },
    },
    6000,
  ],
  [
    {
      motion: "filling",
      say: {
        title: "네이버 백엔드",
        text: "6 / 6 문항 채우는 중",
        href: demoHref("apply-running"),
      },
    },
    2400,
  ],
  [
    {
      motion: "done",
      say: {
        title: "카카오 서버 개발 인턴",
        text: "다 채웠어요. 확인하고 제출해 주세요",
        href: demoHref("approve"),
      },
    },
    5000,
  ],
];

/** 지금 보여 줄 장면. 로그인했으면 실제 작업 상태를 20초마다 읽고, 아니면(예시 빌드) 예시 흐름을 돈다. */
function useScene(): Scene {
  const auth = useAuth();
  const favorites = useFavorites();
  const [jobs, setJobs] = useState<InputJob[]>([]);
  const [watch, setWatch] = useState<Watch>(null);
  const [step, setStep] = useState(0);
  const signedIn = auth.status === "authenticated";
  // 본 창의 자동 지원이 쓰는 진행 신호. 있으면 무엇보다 먼저 보여 준다 (지금 사용자가 지켜보는 일이므로).
  const [run, setRun] = useState<RunSignal | null>(null);
  // 다른 계정이 남긴 신호(회사·직무 이름)는 읽지 않는다.
  const runOwner = signedIn && auth.user ? String(auth.user.id) : "";
  useEffect(() => {
    const sync = () => setRun(readRun(runOwner));
    sync();
    const stop = subscribeRun(sync);
    const timer = setInterval(sync, 3000); // 오래된 신호를 치운다
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [runOwner]);
  // PC 앱이 알려 주는 확인 필요 칸(자료가 불확실해 건너뛴 칸). 있으면 가장 먼저 말한다.
  const [needs, setNeeds] = useState<NeedsInputSummary | null>(null);
  useEffect(() => window.jobisPet?.onNeedsInput((value) => setNeeds(value)), []);
  // 지난번 입력값으로 먼저 넣은 칸은 잠깐(15초) 알린다. 조용히 채우지 않는다.
  const recalledAt = needs?.recalled?.at ?? 0;
  const [recallSeen, setRecallSeen] = useState(0);
  useEffect(() => {
    if (!recalledAt) return;
    const timer = setTimeout(() => setRecallSeen(recalledAt), 15000);
    return () => clearTimeout(timer);
  }, [recalledAt]);
  // 자료가 없어 비워 둔 선택 칸도 잠깐(15초) 알린다. 모델이 자료를 놓쳤으면 사람이 볼 수 있게 한다.
  const skippedAt = needs?.skipped?.at ?? 0;
  const [skipSeen, setSkipSeen] = useState(0);
  useEffect(() => {
    if (!skippedAt) return;
    const timer = setTimeout(() => setSkipSeen(skippedAt), 15000);
    return () => clearTimeout(timer);
  }, [skippedAt]);
  const demo = DEMO && auth.status !== "authenticated" && auth.status !== "loading";

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    const read = () =>
      personalRequest<InputJob[]>("/automation-input/jobs", controller.signal)
        .then((items) => {
          if (controller.signal.aborted) return;
          setJobs(items);
          setWatch((previous) => nextWatch(previous, items));
        })
        .catch(() => undefined);
    void read();
    const timer = setInterval(read, 20000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [signedIn, auth.user?.id]);

  useEffect(() => {
    if (!demo) return;
    const timer = setTimeout(
      () => setStep((value) => value + 1),
      DEMO_SCENES[step % DEMO_SCENES.length][1],
    );
    return () => clearTimeout(timer);
  }, [demo, step]);

  // 말풍선은 지금 진행 중인 공고만 알린다. 멈춰 둔 이전 공고는 말풍선에 띄우지 않는다(자동 입력 화면의 진행 상태에서 본다).
  // 멈춘 공고를 함께 고르면 지금 진행 중인 공고를 가려 말풍선이 이전 회사에 머문다(2026-11-14 사용자 결정).
  // 진행 중인 작업이 여럿이면 가장 최근에 시작한 것을 알린다.
  const running = signedIn
    ? [...jobs]
        .filter((job) => RUNNING.has(job.state) && JOB[job.state])
        .sort((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt))[0]
    : undefined;
  // 지켜보던 작업이 방금 끝나거나 멈췄으면 그 결과만 잠깐(60초) 알리고 말풍선을 내린다.
  const endedId = watch?.ended ? watch.id : null;
  useEffect(() => {
    if (!endedId) return;
    const timer = setTimeout(() => setWatch(null), 60000);
    return () => clearTimeout(timer);
  }, [endedId]);
  const top = running ?? (signedIn && endedId ? jobs.find((job) => job.id === endedId) : undefined);
  // 말풍선에 회사 이름을 쓰려고 그 공고 하나만 읽는다 (전체 공고 목록은 이 작은 창에서 받지 않는다).
  const posting = useJobPosting(top?.postingId ?? null);

  // 확인이 필요한 칸이 있으면 말풍선 안에서 바로 입력받는다.
  if (needs?.items.length && signedIn) return { motion: "check", say: null, needs };
  if (needs?.recalled?.labels.length && recallSeen !== recalledAt && signedIn) {
    const labels = needs.recalled.labels;
    const named =
      labels.slice(0, 3).join("·") + (labels.length > 3 ? ` 외 ${labels.length - 3}개` : "");
    return {
      motion: "filling",
      say: {
        title: "지난번 입력으로 넣었어요",
        text: `${named} 칸을 지난번에 입력하신 값으로 넣었어요. 다르면 지원서 창에서 고쳐 주세요`,
        href: `${ROUTES.autoApply}/`,
      },
    };
  }
  if (needs?.skipped?.labels.length && skipSeen !== skippedAt && signedIn) {
    const labels = needs.skipped.labels;
    const named =
      labels.slice(0, 3).join("·") + (labels.length > 3 ? ` 외 ${labels.length - 3}개` : "");
    return {
      motion: "filling",
      say: {
        title: "비워 둔 선택 칸이 있어요",
        text: `${named} 칸은 이력에 맞는 자료가 없어 비워 뒀어요. 필요하면 지원서 창에서 채워 주세요`,
        href: `${ROUTES.autoApply}/`,
      },
    };
  }
  // 자동 지원 화면이 남긴 "사람을 기다리는" 신호는 그 화면을 떠나면 지워 줄 곳이 없다. 같은 공고의 입력이 이미 시작됐거나
  // 방금 끝났으면 그 신호는 지난 것이므로 작업 상태를 대신 알린다(2026-11-17: 승인·입력이 끝난 뒤에도 "승인해 주세요"가 30분 남음).
  const runPassed =
    !!run &&
    run.motion !== "filling" &&
    !!top &&
    top.postingId === run.postingId &&
    top.positionId === run.positionId &&
    (top.id === endedId || top.state === "input_queued" || top.state === "applying");
  if (run && signedIn && !runPassed)
    return { motion: run.motion, say: { title: run.title, text: run.text, href: run.href } };
  if (demo) return DEMO_SCENES[step % DEMO_SCENES.length][0];
  if (!top) return IDLE;
  const saved = favorites.items.find((item) => item.postingId === top.postingId);
  const company = posting.status === "ready" ? posting.data.companyName : saved?.companyName;
  const position =
    posting.status === "ready"
      ? posting.data.positions.find((item) => item.id === top.positionId)?.name
      : undefined;
  return {
    motion: JOB[top.state].motion,
    say: {
      title: [company, position].filter(Boolean).join(" ") || "지원서",
      text: JOB[top.state].text,
      href: `${ROUTES.autoApply}/?jobId=${encodeURIComponent(top.postingId)}&positionId=${encodeURIComponent(top.positionId)}`,
    },
  };
}

export function PetWidget() {
  const scene = useScene();
  const pet = usePetWindow();
  const prefs = usePetPrefs();
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [motion, setMotion] = useState<Motion>(scene.motion);
  const [blink, setBlink] = useState(false);
  const mini = pet.state?.mode === "mini";
  const petDrag = useRef<{
    id: number;
    x: number;
    y: number;
    startX: number;
    startY: number;
  } | null>(null);
  const movedPet = useRef(false);

  useEffect(() => {
    const container = root.current;
    const bridge = window.jobisDesktop?.pet;
    if (!container || !bridge?.setInset) return;
    const children = [...container.children];
    if (!children.length) return;
    const report = () => {
      const bounds = children.map((child) => child.getBoundingClientRect());
      const left = Math.max(0, Math.floor(Math.min(...bounds.map((item) => item.left))) - 8);
      const tops = bounds.map((item, index) => {
        const child = children[index];
        const plainPetRow = child.matches(".pet-row") && !child.querySelector(".pet-mark");
        return item.top + (plainPetRow ? 10 : 0);
      });
      const top = Math.max(0, Math.floor(Math.min(...tops)) - 2);
      void bridge.setInset?.({ left, top }).catch(() => undefined);
    };
    const observer = new ResizeObserver(report);
    observer.observe(container);
    children.forEach((child) => observer.observe(child));
    report();
    return () => observer.disconnect();
  }, [mini, pet.ready, scene.needs, scene.say, prefs.bubble, motion]);

  useEffect(() => {
    const container = root.current;
    const bridge = window.jobisDesktop?.pet;
    if (!container || !bridge?.setInteractive) return;
    let interactive: boolean | undefined;
    const setInteractive = (next: boolean) => {
      if (next === interactive) return;
      interactive = next;
      void bridge.setInteractive?.(next).catch(() => undefined);
    };
    const row = container.querySelector(".pet-row");
    const onMove = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const hit = target?.closest(
        ".pet-bubble, .pet-tools button, .pet-grip, .pet-dot, .pet-stage svg *, .pet-mini-acorn svg *",
      );
      if (row) {
        const bounds = row.getBoundingClientRect();
        const inside =
          event.clientX >= bounds.left &&
          event.clientX < bounds.right &&
          event.clientY >= bounds.top &&
          event.clientY < bounds.bottom;
        row.toggleAttribute(
          "data-tools-open",
          Boolean((hit && row.contains(hit)) || (inside && row.hasAttribute("data-tools-open"))),
        );
      }
      setInteractive(Boolean(hit || petDrag.current));
    };
    const onLeave = () => {
      row?.removeAttribute("data-tools-open");
      setInteractive(Boolean(petDrag.current));
    };
    window.addEventListener("mousemove", onMove);
    document.documentElement.addEventListener("mouseleave", onLeave);
    setInteractive(false);
    return () => {
      window.removeEventListener("mousemove", onMove);
      document.documentElement.removeEventListener("mouseleave", onLeave);
      void bridge.setInteractive?.(true).catch(() => undefined);
    };
  }, [mini, pet.ready]);

  // 상태가 바뀌면 한 번 튀어 오른 뒤 새 움직임으로 넘어간다.
  const previous = useRef(scene.motion);
  useEffect(() => {
    if (previous.current === scene.motion) return;
    previous.current = scene.motion;
    setMotion("notice");
    const timer = setTimeout(() => setMotion(scene.motion), 600);
    return () => clearTimeout(timer);
  }, [scene.motion]);

  // 작게 접어 둔 동안 사람이 봐야 할 일이 생기면 스스로 편다.
  // 상태가 바뀌는 순간에만 편다. 사용자가 다시 접으면 같은 상태에서는 그대로 둔다.
  const { setMode } = pet;
  const noticed = useRef(scene.motion);
  useEffect(() => {
    if (noticed.current === scene.motion) return;
    noticed.current = scene.motion;
    if (mini && prefs.autoExpand && (scene.motion === "check" || scene.motion === "done"))
      setMode("full");
  }, [scene.motion, mini, prefs.autoExpand, setMode]);

  // 2~5초마다 깜빡인다 (웃는 눈일 때는 깜빡이지 않는다).
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let off: ReturnType<typeof setTimeout>;
    let next: ReturnType<typeof setTimeout>;
    const plan = () => {
      next = setTimeout(
        () => {
          setBlink(true);
          off = setTimeout(() => setBlink(false), 120);
          plan();
        },
        2000 + Math.random() * 3000,
      );
    };
    plan();
    return () => {
      clearTimeout(next);
      clearTimeout(off);
    };
  }, []);

  // 접었다 펴면 다람쥐가 새로 그려지므로 표정도 다시 맞춘다.
  useEffect(() => {
    const svg = host.current;
    if (!svg) return;
    const [eyes, mouth] = FACE[motion];
    const shownEyes = blink && eyes === "eyesOpen" ? "eyesBlink" : eyes;
    for (const id of ["eyesOpen", "eyesBlink", "eyesHappy"])
      svg
        .querySelector<SVGElement>(`#${id}`)
        ?.style.setProperty("display", id === shownEyes ? "" : "none");
    for (const id of ["mouthDash", "mouthSmile", "mouthO"])
      svg
        .querySelector<SVGElement>(`#${id}`)
        ?.style.setProperty("display", id === mouth ? "" : "none");
  }, [motion, blink, mini, pet.ready]);

  // 본 창에서 연다 (PC 앱이 새 창 요청을 받아 본 창을 앞으로 가져온다). /pet/?hide=1은 다람쥐를 숨기라는 뜻이다.
  const open = (href: string) => window.open(new URL(href, window.location.origin).href);

  // PC 앱이 창 크기를 알려 주기 전에는 그리지 않는다. 작은 창에 큰 그림이 잠깐 비치는 것을 막는다.
  if (!pet.ready) return <div className="pet-root" />;

  // 접은 채로는 말풍선이 없으므로, 지금 하는 일은 도토리의 도움말로 알린다.
  const miniNote = scene.needs
    ? "확인이 필요한 항목이 있어요"
    : scene.say && `${scene.say.title} · ${scene.say.text}`;
  const bridge = window.jobisDesktop?.pet;
  const moveWindow = bridge?.movePet ?? (mini ? bridge?.moveMini : undefined);
  const dragHandlers = {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !event.isPrimary) return;
      movedPet.current = false;
      if (!moveWindow) return;
      petDrag.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        startX: event.screenX,
        startY: event.screenY,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const drag = petDrag.current;
      if (!drag || drag.id !== event.pointerId) return;
      if (
        !movedPet.current &&
        Math.hypot(event.screenX - drag.startX, event.screenY - drag.startY) < 5
      )
        return;
      movedPet.current = true;
      void moveWindow?.({ x: drag.x, y: drag.y }).catch(() => undefined);
    },
    onLostPointerCapture: (event: React.PointerEvent<HTMLElement>) => {
      if (petDrag.current?.id !== event.pointerId) return;
      petDrag.current = null;
      if (movedPet.current) {
        void moveWindow?.(null).catch(() => undefined);
      }
    },
  };
  if (mini)
    return (
      <div
        ref={root}
        className={
          bridge?.setInteractive ? "pet-root pet-root-mini pet-hit-test" : "pet-root pet-root-mini"
        }
      >
        <div className="pet-grip" title="끌어서 옮기기" aria-hidden {...dragHandlers} />
        <button
          type="button"
          className="pet-mini"
          draggable={false}
          {...dragHandlers}
          onClick={(event) => {
            if (event.detail === 0 || !movedPet.current) setMode("full");
          }}
          title={
            miniNote ? `${miniNote} · 눌러서 펴기, 끌어서 옮기기` : "눌러서 펴기, 끌어서 옮기기"
          }
          aria-label={miniNote ? `${miniNote}. 비스람쥐 펴기` : "비스람쥐 펴기"}
        >
          <span
            className="pet-mini-acorn"
            data-s={scene.motion}
            aria-hidden
            dangerouslySetInnerHTML={{ __html: ACORN_SVG }}
          />
          {scene.motion !== "idle" && <i className="pet-dot" data-s={scene.motion} />}
        </button>
      </div>
    );

  return (
    <div ref={root} className={bridge?.setInteractive ? "pet-root pet-hit-test" : "pet-root"}>
      {scene.needs ? (
        <PetNeedsInput key={scene.needs.jobId} needs={scene.needs} />
      ) : (
        scene.say &&
        prefs.bubble && (
          <button
            type="button"
            className="pet-bubble"
            key={scene.say.title + scene.motion}
            onClick={() => open(scene.say!.href)}
          >
            <b>
              <i className="pet-dot" data-s={scene.motion} />
              {scene.say.title}
            </b>
            <span aria-live="polite">{scene.say.text}</span>
          </button>
        )
      )}
      <div className={moveWindow ? "pet-row pet-row-hover" : "pet-row"}>
        <div className="pet-tools">
          <button type="button" onClick={() => open(`${ROUTES.today}/`)}>
            열기
          </button>
          {pet.state ? (
            <button type="button" onClick={() => setMode("mini")}>
              접기
            </button>
          ) : (
            <button type="button" onClick={() => open("/pet/?hide=1")}>
              숨기기
            </button>
          )}
        </div>
        <div className="pet-stage" title="끌어서 옮기기" {...dragHandlers}>
          <div
            ref={host}
            className={`st-${motion}`}
            role="img"
            aria-label="Jobis 비스람쥐"
            dangerouslySetInnerHTML={{ __html: SQUIRREL_SVG }}
          />
          {(motion === "check" || motion === "done") && (
            <span className="pet-mark" data-s={motion} aria-hidden>
              {motion === "check" ? "?" : "✓"}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
