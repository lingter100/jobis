import { Container } from "@/components/common/Container";
import { HeroBanner } from "@/features/home/components/HeroBanner";
import { HomeSearchBar } from "@/features/home/components/HomeSearchBar";
import { QuickMenu } from "@/features/home/components/QuickMenu";
import { HomePostings } from "@/features/home/components/HomePostings";

export default function HomePage() {
  return (
    <Container className="flex flex-col gap-8 py-6 md:gap-10 md:pb-16">
      <HeroBanner />
      <HomeSearchBar />
      <QuickMenu />
      <HomePostings />
    </Container>
  );
}
