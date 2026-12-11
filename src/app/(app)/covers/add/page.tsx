import { insurerLogoFiles } from "@/components/logos/server";
import { AddCoverView } from "@/components/covers/AddCoverView";

export const metadata = { title: "Add a policy · Policies" };

export default function Page() {
  return <AddCoverView logoFiles={insurerLogoFiles()} />;
}
