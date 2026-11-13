import Image from "next/image";
import { CalendarSearch, FileCheck2, PenLine } from "lucide-react";
import { DesktopHomeRedirect } from "./DesktopHomeRedirect";
import { DownloadButton } from "./DownloadButton";
import { FlowHero } from "./FlowHero";
import { Reveal } from "./Reveal";
import { SectionPager } from "./SectionPager";
import styles from "./DownloadLanding.module.css";

const FEATURES = [
  {
    icon: CalendarSearch,
    title: "공고를 한곳에서",
    body: "여러 채용 사이트에서 모은 공고를 직무·마감일로 골라 보고, 관심 공고는 달력에 모아 둬요.",
  },
  {
    icon: PenLine,
    title: "경험으로 쓰는 자소서",
    body: "등록해 둔 경험을 골라 문항별 자소서 초안을 만들고, AI 첨삭으로 문장을 다듬어요.",
  },
  {
    icon: FileCheck2,
    title: "실제 지원 문항 확인",
    body: "PC 앱이 지원 페이지를 열어 문항과 글자 수를 미리 확인해요. 쓰기 전에 무엇을 써야 할지 알 수 있어요.",
  },
];

const INSTALL_STEPS = [
  { title: "파일 받기", body: "Windows 64비트용 Jobis 파일을 내려받아요." },
  { title: "실행하기", body: "내려받은 파일을 열면 Jobis 앱이 시작돼요." },
  { title: "로그인하기", body: "같은 계정으로 로그인하면 공고·경험·자소서를 그대로 이어서 써요." },
];

/** PC 앱 다운로드 전용 첫 화면 */
export function DownloadLanding() {
  return (
    <div className={styles.page}>
      <DesktopHomeRedirect />
      <SectionPager />
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Image src="/brand/jobis-logo.png" alt="Jobis" width={109} height={33} priority />
          <nav aria-label="페이지 안 이동" className={styles.nav}>
            <a href="#features">기능</a>
            <a href="#install">설치 방법</a>
          </nav>
          <DownloadButton size="md" showMeta={false} className={styles.headerCta} />
        </div>
      </header>

      <main>
        <FlowHero />

        <section id="features" className={styles.section} aria-labelledby="features-heading">
          <div className={styles.sectionInner}>
            <Reveal>
              <p className={styles.eyebrow}>앱 하나로</p>
              <h2 id="features-heading" className={styles.h2}>
                지원 준비에 필요한 일을
                <br />
                차례대로 이어서 해요.
              </h2>
            </Reveal>
            <ul className={styles.features}>
              {FEATURES.map(({ icon: Icon, title, body }, i) => (
                <Reveal as="li" order={i} key={title} className={styles.feature}>
                  <span className={styles.featureIcon}>
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </Reveal>
              ))}
            </ul>
          </div>
        </section>

        <section
          id="install"
          className={`${styles.section} ${styles.install}`}
          aria-labelledby="install-heading"
        >
          <div className={styles.sectionInner}>
            <Reveal>
              <p className={styles.eyebrow}>설치 방법</p>
              <h2 id="install-heading" className={styles.h2}>
                세 단계면 시작할 수 있어요.
              </h2>
            </Reveal>
            <ol className={styles.steps}>
              {INSTALL_STEPS.map((step, i) => (
                <Reveal as="li" order={i} key={step.title} className={styles.step}>
                  <span className={styles.stepNum}>{i + 1}</span>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </Reveal>
              ))}
            </ol>
          </div>
        </section>

        <section className={styles.band} aria-labelledby="band-heading">
          <div className={styles.bandInner}>
            <Reveal>
              <h2 id="band-heading" className={styles.bandTitle}>
                지원 준비, 이제 PC 앱에서.
              </h2>
              <p className={styles.bandLead}>
                지금은 시험 버전이에요. 새 버전이 나오면 이 페이지에서 바로 받을 수 있어요.
              </p>
              <DownloadButton tone="dark" className={styles.bandCta} />
            </Reveal>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <p>© Jobis</p>
      </footer>
    </div>
  );
}
