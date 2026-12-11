import { SettingsView } from "@/components/help/SettingsView";
import { OfficialLogo } from "@/components/logos/server";

export const metadata = { title: "Settings · You" };

export default function Page() {
  return (
    <>
      <SettingsView logos={{ digilocker: <OfficialLogo id="digilocker" size={40} />, abha: <OfficialLogo id="abha" size={40} /> }} />
    </>
  );
}
