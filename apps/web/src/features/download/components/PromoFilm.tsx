"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Image from "next/image";
import { Search, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { Squirrel, type SquirrelMood } from "./Squirrel";
import styles from "./PromoFilm.module.css";

/*
 * 소개 영상(jobis-promo)을 코드로 옮긴 화면.
 * 960×540 무대에 장면을 차례로 올리고, 무대를 배경 크기에 맞게 키운다.
 * 장면 안의 회사·사람·점수·날짜는 영상과 같은 가상 예시다.
 */

type Vars = React.CSSProperties & Record<`--${string}`, string | number>;

/** 나타나는 시각(초) */
const at = (seconds: number): Vars => ({ "--d": `${seconds}s` });
/** 나타났다가 사라지는 시각(초) */
const span = (from: number, to: number): Vars => ({ "--d": `${from}s`, "--o": `${to}s` });
/** 입력되는 글자: 시작 시각과 걸리는 시간(초) */
const typed = (start: number, duration = 0.9): Vars => ({
  "--d": `${start}s`,
  "--t": `${duration}s`,
});

const MENU = [
  "채용공고",
  "맞춤 추천",
  "자소서",
  "지원서 입력",
  "채용달력",
  "내 경험",
  "자료 보관함",
  "PC 문항 확인",
  "기업 찾기",
];

type Pose = "read" | "write" | "ask" | "note" | "done" | "saved";

/** 포즈별 다람쥐 기분과 머리 옆에 뜨는 표시 */
const POSES: Record<Pose, { mood: SquirrelMood; mark?: string }> = {
  read: { mood: "read" },
  write: { mood: "write" },
  ask: { mood: "ask", mark: "?" },
  note: { mood: "note", mark: "!" },
  done: { mood: "done" },
  saved: { mood: "done", mark: "✓" },
};

/** 마스코트. 포즈와 바뀌는 시각(초)을 차례로 넘기면 그 시각에 포즈가 바뀐다. */
function Mascot({
  className,
  poses = [["read", 0]],
}: {
  className?: string;
  poses?: [Pose, number][];
}) {
  return (
    <div className={cn(styles.mascot, className)}>
      {poses.map(([pose, from], i) => {
        const until = poses[i + 1]?.[1];
        const first = i === 0;
        const { mood, mark } = POSES[pose];
        return (
          <span
            key={pose + from}
            className={cn(
              !first && styles.pose,
              first && until !== undefined && styles.poseOut,
              !first && until === undefined && styles.poseIn,
              !first && until !== undefined && styles.poseInOut,
            )}
            style={{ "--d": `${from}s`, "--o": `${until ?? 0}s` } as Vars}
          >
            <Squirrel mood={mood} />
            {mark && <b className={cn(styles.sign, styles[`sign${pose}`])}>{mark}</b>}
          </span>
        );
      })}
    </div>
  );
}

/** 핵심 흐름 1~4가 시작되는 장면 번호(SCENES 순서). */
const FLOW_SCENES = [2, 3, 4, 5];

/** 장면 안에서 다른 장면으로 건너뛸 때 쓴다. */
const JumpContext = createContext<(scene: number) => void>(() => {});

function Caption({
  eyebrow,
  title,
  desc,
  step,
  now,
}: {
  eyebrow: string;
  title: string;
  desc: string;
  /** 핵심 흐름 1~4. 없으면 진행 표시를 그리지 않는다. */
  step?: number;
  /** 창과 동시에 나타난다(로고 다음 첫 장면). */
  now?: boolean;
}) {
  const jump = useContext(JumpContext);
  return (
    <div className={cn(styles.cap, now && styles.capNow)}>
      <p className={styles.capEyebrow}>{eyebrow}</p>
      <p className={styles.capTitle}>{title}</p>
      <p className={styles.capDesc}>{desc}</p>
      {step && (
        <div className={styles.dashes}>
          {[1, 2, 3, 4].map((n) => (
            // 영상 전체가 꾸밈 요소(aria-hidden)라서 키보드 초점은 받지 않고, 누르면 그 흐름으로 건너뛴다.
            <button
              key={n}
              type="button"
              tabIndex={-1}
              className={cn(n === step && styles.dashOn)}
              onClick={() => jump(FLOW_SCENES[n - 1])}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Win({
  menu,
  enter,
  children,
}: {
  menu: string;
  /** 옆에서 밀려 들어온다(로고 다음 첫 장면). */
  enter?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn(styles.win, enter && styles.winEnter)}>
      <div className={styles.side}>
        <Image src="/brand/jobis-logo.png" alt="" width={109} height={33} />
        <ul>
          {MENU.map((item) => (
            <li key={item} className={cn(item === menu && styles.menuOn)}>
              {item}
            </li>
          ))}
        </ul>
      </div>
      <div className={styles.pane}>{children}</div>
    </div>
  );
}

function Head({
  title,
  sub,
  children,
}: {
  title: string;
  sub: string;
  children?: React.ReactNode;
}) {
  return (
    <>
      <p className={styles.pTitle}>
        {title}
        {children}
      </p>
      <p className={styles.pSub}>{sub}</p>
    </>
  );
}

function Bubble({ from, to, children }: { from: number; to?: number; children: React.ReactNode }) {
  return (
    <p
      className={cn(styles.bubble, to ? styles.inout : styles.in)}
      style={to ? span(from, to) : at(from)}
    >
      {children}
    </p>
  );
}

function Cursor({
  from,
  to,
  start,
  end,
  slow,
}: {
  from: [number, number];
  to: [number, number];
  /** 움직이기 시작하는 시각과 사라지는 시각(초) */
  start: number;
  end: number;
  /** 천천히 움직인다 */
  slow?: boolean;
}) {
  return (
    <svg
      className={styles.cursor}
      viewBox="0 0 12 16"
      style={
        {
          "--x0": `${from[0]}px`,
          "--y0": `${from[1]}px`,
          "--x1": `${to[0]}px`,
          "--y1": `${to[1]}px`,
          "--d": `${start}s`,
          "--o": `${end}s`,
          "--t": slow ? "1.6s" : "0.7s",
        } as Vars
      }
    >
      <path d="M1 1v12l3.2-3 2 4.6 2-.9-2-4.5H11z" fill="#1f2233" stroke="#fff" strokeWidth="1" />
    </svg>
  );
}

function Field({
  label,
  value,
  start,
  duration = 0.7,
  status,
  wide,
  revealByPhrase,
}: {
  label: string;
  value: string;
  /** 입력이 시작되는 시각과 걸리는 시간(초) */
  start: number;
  duration?: number;
  status?: React.ReactNode;
  wide?: boolean;
  revealByPhrase?: boolean;
}) {
  const phrases = revealByPhrase ? value.split(" · ") : null;
  return (
    <li className={cn(styles.field, wide && styles.fieldWide)}>
      <b>{label}</b>
      <span className={styles.input}>
        <i
          className={cn(styles.focus, styles.swap)}
          style={span(start - 0.1, start + duration + 0.1)}
        />
        {phrases ? (
          <span className={styles.skillPhrases}>
            {phrases.map((phrase, index) => (
              <span
                key={phrase}
                className={styles.in}
                style={at(start + (duration * index) / phrases.length)}
              >
                {index > 0 && "· "}
                {phrase}
              </span>
            ))}
          </span>
        ) : (
          <span className={styles.type} style={typed(start, duration)}>
            {value}
          </span>
        )}
      </span>
      {status}
    </li>
  );
}

const Ok = ({ start }: { start: number }) => (
  <em className={cn(styles.ok, styles.in)} style={at(start)}>
    입력 확인
  </em>
);

/* ───────── 장면 ─────────
 * 시각은 장면이 시작된 뒤의 초. 영상을 0.5초 단위로 보고 맞춘 값이다.
 */

const CARDS = [
  {
    name: "한별전자",
    sub: "SW개발 신입 지원서",
    q: "지원 동기",
    limit: "1,000자 이내",
    x: 592,
    y: 59,
    r: -6,
    z: 1,
    at: 0.2,
  },
  {
    name: "누봄소프트",
    sub: "백엔드 개발 지원서",
    q: "협업 경험",
    limit: "700자 이내",
    x: 508,
    y: 198,
    r: 3,
    z: 5,
    at: 0.8,
  },
  {
    name: "새온금융",
    sub: "디지털 직무 지원서",
    q: "입사 후 포부",
    limit: "800자 이내",
    x: 730,
    y: 121,
    r: 5,
    z: 3,
    at: 1,
  },
  {
    name: "바람물산",
    sub: "IT기획 지원서",
    q: "성장 과정",
    limit: "1,200자 이내",
    x: 668,
    y: 261,
    r: -6,
    z: 6,
    at: 1.1,
  },
  {
    name: "초담바이오",
    sub: "데이터 분석 지원서",
    q: "직무 역량",
    limit: "900자 이내",
    x: 429,
    y: 25,
    r: 8,
    z: 2,
    at: 1.5,
  },
  {
    name: "하온항공",
    sub: "정보보안 지원서",
    q: "지원 동기",
    limit: "600자 이내",
    x: 780,
    y: 0,
    r: -8,
    z: 4,
    at: 1.8,
  },
];

function Intro() {
  return (
    <>
      <div className={styles.exitFade} style={{ "--o": "6.7s" } as Vars}>
        <p className={styles.introTitle}>
          <span className={styles.in} style={at(0.7)}>
            지원서는 달라도,
          </span>
          <span className={styles.in} style={at(1)}>
            준비는 한 번,
          </span>
          <span className={styles.in} style={at(1.4)}>
            Jobis에서.
          </span>
        </p>
        <p className={cn(styles.introSub, styles.in)} style={at(2.8)}>
          정리해 둔 내 경험으로 다음 지원을 시작해 보세요.
        </p>
      </div>
      <div className={styles.exitShrink} style={{ "--o": "6.6s" } as Vars}>
        {CARDS.map((card) => (
          <div
            key={card.name}
            className={styles.card}
            style={
              {
                left: card.x,
                top: card.y,
                zIndex: card.z,
                "--r": `${card.r}deg`,
                "--d": `${card.at}s`,
              } as Vars
            }
          >
            <i className={styles.tape} />
            <i className={styles.photo} />
            <b>{card.name}</b>
            <small>{card.sub}</small>
            <i className={styles.rule} style={{ width: "62%" }} />
            <i className={styles.rule} style={{ width: "50%" }} />
            <strong>{card.q}</strong>
            <em>{card.limit}</em>
            <i className={styles.rule} style={{ width: "88%" }} />
            <i className={styles.rule} style={{ width: "80%" }} />
            <i className={styles.rule} style={{ width: "84%" }} />
            <i className={styles.rule} style={{ width: "58%" }} />
          </div>
        ))}
        <span
          className={cn(styles.tagLight, styles.pop)}
          style={{ left: 817, top: 237, ...at(3.2) }}
        >
          1,000자
        </span>
        <span className={cn(styles.tagRed, styles.pop)} style={{ left: 482, top: 338, ...at(3.4) }}>
          D-2
        </span>
        <span
          className={cn(styles.tagNavy, styles.pop)}
          style={{ left: 617, top: 425, ...at(3.7) }}
        >
          D-5
        </span>
        <span className={cn(styles.tagLight, styles.pop)} style={{ left: 414, top: 277, ...at(4) }}>
          700자
        </span>
        <span
          className={cn(styles.tagLight, styles.tagGray, styles.pop)}
          style={{ left: 838, top: 404, ...at(4.2) }}
        >
          D-9
        </span>
        <p className={cn(styles.sticky, styles.pop)} style={at(4.6)}>
          <span>자소서_최종_</span>
          <strong>진짜최종.hwp</strong>
        </p>
        <span className={cn(styles.stamp, styles.stampIn)} style={at(5.2)}>
          마감
        </span>
      </div>
      <div className={styles.in} style={at(6.6)}>
        <Mascot className={styles.mascotBig} poses={[["done", 0]]} />
      </div>
    </>
  );
}

function LogoScene() {
  return (
    <div className={styles.exitUp} style={{ "--o": "6.1s" } as Vars}>
      <Mascot
        className={styles.mascotBig}
        poses={[
          ["done", 0],
          ["read", 1.8],
        ]}
      />
      <Image
        src="/brand/jobis-logo.png"
        alt=""
        width={109}
        height={33}
        className={cn(styles.logoBig, styles.in)}
        style={at(0.4)}
      />
      <p className={cn(styles.logoLine, styles.in)} style={at(1.2)}>
        지원 준비, 처음부터 끝까지.
      </p>
      <p className={cn(styles.logoSub, styles.in)} style={at(1.6)}>
        공고 찾기부터 자소서, 지원서 입력까지 Jobis가 도와요.
      </p>
    </div>
  );
}

function JobsScene() {
  const rows = [
    ["한", "한별전자", "SW개발 신입", "대기업 · 신입 · 가람시", "D-8"],
    ["누", "누봄소프트", "백엔드 개발", "중견 · 신입 · 새봄구", "D-5"],
    ["새", "새온금융", "디지털 직무", "금융 · 신입 · 가람시", "D-11"],
  ];
  const questions = [
    ["지원 동기", "1,000자"],
    ["직무 역량", "1,000자"],
    ["협업 경험", "700자"],
    ["입사 후 포부", "800자"],
  ];
  return (
    <>
      <Caption
        now
        eyebrow="핵심 흐름 1 / 4"
        title={"공고를 찾으면\n문항까지 보여요"}
        desc={"직무와 조건으로 검색하고, 공고마다 실제\n자소서 문항과 글자 수를 확인합니다."}
        step={1}
      />
      <Win menu="채용공고" enter>
        <div className={cn(styles.view, styles.swapOut)} style={{ "--o": "3.9s" } as Vars}>
          <Head title="채용공고" sub="직무와 조건으로 찾기" />
          <div className={styles.search}>
            <Search aria-hidden />
            <span className={styles.typeW} style={{ ...typed(0.3, 0.9), "--w": "44px" } as Vars}>
              백엔드 신입
            </span>
            <i className={cn(styles.caret, styles.swap)} style={span(0.4, 2.6)} />
          </div>
          <div className={cn(styles.chips, styles.in)} style={at(1.5)}>
            <span className={styles.teal}>직무: 개발</span>
            <span className={styles.teal}>고용형태: 신입</span>
            <span className={styles.amber}>기업형태: 대기업</span>
          </div>
          <ul className={styles.postings}>
            {rows.map(([mark, company, role, meta, dday], i) => (
              <li key={company} className={styles.in} style={at(1.9 + i * 0.3)}>
                {i === 0 && <i className={cn(styles.hover, styles.in)} style={at(3.4)} />}
                <span className={styles.mark}>{mark}</span>
                <div>
                  <p>
                    <b>{company}</b> · {role}
                  </p>
                  <small>{meta}</small>
                </div>
                <em>{dday}</em>
                <Star aria-hidden className={cn(i === 0 && styles.starOn)} />
              </li>
            ))}
          </ul>
        </div>
        <div className={cn(styles.view, styles.swapIn)} style={at(3.9)}>
          <Head title="한별전자 · SW개발 신입" sub="마감 11월 20일 · 가람시 · 신입" />
          <p className={styles.label}>자소서 문항</p>
          <ol className={styles.questions}>
            {questions.map(([label, limit], i) => (
              <li key={label} className={styles.in} style={at(4.3 + i * 0.25)}>
                <span>{i + 1}</span>
                <b>{label}</b>
                <em>{limit}</em>
              </li>
            ))}
          </ol>
          <div className={styles.buttons}>
            <span className={styles.btn}>자소서 쓰기</span>
            <span className={styles.btnLine}>문항 확인·PC 진행</span>
          </div>
        </div>
      </Win>
      <Cursor from={[660, 318]} to={[506, 230]} start={2.8} end={4} />
      <Bubble from={4.8}>문항 4개, 글자 수까지 나왔어요</Bubble>
      <Mascot
        className={cn(styles.mascotSmall, styles.late)}
        poses={[
          ["read", 0],
          ["note", 4.8],
        ]}
      />
    </>
  );
}

function RecommendScene() {
  const rows = [
    ["한별전자", "SW개발 신입", "서버 개발 · 데이터 조회 일치", "조건 4개 일치", "91점"],
    ["누봄소프트", "백엔드 개발", "웹 개발 일치", "조건 3개 일치", "84점"],
    ["새온금융", "디지털 직무", "데이터 조회 일치", "조건 3개 일치", "72점"],
  ];
  return (
    <>
      <Caption
        eyebrow="핵심 흐름 2 / 4"
        title={"한 문장이면\n맞춤 추천"}
        desc={"문장에서 조건을 읽고, 내 경험과 기술에 맞는\n순서로 공고를 보여 줍니다."}
        step={2}
      />
      <Win menu="맞춤 추천">
        <Head title="맞춤 공고 추천" sub="원하는 공고를 문장으로 적어 보세요" />
        <span className={cn(styles.btn, styles.topRight)}>AI 정밀 추천</span>
        <div className={styles.search}>
          <span className={styles.type} style={typed(0.5, 2.2)}>
            가람시에서 백엔드 신입, 데이터 다루는 일
          </span>
        </div>
        <div className={styles.chips}>
          {["직무 백엔드", "신입", "지역 가람시", "키워드 데이터"].map((chip, i) => (
            <span
              key={chip}
              className={cn(i === 3 ? styles.amber : styles.teal, styles.in)}
              style={at(2.35 + i * 0.2)}
            >
              {chip}
            </span>
          ))}
        </div>
        <ul className={styles.matches}>
          {rows.map(([company, role, skill, cond, score], i) => (
            <li key={company} className={styles.in} style={at(3.3 + i * 0.25)}>
              <p>
                <b>{company}</b> · {role}
              </p>
              <span className={styles.tealText}>{skill}</span>
              <span className={styles.blueText}>{cond}</span>
              <em className={styles.in} style={at(5.4 + i * 0.1)}>
                {score}
              </em>
              {i === 0 && (
                <small className={cn(styles.reason, styles.in)} style={at(6.1)}>
                  추천 이유: 데이터 처리와 서버 개발 경험이 우대 조건과 맞아요 ·{" "}
                  <span className={styles.tealText}>“대용량 데이터 처리 경험 우대”</span>
                </small>
              )}
            </li>
          ))}
        </ul>
      </Win>
      <Cursor from={[760, 250]} to={[836, 120]} start={4.4} end={5.9} />
      <Bubble from={6.2}>근거까지 같이 보여 드려요</Bubble>
      <Mascot
        className={styles.mascotSmall}
        poses={[
          ["read", 0],
          ["done", 6.2],
        ]}
      />
    </>
  );
}

function DraftScene() {
  const lines = [
    "대학 시절 동아리 서버가 시험 기간마다 멈추는 문제를 맡아, 접속 기록을",
    "직접 분석해 원인을 찾았습니다. 캐시를 도입하고 배포 과정을 자동화해",
    null,
    "책임지는 개발자가 되고 싶다는 목표가 생겼습니다. 한별전자에서 이",
    "태도로 서비스의 안정성을 높이겠습니다.",
  ];
  const counts: [string, number][] = [
    ["0", 0],
    ["114", 2],
    ["182", 2.4],
    ["410", 3.3],
    ["638", 4.3],
    ["820", 5.1],
  ];
  return (
    <>
      <Caption
        eyebrow="핵심 흐름 3 / 4"
        title={"AI가 쓰는\n자소서 초안"}
        desc={"저장한 경험을 골라 초안을 쓰고, 첨삭으로\n고칠 곳을 짚어 줍니다."}
        step={3}
      />
      <Win menu="자소서">
        <p className={styles.pTitle}>자소서 · 지원 동기</p>
        <p className={styles.pSub}>
          한별전자 · SW개발 신입
          <span className={styles.count}>
            {counts.map(([count, from], i) => {
              const until = counts[i + 1]?.[1];
              return (
                <b
                  key={count}
                  className={until ? styles.swap : styles.swapIn}
                  style={{ "--d": `${from}s`, "--o": `${until ?? 0}s` } as Vars}
                >
                  {count} / 1,000자
                </b>
              );
            })}
          </span>
        </p>
        <p className={styles.check}>
          <i className={styles.box}>
            <i className={styles.swapIn} style={at(1)} />
          </i>
          실제 지원 페이지에서 문항·글자 수 확인
        </p>
        <div className={styles.buttons}>
          <span className={styles.btn}>AI 초안</span>
          <span className={styles.btnLine}>AI 첨삭</span>
        </div>
        <div className={styles.essay}>
          {lines.map((line, i) => (
            <p key={i}>
              <span className={styles.type} style={typed(1.8 + i * 0.66, 0.66)}>
                {line ?? (
                  <>
                    응답 시간을{" "}
                    <mark className={styles.hl} style={at(5.9)}>
                      크게 줄였고
                    </mark>
                    , 이 경험으로 사용자가 체감하는 품질을 끝까지
                  </>
                )}
              </span>
            </p>
          ))}
        </div>
        <div className={cn(styles.used, styles.in)} style={at(5.2)}>
          <b>사용한 경험</b>
          <p>
            <span className={styles.teal}>동아리 서버 개선</span>
            <span className={styles.teal}>데이터 분석 인턴</span>
          </p>
          <b>맞춘 공고 요구사항</b>
          <p>
            <span className={styles.teal}>문제 해결</span>
            <span className={styles.teal}>서비스 안정성</span>
          </p>
        </div>
      </Win>
      <Cursor from={[560, 250]} to={[460, 154]} start={0.4} end={1.2} />
      <Cursor from={[460, 154]} to={[480, 180]} start={1.2} end={2.2} />
      <Bubble from={1.7} to={5.2}>
        경험을 골라 초안 쓰는 중
      </Bubble>
      <Bubble from={6.7}>한 곳만 고쳐 볼까요?</Bubble>
      <p className={cn(styles.advice, styles.in)} style={at(6.7)}>
        AI 첨삭: “크게 줄였고”는 수치로 쓰면 더 설득력 있어요
        <br />
        <span>예: 응답 시간 3초 → 0.4초</span>
      </p>
      <Mascot
        className={styles.mascotSmall}
        poses={[
          ["read", 0],
          ["write", 1.7],
          ["ask", 6.4],
        ]}
      />
    </>
  );
}

function ApplyScene() {
  return (
    <>
      <Caption
        eyebrow="핵심 흐름 4 / 4"
        title={"지원서 칸은\nPC 앱이 채워요"}
        desc={
          "회사 지원서에 입력하고 임시 저장까지 해 드려요.\n마지막 제출은 직접 확인하고 하면 돼요."
        }
        step={4}
      />
      <Win menu="지원서 입력">
        <Head title="한별전자 지원서 입력" sub="승인한 자료를 PC 앱이 회사 지원서에 채우는 중">
          <span className={styles.beta}>베타</span>
        </Head>
        <ul className={styles.fields}>
          <Field
            label="이름"
            value="예시 지원자"
            start={0.9}
            duration={0.4}
            status={<Ok start={1.4} />}
          />
          <Field
            label="학력"
            value="가람대학교 컴퓨터공학과"
            start={1.6}
            duration={0.7}
            status={<Ok start={2.4} />}
          />
          <Field
            label="자격증"
            value="정보처리기사 (2025.06)"
            start={2.5}
            duration={0.7}
            status={<Ok start={3.3} />}
          />
          <Field
            label="지원 동기"
            value="대학 시절 동아리 서버가 시험 기간마다…"
            start={3.4}
            duration={1}
            status={<Ok start={4.5} />}
          />
          <li className={styles.field}>
            <b>희망 근무지</b>
            <span className={styles.input}>
              <i className={cn(styles.needRing, styles.inout)} style={span(4.7, 7)} />
              <span className={styles.swapIn} style={at(7)}>
                가람시
              </span>
            </span>
            <em className={cn(styles.need, styles.inout)} style={span(4.7, 7)}>
              선택 필요
            </em>
            <Ok start={7.1} />
          </li>
        </ul>
      </Win>
      <Bubble from={0.4} to={4.6}>
        지원서 채우는 중
      </Bubble>
      <Bubble from={4.8} to={7}>
        희망 근무지를 골라 주세요
      </Bubble>
      <Cursor from={[592, 414]} to={[546, 386]} start={5.6} end={7.6} slow />
      <Bubble from={7.1}>임시 저장까지 끝났어요</Bubble>
      <p className={cn(styles.toast, styles.in)} style={at(7.8)}>
        임시 저장 완료 · 확인하고 제출하면 돼요
      </p>
      <Mascot
        className={styles.mascotSmall}
        poses={[
          ["write", 0],
          ["ask", 4.7],
          ["saved", 7.1],
        ]}
      />
    </>
  );
}

const EVENTS: Record<number, [string, string, boolean?]> = {
  3: ["start", "시작 누봄소프트"],
  5: ["end", "마감 바람물산"],
  8: ["start", "시작 한별전자", true],
  12: ["end", "마감 초담바이오"],
  14: ["start", "시작 새온금융"],
  18: ["end", "마감 누봄소프트"],
  20: ["end", "마감 한별전자", true],
  21: ["start", "시작 하온항공"],
  25: ["end", "마감 새온금융"],
  27: ["start", "시작 바람물산"],
};

function CalendarScene() {
  return (
    <>
      <Caption
        eyebrow="채용 일정"
        title={"마감은\n채용달력에서"}
        desc={"시작과 마감을 한눈에 보고, 관심 공고만 골라\n봅니다."}
      />
      <Win menu="채용달력">
        <p className={styles.pTitle}>
          11월 채용달력
          <span className={styles.teal}>채용형태: 신입</span>
          <span className={styles.teal}>직무: 개발</span>
          <span className={styles.amber}>
            관심 공고만
            <i className={cn(styles.ring, styles.swapIn)} style={at(2.8)} />
          </span>
        </p>
        <ul className={styles.calendar}>
          {["일", "월", "화", "수", "목", "금", "토"].map((day) => (
            <li key={day} className={styles.dow}>
              {day}
            </li>
          ))}
          {Array.from({ length: 30 }, (_, i) => i + 1).map((date) => {
            const event = EVENTS[date];
            return (
              <li key={date}>
                {date}
                {event && (
                  <span className={cn(styles.evWrap, styles.in)} style={at(0.5)}>
                    <span
                      className={cn(
                        event[0] === "start" ? styles.evStart : styles.evEnd,
                        !event[2] && styles.dim,
                      )}
                      style={at(2.8)}
                    >
                      {event[1]}
                      {event[2] && " ★"}
                    </span>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <div className={cn(styles.popover, styles.in)} style={at(4)}>
          <b>한별전자 · SW개발 신입</b>
          <p>마감 11월 20일 · 자소서 문항 4개</p>
          <span>문항·요강·기업 정보 보기</span>
        </div>
      </Win>
      <Cursor from={[760, 220]} to={[694, 122]} start={1.5} end={3.8} />
      <Bubble from={3.3}>관심 공고만 모아 봤어요</Bubble>
      <Mascot
        className={styles.mascotSmall}
        poses={[
          ["read", 0],
          ["done", 3.3],
        ]}
      />
    </>
  );
}

function ExperienceScene() {
  return (
    <>
      <Caption
        eyebrow="경험 기록"
        title={"경험은\n한 번만 정리"}
        desc={"역할·한 일·결과로 정리한 경험이 초안과\n추천에 쓰입니다."}
      />
      <Win menu="내 경험">
        <Head title="경험 정리" sub="안내에 따라 한 번만 적어 두세요" />
        <ul className={styles.fields}>
          <Field wide label="경험 이름" value="동아리 서버 개선" start={0.9} duration={0.6} />
          <Field wide label="역할" value="백엔드 담당" start={1.6} duration={0.5} />
          <Field
            wide
            label="한 일"
            value="접속 기록 분석, 캐시 도입, 배포 자동화"
            start={2.2}
            duration={0.8}
          />
          <Field wide label="결과" value="응답 시간 3초 → 0.4초" start={3.3} duration={0.6} />
          <Field
            wide
            revealByPhrase
            label="기술"
            value="서버 개발 · 캐시 · 웹 서버"
            start={3.8}
            duration={0.6}
          />
        </ul>
        <div className={styles.buttons}>
          <span className={styles.btn}>저장</span>
          <span className={cn(styles.saved, styles.in)} style={at(5.7)}>
            저장됨 · AI 초안과 추천에 쓰여요
          </span>
        </div>
      </Win>
      <Cursor from={[560, 400]} to={[478, 350]} start={4.6} end={6} />
      <Bubble from={5.9}>다음 초안부터 바로 쓸게요</Bubble>
      <Mascot
        className={styles.mascotSmall}
        poses={[
          ["write", 0],
          ["done", 5.6],
        ]}
      />
    </>
  );
}

function FilesScene() {
  const tabs = ["전체", "자격증", "어학", "사진", "수상", "포트폴리오", "경력기술서", "증명서"];
  const rows = [
    ["PDF", "정보처리기사 자격증.pdf", "자격증", "2025.06"],
    ["PDF", "토익 성적표.pdf", "어학", "2025.03"],
    ["JPG", "증명사진.jpg", "사진", "2025.09"],
    ["PDF", "해커톤 대상 상장.pdf", "수상", "2025.05"],
  ];
  return (
    <>
      <Caption
        eyebrow="지원 서류"
        title={"서류는\n자료 보관함에"}
        desc={"자격증·성적표·사진을 모아 두고, 파일을 바꿔도\n이전 버전이 남아요."}
      />
      <Win menu="자료 보관함">
        <Head title="자료 보관함" sub="지원에 쓰는 서류를 한곳에 · PDF·JPG·PNG, 파일당 10MB" />
        <p className={styles.tabs}>
          {tabs.map((tab, i) => (
            <span key={tab} className={cn(i === 0 && styles.tabOn)}>
              {tab}
            </span>
          ))}
        </p>
        <ul className={styles.files}>
          {rows.map(([type, name, kind, date], i) => (
            <li key={name} className={styles.in} style={at(0.6 + i * 0.25)}>
              {i === 0 && <i className={cn(styles.hover, styles.inout)} style={span(3.3, 4)} />}
              <span className={type === "PDF" ? styles.pdf : styles.jpg}>{type}</span>
              <b>{name}</b>
              <em>{kind}</em>
              <small>{date}</small>
              {i === 0 && (
                <em className={cn(styles.version, styles.in)} style={at(3.7)}>
                  버전 2
                </em>
              )}
            </li>
          ))}
        </ul>
      </Win>
      <Cursor from={[760, 300]} to={[838, 216]} start={2.6} end={4.1} />
      <Bubble from={3.9}>이전 파일도 남겨 뒀어요</Bubble>
      <p className={cn(styles.toast, styles.in)} style={at(4)}>
        정보처리기사 자격증.pdf 새 파일로 바꿈 · 이전 버전 보관
      </p>
      <Mascot
        className={styles.mascotSmall}
        poses={[
          ["read", 0],
          ["saved", 3.9],
        ]}
      />
    </>
  );
}

function QuestionScene() {
  const questions = [
    ["지원 동기와 입사 후 포부", "1,000자"],
    ["직무 관련 경험", "1,000자"],
    ["협업하며 문제를 해결한 경험", "800자"],
  ];
  return (
    <>
      <Caption
        eyebrow="지원 문항"
        title={"실제 지원 문항을\n미리 확인"}
        desc={"연결한 PC 앱이 지원 페이지를 읽어 문항과\n글자 수를 가져옵니다."}
      />
      <Win menu="PC 문항 확인">
        <Head title="문항 확인" sub="PC 앱이 실제 지원 페이지를 열어 문항을 읽어 옵니다" />
        <div className={styles.device}>
          <p>
            <i />
            <b>내 노트북</b> 연결됨 · 한별 채용 포털 로그인 보관
          </p>
          <span className={styles.btn}>문항 확인</span>
        </div>
        <p className={styles.status}>
          <span className={styles.inout} style={span(0.3, 1.4)}>
            지원 페이지 여는 중…
          </span>
          <span className={styles.inout} style={span(1.5, 3.3)}>
            문항 읽는 중…
          </span>
          <span className={styles.in} style={at(3.4)}>
            문항 3개를 확인했어요
          </span>
        </p>
        <i className={styles.progress} />
        <p className={cn(styles.label, styles.in)} style={at(3.5)}>
          한별 채용 포털 · SW개발 직군 문항
        </p>
        <ol className={styles.questions}>
          {questions.map(([label, limit], i) => (
            <li key={label} className={styles.in} style={at(3.6 + i * 0.2)}>
              <span>{i + 1}</span>
              <b>{label}</b>
              <em>{limit}</em>
            </li>
          ))}
        </ol>
      </Win>
      <Cursor from={[770, 250]} to={[846, 178]} start={0} end={1.6} />
      <Bubble from={0.4} to={3.4}>
        PC 앱이 문항 읽는 중
      </Bubble>
      <Bubble from={3.6}>실제 문항을 가져왔어요</Bubble>
      <Mascot
        className={styles.mascotSmall}
        poses={[
          ["read", 0],
          ["note", 3.6],
        ]}
      />
    </>
  );
}

function CompanyScene() {
  return (
    <>
      <Caption
        eyebrow="기업 정보"
        title={"궁금한 기업은\n검색 한 번으로"}
        desc={"기업 기본 정보와 진행 중인 공고를 함께\n봅니다."}
      />
      <Win menu="기업 찾기">
        <Head title="기업 찾기" sub="기업 이름으로 검색" />
        <div className={styles.search}>
          <Search aria-hidden />
          <span className={styles.typeW} style={{ ...typed(0.6, 0.8), "--w": "36px" } as Vars}>
            한별전자
          </span>
        </div>
        <div className={cn(styles.company, styles.in)} style={at(1.9)}>
          <div>
            <b>한별전자</b>
            <p>
              <small>업종</small> 전자부품 제조
            </p>
            <p>
              <small>대표</small> 예시 대표
            </p>
            <p>
              <small>주소</small> 가람시 새봄구
            </p>
            <p>
              <small>직원 수</small> 4,200명
            </p>
          </div>
          <div>
            <b className={styles.small}>진행 중인 공고 2</b>
            <p className={cn(styles.open, styles.in)} style={at(2.3)}>
              SW개발 신입 <em>D-8</em>
            </p>
            <p className={cn(styles.open, styles.in)} style={at(2.6)}>
              데이터 엔지니어 <em>D-15</em>
            </p>
          </div>
        </div>
      </Win>
      <Bubble from={2.4}>진행 중인 공고도 함께 볼 수 있어요</Bubble>
      <Mascot
        className={styles.mascotSmall}
        poses={[
          ["read", 0],
          ["done", 2.4],
        ]}
      />
    </>
  );
}

function Outro() {
  return (
    <>
      <Mascot
        className={cn(styles.mascotOutro, styles.late)}
        poses={[
          ["saved", 0],
          ["done", 1],
          ["read", 1.7],
        ]}
      />
      <Image
        src="/brand/jobis-logo.png"
        alt=""
        width={109}
        height={33}
        className={cn(styles.logoOutro, styles.in)}
        style={at(0.6)}
      />
      <p className={cn(styles.outroLine, styles.in)} style={at(1.2)}>
        모아 둔 이야기로, 다음 지원서를 채우다
      </p>
      <p className={cn(styles.outroSub, styles.in)} style={at(1.8)}>
        공고 수집부터 추천, 자소서, 지원서 입력까지 한 번에
      </p>
    </>
  );
}

/** 영상과 같은 순서. 길이(초)도 영상과 같되, 도입만 기다리는 시간을 줄였다(영상 11초 → 7.2초). 합계 91.2초. */
const SCENES: { Scene: () => React.ReactNode; seconds: number }[] = [
  { Scene: Intro, seconds: 7.2 },
  { Scene: LogoScene, seconds: 7 },
  { Scene: JobsScene, seconds: 8.3 },
  { Scene: RecommendScene, seconds: 7.7 },
  { Scene: DraftScene, seconds: 8.6 },
  { Scene: ApplyScene, seconds: 10.4 },
  { Scene: CalendarScene, seconds: 6.2 },
  { Scene: ExperienceScene, seconds: 7.9 },
  { Scene: FilesScene, seconds: 7.2 },
  { Scene: QuestionScene, seconds: 6 },
  { Scene: CompanyScene, seconds: 6.2 },
  { Scene: Outro, seconds: 8.5 },
];

/** 장면이 시작되는 시각(초). 마지막 값은 한 바퀴의 길이다. */
const SCENE_STARTS = SCENES.reduce<number[]>(
  (starts, scene) => [...starts, starts[starts.length - 1] + scene.seconds],
  [0],
);

const STAGE_WIDTH = 960;
const STAGE_HEIGHT = 540;

const MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const prefersStill = () => window.matchMedia(MOTION_QUERY).matches;
function subscribeMotion(notify: () => void) {
  const query = window.matchMedia(MOTION_QUERY);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

type PromoFilmProps = {
  /** 장면 확인용: 지정한 장면을 그 시각(초)에서 멈춘 채로 보여 준다. */
  freeze?: { scene: number; at: number };
};

/** 영상 비율(16:9) 그대로 화면에 맞춰 장면을 차례로 재생한다. */
export function PromoFilm({ freeze }: PromoFilmProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const loopStart = useRef<number | null>(null);
  // 같은 장면을 다시 눌러도 처음부터 재생되게 건너뛴 횟수를 장면 key에 넣는다.
  const [run, setRun] = useState(0);
  const jump = useCallback((scene: number) => {
    loopStart.current = null;
    setIndex(scene);
    setRun((count) => count + 1);
  }, []);
  const still = useSyncExternalStore(subscribeMotion, prefersStill, () => false);

  // 무대를 틀 크기에 맞춰 키운다(영상처럼 잘리지 않게).
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const fit = () => {
      const scale = Math.min(frame.clientWidth / STAGE_WIDTH, frame.clientHeight / STAGE_HEIGHT);
      if (scale > 0) frame.style.setProperty("--s", String(scale));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    // 움직임 줄이기를 켠 사용자에게는 마무리 장면만 멈춘 채로 보여 준다.
    if (still || freeze) return;
    // 장면마다 따로 재면 늦어짐이 쌓이므로, 첫 장면이 시작된 시각을 기준으로 다음 전환 시각을 계산한다.
    const now = performance.now();
    if (index === 0 || loopStart.current === null)
      loopStart.current = now - SCENE_STARTS[index] * 1000;
    const due = loopStart.current + SCENE_STARTS[index + 1] * 1000;
    const timer = setTimeout(() => setIndex((index + 1) % SCENES.length), Math.max(0, due - now));
    return () => clearTimeout(timer);
  }, [index, run, still, freeze]);

  const shown = freeze ? freeze.scene : still ? SCENES.length - 1 : index;
  const { Scene } = SCENES[shown];

  return (
    <div ref={frameRef} className={styles.film} aria-hidden>
      <div
        className={styles.stage}
        style={freeze ? ({ "--seek": `${freeze.at}s`, "--play": "paused" } as Vars) : undefined}
      >
        <div
          key={still ? "still" : `${shown}-${run}`}
          className={cn(styles.scene, shown > 0 && styles.sceneRaised)}
        >
          <JumpContext.Provider value={jump}>
            <Scene />
          </JumpContext.Provider>
        </div>
      </div>
    </div>
  );
}
