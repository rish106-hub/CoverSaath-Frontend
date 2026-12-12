import { DemoGate } from "@/components/shell/EmptyState";
import { RealMoney } from "@/components/money/RealMoney";
import { MoneyDesk } from "@/components/money/MoneyDesk";

export const metadata = { title: "Money" };

export default function Page() {
  return <DemoGate empty={<RealMoney />}><MoneyDesk /></DemoGate>;
}
