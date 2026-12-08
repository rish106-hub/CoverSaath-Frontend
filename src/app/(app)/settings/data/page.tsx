import { HelpHead } from "@/components/help/HelpHead";
import { YourDataView } from "@/components/privacy/YourDataView";

export const metadata = { title: "Your data" };

export default function Page() {
  return (
    <>
      <HelpHead route="/settings/data" />
      <YourDataView />
    </>
  );
}
