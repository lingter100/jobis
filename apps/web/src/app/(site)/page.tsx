import { Container } from "@/components/common/Container";
import { AdStrip } from "@/features/home/components/AdStrip";
import { BrowseJobsSection } from "@/features/home/components/BrowseJobsSection";
import { ChatRoomSection } from "@/features/home/components/ChatRoomSection";
import { ClosingSoonSection } from "@/features/home/components/ClosingSoonSection";
import { HeroBanner } from "@/features/home/components/HeroBanner";
import { HomeSearchBar } from "@/features/home/components/HomeSearchBar";
import { JobCategorySection } from "@/features/home/components/JobCategorySection";
import { MissionSection } from "@/features/home/components/MissionSection";
import {
  MobileAllPostings,
  MobileEventBanner,
} from "@/features/home/components/MobileHomeSections";
import { PickSection } from "@/features/home/components/PickSection";
import { PopularApplySection } from "@/features/home/components/PopularApplySection";
import { QuickMenu } from "@/features/home/components/QuickMenu";
import { RecentPostingsSection } from "@/features/home/components/RecentPostingsSection";
import { RecommendSection } from "@/features/home/components/RecommendSection";
import { ThemeExploreSection } from "@/features/home/components/ThemeExploreSection";

/**
 * 홈. 참고 사이트처럼 PC와 모바일의 섹션 구성이 다르다.
 * - PC(768px 이상): 배너 → 검색 → 바로가기 → 추천 → … → 공고 탐색
 * - 모바일: 이벤트 배너 → 바로가기 → 곧 마감하는 인기공고 → 전체공고
 */
export default function HomePage() {
  return (
    <>
      {/* PC */}
      <div className="hidden md:block">
        <Container className="flex flex-col gap-8 pt-6">
          <HeroBanner />
          <HomeSearchBar />
          <QuickMenu />
          <div className="mt-8 flex flex-col gap-16">
            <RecommendSection />
            <ThemeExploreSection />
          </div>
        </Container>

        <div className="mt-8">
          <PickSection />
        </div>

        <Container className="py-10">
          <AdStrip />
        </Container>

        <div className="bg-ivory py-16">
          <Container className="flex flex-col gap-16">
            <RecentPostingsSection />
            <ClosingSoonSection />
            <JobCategorySection />
          </Container>
        </div>

        <Container className="flex flex-col gap-20 py-16">
          <MissionSection />
          <ChatRoomSection />
          <PopularApplySection />
        </Container>

        <BrowseJobsSection />
      </div>

      {/* 모바일 */}
      <div className="flex flex-col gap-10 px-4 pt-4 pb-10 md:hidden">
        <MobileEventBanner />
        <QuickMenu />
        <ClosingSoonSection />
        <MobileAllPostings />
      </div>
    </>
  );
}
