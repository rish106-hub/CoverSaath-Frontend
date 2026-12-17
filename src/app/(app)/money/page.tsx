import { DemoGate } from "@/components/shell/EmptyState";
import { insurerLogoFiles } from "@/components/logos/server";
import { RealMoney } from "@/components/money/RealMoney";
import { MoneyDesk } from "@/components/money/MoneyDesk";

export const metadata = { title: "Money" };

export default function Page() {
  return <DemoGate empty={<RealMoney logoFiles={insurerLogoFiles()} />}><MoneyDesk /></DemoGate>;
}
