import { Container } from "@/components/common/Container";
import { HeroBanner } from "@/features/home/components/HeroBanner";
import { HomeSearchBar } from "@/features/home/components/HomeSearchBar";
import { QuickMenu } from "@/features/home/components/QuickMenu";
import { HomePostings } from "@/features/home/components/HomePostings";

export default function HomePage() {
  return (
    <Container className="flex flex-col gap-5 py-4 md:gap-6 md:pb-12">
      <HomeSearchBar />
      <HeroBanner />
      <QuickMenu />
      <HomePostings />
    </Container>
  );
}
