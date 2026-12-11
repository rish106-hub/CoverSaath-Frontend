// /help entry: the Help space has no landing page of its own, its first page is Emergency (src/lib/ia.ts help realHome).
// Exists so a typed or bookmarked /help lands on a real page instead of a 404.
import { redirect } from "next/navigation";

export default function HelpPage() {
  redirect("/emergency");
}
