import { ToolsPage, type ToolTab } from "@/components/tools/ToolsPage";

export const metadata = { title: "Calculators · Money" };

const VALID_TABS: readonly ToolTab[] = ["tax", "room", "job"];

export default async function Page({ searchParams }: { searchParams?: Promise<{ tab?: string | string[] }> }) {
  const q = await searchParams;
  const raw = Array.isArray(q?.tab) ? q.tab[0] : q?.tab;
  const initialTab = VALID_TABS.includes(raw as ToolTab) ? (raw as ToolTab) : undefined;
  return <ToolsPage initialTab={initialTab} />;
}
