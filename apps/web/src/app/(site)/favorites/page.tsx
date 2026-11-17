import type { Metadata } from "next";
import { FavoritesView } from "@/features/favorites/FavoritesView";

export const metadata: Metadata = { title: "관심 공고" };
export default function FavoritesPage() {
  return <FavoritesView />;
}
