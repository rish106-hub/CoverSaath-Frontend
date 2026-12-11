// One premium due on /money, with the control that fits its state.
// Exists so the "record the payment, then mark the due paid" sequence and its retry live in one small component.
import { useState } from "react";
import { backendCovers } from "@/adapters/covers";
import type { DueView } from "@/adapters/covers-contract";
import { errorText } from "@/adapters/documents-contract";
import { codeOf } from "@/adapters/real-policy";
import { SwButton } from "@/components/sw";
import styles from "./money.module.css";

const DUE_LABEL: Record<DueView["state"], string> = { expected: "Expected", paid: "Paid", overdue: "Overdue" };
const rs = (paise: number) => `Rs ${Math.round(paise / 100).toLocaleString("en-IN")}`;
const todayIso = () => new Date().toISOString().slice(0, 10);

type DueRowProps = { due: DueView; policyName: string; onChanged: () => void };

export function DueRow({ due, policyName, onChanged }: DueRowProps) {
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  // Set once the payment is stored. If marking the due paid then fails, a retry must reuse this id,
  // otherwise the family would end up with the same premium recorded twice.
  const [storedPaymentId, setStoredPaymentId] = useState<string | null>(null);

  async function markPaid() {
    if (busy) return;
    setBusy(true);
    setCode(null);
    try {
      let paymentId = storedPaymentId;
      if (!paymentId) {
        const payment = await backendCovers.addPremium({ holdingId: due.holdingId, amountPaise: due.amountPaise, paidOn: todayIso(), channel: "unknown", paidVia: "self" });
        paymentId = payment.id;
        setStoredPaymentId(paymentId);
      }
      await backendCovers.payPremiumDue(due.id, { paymentId });
      onChanged();
    } catch (err) {
      setCode(codeOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`${styles.exp} ${due.state === "paid" ? styles.expOk : due.state === "overdue" ? styles.expDup : ""}`}>
      <div className={styles.row2}><b>{policyName}</b><span className={styles.mono}>{rs(due.amountPaise)}</span></div>
      <div className={styles.row2}><span>{due.dueOn}</span><span className={`${styles.state} ${due.state === "paid" ? styles.stateOk : due.state === "overdue" ? styles.stateDup : ""}`}>{DUE_LABEL[due.state]}</span></div>
      {code ? <p className={styles.toast} role="alert">{storedPaymentId ? "Your payment is saved, but the due is not marked paid yet. " : ""}{errorText(code)}</p> : null}
      {due.state !== "paid" ? (
        <SwButton variant="secondary" disabled={busy} aria-label={`${storedPaymentId && code ? "Retry marking paid" : "Mark paid"}: ${policyName} due ${due.dueOn}`} onClick={() => void markPaid()}>
          {storedPaymentId && code ? "Retry" : "Mark paid"}
        </SwButton>
      ) : null}
    </div>
  );
}
