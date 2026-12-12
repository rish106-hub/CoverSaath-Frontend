import { ProfileView } from "@/components/profile/ProfileView";
import { OfficialLogo, insurerLogoFiles } from "@/components/logos/server";

export const metadata = { title: "You" };

export default function Page() {
  return (
    <>
      <ProfileView logoFiles={insurerLogoFiles()} logos={{ digilocker: <OfficialLogo id="digilocker" size={40} />, abha: <OfficialLogo id="abha" size={40} />, abdm: <OfficialLogo id="abdm" size={40} /> }} />
    </>
  );
}
