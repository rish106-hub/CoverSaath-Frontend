import { DemoGate } from "@/components/shell/EmptyState";
import { HomeGreeting } from "@/components/shell";
import { HomeView } from "@/components/cover/HomeView";
import { insurerLogoFiles } from "@/components/logos/server";
import { RealHome } from "@/components/cover-real/RealHome";

export const metadata = { title: "Today" };

export default function Page() {
  return (
    <DemoGate empty={<RealHome logoFiles={insurerLogoFiles()} />}><><HomeGreeting /><HomeView /></></DemoGate>
  );
}
