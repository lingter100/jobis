import { Container } from "@/components/common/Container";
import { DesktopHome } from "@/components/layout/DesktopHome";
import { HeroBanner } from "@/features/home/components/HeroBanner";
import { HomeSearchBar } from "@/features/home/components/HomeSearchBar";
import { QuickMenu } from "@/features/home/components/QuickMenu";
import { HomePostings } from "@/features/home/components/HomePostings";

export default function HomePage() {
  return (
    <Container className="mx-0 flex flex-col gap-6 px-5 py-6 md:px-5 md:pb-16">
      <DesktopHome />
      <HeroBanner />
      <HomeSearchBar />
      <QuickMenu />
      <HomePostings />
    </Container>
  );
}
