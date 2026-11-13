import { ArrowDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { DownloadButton } from "./DownloadButton";
import styles from "./CollageHero.module.css";

/**
 * 찢어진 종이 가장자리 clip-path. 서버·클라이언트 결과가 같아야 하므로
 * Math.random 대신 시드 고정 난수를 쓴다.
 */
export function tornEdge(seed: number, depth: number) {
  let s = seed;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  const jag = () => (rand() * depth).toFixed(1);
  const pts: string[] = [];
  for (let i = 0; i <= 26; i++) pts.push(`${((i / 26) * 100).toFixed(1)}% ${jag()}%`);
  for (let i = 0; i <= 10; i++) pts.push(`${(100 - Number(jag()) / 2).toFixed(1)}% ${i * 10}%`);
  for (let i = 26; i >= 0; i--)
    pts.push(`${((i / 26) * 100).toFixed(1)}% ${(100 - Number(jag())).toFixed(1)}%`);
  for (let i = 10; i >= 0; i--) pts.push(`${(Number(jag()) / 2).toFixed(1)}% ${i * 10}%`);
  return `polygon(${pts.join(",")})`;
}

const NAVY_EDGE = tornEdge(11, 3.8);
const LINED_EDGE = tornEdge(23, 2.9);
const PHOTO_EDGE = tornEdge(37, 2.4);

function Check() {
  return (
    <svg className={styles.check} viewBox="0 0 24 24" aria-hidden>
      <path
        d="m5 12.5 4.5 4.5L19 7"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 자소서 창 안의 문항 줄. 실제 데이터가 아닌 설명용 예시다. */
const SAMPLE_QUESTIONS = [
  { state: "done", label: "지원 동기", meta: "첨삭 완료" },
  { state: "done", label: "직무 역량", meta: "초안 완료" },
  { state: "warn", label: "협업 경험", meta: "1,020 / 1,000자" },
  { state: "run", label: "입사 후 포부", meta: "경험 고르는 중" },
  { state: "run", label: "성장 과정", meta: "초안 쓰는 중" },
] as const;

/** 아래 띠에 보여 줄 준비 순서 */
const STEPS = ["공고 찾기", "자소서 초안", "첨삭", "지원 문항 확인"];

/** 다운로드 페이지 첫 화면(서류 콜라주 시안). 취업 준비 책상 위 재료 위에 차분한 Jobis 창을 올린다. */
export function CollageHero() {
  return (
    <section className={styles.hero} aria-labelledby="download-heading">
      <div className={styles.grain} aria-hidden />
      <div
        className={cn(
          "mx-auto w-full max-w-[calc(var(--container-page)+3rem)] px-4 md:px-6",
          styles.inner,
        )}
      >
        <div className={styles.copy}>
          <h1 id="download-heading" className={styles.title}>
            공고 찾기부터 자소서까지,
            <br />
            지원 준비는 <span className={styles.mark}>Jobis</span>에서.
          </h1>
          <p className={styles.lead}>
            Jobis PC 앱으로 맞는 공고를 고르고, 써 둔 경험으로 자소서 초안과 첨삭을 받아 보세요.
          </p>
          <div className={styles.cta}>
            <DownloadButton />
            <a href="#features" className={styles.btn}>
              기능 살펴보기
              <ArrowDown aria-hidden className="size-4" />
            </a>
          </div>
          <div className={styles.steps}>
            <p>이렇게 준비해요</p>
            <ol>
              {STEPS.map((step, i) => (
                <li key={step}>
                  <span>{String(i + 1).padStart(2, "0")}</span>
                  {step}
                </li>
              ))}
            </ol>
          </div>
        </div>

        <div className={styles.stage} aria-hidden>
          <div className={cn(styles.pc, styles.navy)} style={{ clipPath: NAVY_EDGE }} />
          <div className={cn(styles.pc, styles.lined)} style={{ clipPath: LINED_EDGE }}>
            <span>자기소개서_최종_진짜최종.hwp</span>
          </div>
          <div className={cn(styles.pc, styles.dots)} />
          <div className={cn(styles.pc, styles.note)}>
            <b>마감 D-2</b>
            <span>관심 공고 3개</span>
          </div>
          <div className={cn(styles.pc, styles.stamp)}>
            <span>확인</span>
          </div>
          <div className={cn(styles.pc, styles.photo)} style={{ clipPath: PHOTO_EDGE }}>
            <i />
          </div>

          <div className={styles.win}>
            <div className={styles.wbar}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/jobis-icon.png" alt="" />
              <span>Jobis</span>
              <span className={styles.wc}>
                <i>–</i>
                <i>□</i>
                <i>×</i>
              </span>
            </div>
            <div className={styles.wb}>
              <div className={styles.wt}>
                <p>하반기 공채 자소서</p>
                <span className={styles.pill}>AI 첨삭</span>
              </div>
              <div className={styles.prog}>
                <i />
              </div>
              {SAMPLE_QUESTIONS.map((q, i) => (
                <div key={q.label} className={cn(styles.qr, styles[q.state])}>
                  <span className={styles.badge}>
                    {q.state === "done" ? <Check /> : q.state === "warn" ? "!" : i + 1}
                  </span>
                  <b>{q.label}</b>
                  <small>{q.meta}</small>
                </div>
              ))}
            </div>
          </div>
          <svg className={styles.clip} viewBox="0 0 24 64">
            <path
              d="M9 18V48a3 3 0 0 0 6 0V10a6 6 0 0 0-12 0V52a9 9 0 0 0 18 0V16"
              fill="none"
              stroke="#8b8f9c"
              strokeWidth={2.4}
              strokeLinecap="round"
            />
          </svg>
        </div>
      </div>
    </section>
  );
}
