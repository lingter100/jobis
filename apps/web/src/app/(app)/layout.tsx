import { AppFrame } from "@/components/layout/AppFrame";

/** 화면 전체를 쓰는 화면 (자소서 편집기, 채용달력). 일반 화면과 같은 앱 틀을 쓴다. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppFrame>{children}</AppFrame>;
}
