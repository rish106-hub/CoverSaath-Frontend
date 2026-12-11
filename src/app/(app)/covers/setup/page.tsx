import { Suspense } from "react";
import { SetupSteps } from "@/components/covers/setup/SetupSteps";
import { insurerLogoFiles } from "@/components/logos/server";
import { Skeleton } from "@/components/ui/Skeleton";

export const metadata = { title: "Finish setup · Policies" };

// SetupSteps reads the holding from the query string on the client, which needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={<Skeleton shape="list" />}>
      <SetupSteps logoFiles={insurerLogoFiles()} />
    </Suspense>
  );
}
