import { DemoGate } from "@/components/shell/EmptyState";
import { PolicyList } from "@/components/cover/PolicyList";
import { insurerLogoFiles } from "@/components/logos/server";
import { RealPolicies } from "@/components/cover-real/RealPolicies";

export const metadata = { title: "My policies" };

export default function Page() {
  return <DemoGate empty={<RealPolicies logoFiles={insurerLogoFiles()} />}><PolicyList /></DemoGate>;
}
