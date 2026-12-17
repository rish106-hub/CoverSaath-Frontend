import { DemoGate } from "@/components/shell/EmptyState";
import { insurerLogoFiles } from "@/components/logos/server";
import { StressTest } from "@/components/cover/StressTest";
import { RealStress } from "@/components/cover-real/RealStress";

export const metadata = { title: "Stress test · Money" };

export default function Page() {
  return <DemoGate empty={<RealStress logoFiles={insurerLogoFiles()} />}><StressTest /></DemoGate>;
}
