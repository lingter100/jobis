import type { Metadata } from "next";
import { FavoritesView } from "@/features/favorites/FavoritesView";

export const metadata: Metadata = { title: "즐겨찾기한 공고" };
export default function FavoritesPage() {
  return <FavoritesView />;
}
