"use client";

// LinkedDocuments: the documents linked to one policy (the schedule that made it, the terms and conditions added later), each with an
// Unlink action behind a confirm step. It exists so a wrong or old document can be taken off a policy: the backend deletes the clauses
// that document fed, so the confirm step says the readings from it are removed. No document id or registry number is ever shown.
import { useEffect, useState } from "react";
import { coverExtras } from "@/adapters/covers";
import { errorText } from "@/adapters/documents-contract";
import type { HoldingDocuments } from "@/adapters/covers-contract";
import { codeOf } from "@/adapters/real-policy";
import { SwButton, SwCard } from "@/components/sw";
import { invalidateCoversCache } from "./covers-cache";
import p from "./policies.module.css";

// Same plain words as the upload screen (UploadView KIND_LABEL). The backend names a linked document's kind as wording,
// endorsement, other, or schedule for the document that made the holding.
const KIND_WORDS: Record<string, string> = {
  wording: "Terms and conditions",
  policy_wording: "Terms and conditions",
  schedule: "Policy schedule",
  policy_schedule: "Policy schedule",
  endorsement: "Endorsement",
  member_card: "Member e-card",
  other: "Other document",
};
export const kindWords = (kind: string): string => KIND_WORDS[kind] ?? "Document";

type Row = HoldingDocuments["documents"][number];

export function LinkedDocuments({ holdingId, onChanged }: { holdingId: string; onChanged?: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loadCode, setLoadCode] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [version, setVersion] = useState(0);
  // Reads again whenever the version moves (after an unlink). State is set only in the promise callbacks, never in the effect body.
  useEffect(() => {
    let live = true;
    coverExtras.linkedDocuments(holdingId)
      .then((r) => { if (live) { setRows(r.documents); setLoadCode(null); } })
      .catch((e) => { if (live) setLoadCode(codeOf(e)); });
    return () => { live = false; };
  }, [holdingId, version]);

  async function unlink(documentId: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await coverExtras.unlinkDocument(holdingId, documentId);
      invalidateCoversCache();
      setAsking(null);
      setVersion((v) => v + 1);
      onChanged?.();
    } catch (e) {
      setError(codeOf(e));
    } finally {
      setBusy(false);
    }
  }

  if (loadCode && rows === null) return <p className={p.note} data-testid="linked-documents-error">{errorText(loadCode)}</p>;
  if (rows === null || rows.length === 0) return null;
  return (
    <SwCard aria-label="Documents on this policy">
      <h2 className={p.note}>Documents on this policy</h2>
      <ul className={p.rows}>
        {rows.map((r, i) => (
          <li key={r.documentId}>
            <span>{kindWords(r.kind)}{rows.filter((x) => x.kind === r.kind).length > 1 ? ` ${rows.slice(0, i + 1).filter((x) => x.kind === r.kind).length}` : ""}</span>
            {asking === r.documentId ? (
              <div role="group" aria-label="Confirm unlink">
                <p className={p.note}>Unlinking removes what we read from this document for this policy.</p>
                <SwButton variant="secondary" disabled={busy} onClick={() => void unlink(r.documentId)}>Yes, unlink</SwButton>
                <SwButton variant="quiet" disabled={busy} onClick={() => setAsking(null)}>Keep it</SwButton>
              </div>
            ) : (
              <SwButton variant="quiet" aria-label={`Unlink ${kindWords(r.kind)}`} onClick={() => { setError(null); setAsking(r.documentId); }}>Unlink</SwButton>
            )}
          </li>
        ))}
      </ul>
      {error ? <p className={p.note} role="alert">{errorText(error)}</p> : null}
    </SwCard>
  );
}
