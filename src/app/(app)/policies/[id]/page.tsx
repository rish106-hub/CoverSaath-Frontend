import { DemoGate } from "@/components/shell/EmptyState";
import { PolicyReader } from "@/components/cover/PolicyReader";
import { insurerLogoFiles } from "@/components/logos/server";
import { RealPolicyDetail } from "@/components/cover-real/RealPolicyDetail";

export const metadata = { title: "Policy details · Policies" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DemoGate empty={<RealPolicyDetail id={id} logoFiles={insurerLogoFiles()} />}><PolicyReader id={id} /></DemoGate>;
}
