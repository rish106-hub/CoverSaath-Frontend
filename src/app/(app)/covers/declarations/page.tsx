import { DeclarationsView } from "@/components/covers/DeclarationsView";

// FOR LEGAL REVIEW: page title "Health details · Policies" refers to health declarations; confirm wording before launch.
export const metadata = { title: "Health details · Policies" };

export default async function Page({ searchParams }: { searchParams?: Promise<{ holding?: string }> }) {
  return <DeclarationsView holding={(await searchParams)?.holding} />;
}
