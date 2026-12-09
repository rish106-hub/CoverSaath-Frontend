import { LegalPage } from "@/components/public/LegalPage";
import { PRIVACY_CONTACT } from "@/lib/privacy-contact";

export const metadata = { title: "Contact" };

export default function Contact() {
  return (
    <LegalPage title="Contact">
      <p>
        {PRIVACY_CONTACT.officerTitle}: <a href={`mailto:${PRIVACY_CONTACT.email}`}>{PRIVACY_CONTACT.email}</a>
      </p>
    </LegalPage>
  );
}
