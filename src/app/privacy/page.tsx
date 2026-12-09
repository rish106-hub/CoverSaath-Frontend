import { LegalPage } from "@/components/public/LegalPage";
import { PRIVACY_NOTICE } from "@/lib/privacy-notice";

export const metadata = { title: "Privacy" };

// Renders only from PRIVACY_NOTICE (src/lib/privacy-notice.ts), the one source for the notice text and its version.
// The data-* attributes are stable hooks for tests, so a wording change never breaks them. FOR LEGAL REVIEW: wording lives in the notice module.
export default function Privacy() {
  const n = PRIVACY_NOTICE;
  return (
    <LegalPage title="Privacy">
      <p>{n.controller}</p>
      <section data-section="purposes">
        <h2>What we use your data for</h2>
        <ul>{n.purposes.map((p) => <li key={p}>{p}</li>)}</ul>
      </section>
      <section data-section="processors">
        <h2>Who handles your data</h2>
        <ul>
          {n.processors.map((p) => (
            <li key={p.id} data-processor={p.id}>
              <strong>{p.name}.</strong> {p.role} <em>Where: {p.region}</em>
            </li>
          ))}
        </ul>
      </section>
      <section data-section="transfers">
        <h2>Where it goes</h2>
        <p>{n.transfers}</p>
      </section>
      <section data-section="retention">
        <h2>How long we keep it</h2>
        <p>{n.retention}</p>
      </section>
      <section data-section="rights">
        <h2>Your rights</h2>
        <ul>{n.rights.map((r) => <li key={r}>{r}</li>)}</ul>
      </section>
      <section data-section="withdraw">
        <h2>Withdrawing a permission</h2>
        <p>{n.withdraw}</p>
      </section>
      <section data-section="grievance">
        <h2>Questions and complaints</h2>
        <p>
          {n.grievance.officerTitle}: <a href={`mailto:${n.grievance.email}`}>{n.grievance.email}</a>
        </p>
      </section>
    </LegalPage>
  );
}
