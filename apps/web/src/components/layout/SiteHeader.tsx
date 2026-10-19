import { MobileHeader } from "@/components/layout/MobileHeader";
import { PcHeader } from "@/components/layout/PcHeader";
import { ChatPanel } from "@/features/chat/components/ChatPanel";

/** 화면 폭 768px 이상은 PC 헤더, 미만은 모바일 헤더를 보여준다. */
export function SiteHeader() {
  return (
    <>
      <PcHeader className="hidden md:flex" />
      <MobileHeader className="md:hidden" />
      <ChatPanel />
    </>
  );
}
