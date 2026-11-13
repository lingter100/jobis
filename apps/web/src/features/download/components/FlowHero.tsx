import { DownloadButton } from "./DownloadButton";
import { PromoFilm } from "./PromoFilm";
import styles from "./FlowHero.module.css";

/**
 * 다운로드 페이지 첫 화면.
 * 소개 영상을 코드로 옮긴 화면(PromoFilm)을 영상 비율 그대로 가리는 것 없이 재생하고,
 * 영상의 빈 아래쪽 가운데에 다운로드 버튼을 둔다.
 */
export function FlowHero() {
  return (
    <section className={styles.hero} aria-labelledby="download-heading">
      <h1 id="download-heading" className="sr-only">
        Jobis PC 앱 다운로드
      </h1>
      <div className={styles.screen}>
        <PromoFilm />
      </div>
      <DownloadButton className={styles.cta} />
    </section>
  );
}
