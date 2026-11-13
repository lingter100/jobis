import { Download } from "lucide-react";
import { cn } from "@/lib/utils";
import { DESKTOP_DOWNLOAD_URL } from "@/lib/desktop-release";
import styles from "./DownloadLanding.module.css";

type DownloadButtonProps = {
  /** dark: 어두운 띠 위에 놓는 밝은 버튼 */
  tone?: "light" | "dark";
  size?: "md" | "lg";
  /** 버튼 아래 지원 환경 안내 */
  showMeta?: boolean;
  className?: string;
};

/**
 * Windows용 PC 앱 다운로드 버튼.
 * 배포 서버의 버전 정보(latest.json)는 웹 출처에서 CORS로 막히므로 고정 주소만 쓴다.
 */
export function DownloadButton({
  tone = "light",
  size = "lg",
  showMeta = true,
  className,
}: DownloadButtonProps) {
  return (
    <div className={cn(styles.download, className)}>
      <a
        href={DESKTOP_DOWNLOAD_URL}
        download
        className={cn(
          styles.downloadBtn,
          tone === "dark" && styles.downloadBtnDark,
          size === "md" && styles.downloadBtnMd,
        )}
      >
        <Download aria-hidden className="size-[18px]" />
        Windows용 다운로드
      </a>
      {showMeta && (
        <p className={cn(styles.downloadMeta, tone === "dark" && styles.metaDark)}>
          Windows 64비트 · 시험 버전
        </p>
      )}
    </div>
  );
}
