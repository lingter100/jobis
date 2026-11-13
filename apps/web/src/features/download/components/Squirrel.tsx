import { useId } from "react";
import { cn } from "@/lib/utils";
import styles from "./Squirrel.module.css";

/** read: 기본, write: 채우는 중, ask: 확인 필요, note: 알림, done: 끝남 */
export type SquirrelMood = "read" | "write" | "ask" | "note" | "done";

const SILHOUETTE =
  "M108,176 C120,150 140,110 162,108 C180,106 192,128 202,150 L220,151 C230,130 242,106 257,107 C274,109 290,150 298,176 C320,198 336,225 334,256 C332,282 315,298 296,306 C305,330 315,370 310,400 C306,425 290,442 266,442 C246,442 236,428 222,426 L205,426 C192,428 182,442 162,442 C140,442 124,430 122,410 C116,380 110,340 116,312 C90,300 66,278 64,250 C62,220 84,192 108,176 Z";

/**
 * Jobis 마스코트(도토리 다람쥐). 디자인 시안의 한 장짜리 벡터 그림을 그대로 옮겼다.
 * 꼬리·몸·눈·입·연필 든 손·도토리 키링이 기분(mood)에 따라 따로 움직인다.
 */
export function Squirrel({
  mood = "read",
  className,
}: {
  mood?: SquirrelMood;
  className?: string;
}) {
  const id = useId();
  const tint = `${id}-tint`;
  const sil = `${id}-sil`;
  const happy = mood === "done";
  const round = mood === "ask" || mood === "note";
  return (
    <svg
      viewBox="30 60 400 420"
      xmlns="http://www.w3.org/2000/svg"
      className={cn(styles.squirrel, styles[mood], className)}
      aria-hidden
    >
      <defs>
        <linearGradient id={tint} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a6e3d8" />
          <stop offset=".5" stopColor="#bfece3" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={sil}>
          <path d={SILHOUETTE} />
        </clipPath>
      </defs>
      <g
        className={styles.all}
        fill="none"
        stroke="#3b4268"
        strokeWidth="11"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g className={styles.tail}>
          <ellipse cx="342" cy="300" rx="72" ry="100" fill="#a3e2d4" />
          <path d="M340,292 C352,300 354,322 344,334" strokeWidth="9" />
        </g>
        <g className={styles.breathe}>
          <path d={SILHOUETTE} fill="#ffffff" stroke="none" />
          <g clipPath={`url(#${sil})`} stroke="none">
            <rect x="40" y="90" width="320" height="105" fill={`url(#${tint})`} />
            <path d="M110,390 C160,370 260,372 320,392 L320,450 L110,450Z" fill="#dff3ee" />
          </g>
          <path d={SILHOUETTE} />
        </g>
        <g className={styles.breathe} stroke="#5fcfbd" strokeWidth="7">
          <path d="M184,180 L186,197" />
          <path d="M211,178 L211,198" />
          <path d="M237,180 L236,197" />
        </g>
        <g className={styles.breathe}>
          {happy ? (
            <g strokeWidth="6">
              <path d="M166,250 C170,240 182,240 186,250" />
              <path d="M237,250 C241,240 253,240 257,250" />
            </g>
          ) : (
            <g className={styles.eyes} fill="#3b4268" stroke="none">
              <circle cx="176" cy="246" r="9" />
              <circle cx="247" cy="246" r="9" />
            </g>
          )}
          {happy ? (
            <path d="M204,251 C208,259 218,259 222,251" strokeWidth="5" />
          ) : round ? (
            <ellipse cx="213" cy="256" rx="5" ry="6" fill="#f3b48c" strokeWidth="4" />
          ) : (
            <path d="M208,254 L218,254" strokeWidth="7" />
          )}
        </g>
        <g transform="rotate(14 108 378)">
          <path
            d="M70,340 L150,344 C158,345 162,350 160,358 L156,410 C155,418 150,421 142,420 L70,416 C62,415 58,410 59,402 L62,348 C63,342 66,340 70,340Z"
            fill="#1f8fb8"
          />
          <path d="M140,346 L136,418" strokeWidth="7" />
          <path d="M82,395 L122,397" strokeWidth="6" />
          <circle cx="96" cy="373" r="6" fill="#fff" strokeWidth="4" />
        </g>
        <g>
          <path
            d="M180,284 L254,284 L278,306 L278,394 C278,398 275,400 271,400 L180,400 C176,400 173,398 173,394 L173,290 C173,286 176,284 180,284Z"
            fill="#fbfaf6"
          />
          <path d="M254,286 L254,306 L276,306" strokeWidth="6" fill="#d9efe9" />
          <path d="M200,312 L240,312 M200,328 L246,328 M200,344 L232,344" strokeWidth="6" />
        </g>
        <circle cx="168" cy="358" r="18" fill="#ffffff" />
        <g className={styles.arm}>
          <g transform="translate(286 352) rotate(-45) scale(1.2)">
            <path d="M-10,-7 L48,-7 L48,7 L-10,7 Z" fill="#1f8fb8" />
            <path d="M-4,-1 L42,-1" stroke="#8fe0d2" strokeWidth="4" />
            <path d="M48,-7 L60,-7 C64,-7 66,-4 66,0 C66,4 64,7 60,7 L48,7 Z" fill="#f2b48a" />
            <path d="M-10,-7 L-26,0 L-10,7 Z" fill="#f6dcbc" />
            <path d="M-20,-3 L-26,0 L-20,3 Z" fill="#3b4268" stroke="none" />
          </g>
          <g className={styles.acorn}>
            <circle cx="342" cy="300" r="6" strokeWidth="4" fill="#ffffff" />
            <path d="M342,306 L342,318" strokeWidth="4" />
            <ellipse cx="342" cy="342" rx="14" ry="16" fill="#c8874f" strokeWidth="5" />
            <path d="M325,333 C325,317 359,317 359,333 Z" fill="#7a4a2a" strokeWidth="5" />
          </g>
          <circle cx="284" cy="357" r="18" fill="#ffffff" />
        </g>
      </g>
    </svg>
  );
}
