import { DemoGate } from "@/components/shell/EmptyState";
import { insurerLogoFiles } from "@/components/logos/server";
import { Compare } from "@/components/cover/Compare";
import { RealCompare } from "@/components/cover-real/RealCompare";

export const metadata = { title: "Compare · Money" };

export default function Page() {
  return <DemoGate empty={<RealCompare logoFiles={insurerLogoFiles()} />}><Compare /></DemoGate>;
}
