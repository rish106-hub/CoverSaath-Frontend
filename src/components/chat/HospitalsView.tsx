"use client";

import { useEffect, useRef, useState } from "react";
import { adapters } from "@/adapters";
import { errorText } from "@/adapters/documents-contract";
import { PINCODE, type HospitalView } from "@/adapters/chat-contract";
import { readSessionJson, removeSessionJson, writeSessionJson } from "@/lib/session-screen-state";
import { EmptyState } from "@/components/shell/EmptyState";
import { Button, Card, Field, Signal } from "@/components/ui";
import { Skeleton } from "@/components/ui/Skeleton";
import { CashlessPrompt } from "@/components/cover-real/ClaimPrep";
import { useFit } from "@/components/cover-real/use-fit";
import { codeOf, useHoldings } from "@/components/covers/use-holdings";
import { CoverOptions } from "@/components/covers/holding-label";
import t from "@/components/cover-real/tools.module.css";

function urlPincode(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("pincode");
}

function resolveInitialPin(pincode?: string): { pin: string; autoPin: string | null; shouldPrefillProfile: boolean } {
  if (pincode !== undefined) {
    const validProp = PINCODE.test(pincode) ? pincode : "";
    return { pin: validProp, autoPin: validProp || null, shouldPrefillProfile: false };
  }
  const qPin = urlPincode();
  if (qPin && PINCODE.test(qPin)) return { pin: qPin, autoPin: qPin, shouldPrefillProfile: false };
  const saved = readSessionJson<{ pincode?: string }>("hospitals")?.pincode;
  if (saved && PINCODE.test(saved)) return { pin: saved, autoPin: null, shouldPrefillProfile: false };
  return { pin: "", autoPin: null, shouldPrefillProfile: true };
}

/** Network hospitals of one cover, by pincode. The list is the insurer's network as the backend gives it; nothing here ranks or recommends. */
export function HospitalsView({ holding, pincode }: { holding?: string; pincode?: string }) {
  const { holdings, current, select, error: listError } = useHoldings(holding);
  const [init] = useState(() => resolveInitialPin(pincode));
  const [pin, setPin] = useState(init.pin);
  const [found, setFound] = useState<{ pincode: string; list: HospitalView[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const pinEditedRef = useRef(false);
  const autoRanRef = useRef<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // Each row is 62px; as many as the list is tall enough for, between two and eight, so no row is cut by the box.
  const perPage = useFit(listRef, 62, 2, 8);
  const id = current?.id;
  const valid = PINCODE.test(pin);

  useEffect(() => {
    if (!init.shouldPrefillProfile) return;
    let live = true;
    const getProfile = adapters.profile?.get;
    if (!getProfile) return;
    getProfile()
      .then((profile) => {
        if (!live || pinEditedRef.current) return;
        const p = profile?.address?.pincode ?? profile?.places?.find((x) => x.address?.pincode)?.address.pincode;
        if (p && PINCODE.test(p)) setPin(p);
      })
      .catch(() => {});
    return () => { live = false; };
  }, [init.shouldPrefillProfile]);

  useEffect(() => {
    if (!id || !init.autoPin) return;
    const key = `${id}:${init.autoPin}`;
    if (autoRanRef.current === key) return;
    autoRanRef.current = key;
    let live = true;
    adapters.covers.hospitals(id, init.autoPin).then(
      (list) => {
        if (!live) return;
        setFound({ pincode: init.autoPin!, list });
        setError(null);
        setPage(0);
        writeSessionJson("hospitals", { pincode: init.autoPin! });
      },
      (err) => {
        if (!live) return;
        setFound(null);
        setError(codeOf(err));
      },
    );
    return () => { live = false; };
  }, [id, init.autoPin]);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!id || !valid || busy) return;
    writeSessionJson("hospitals", { pincode: pin });
    setBusy(true);
    setError(null);
    setPage(0);
    try {
      setFound({ pincode: pin, list: await adapters.covers.hospitals(id, pin) });
    } catch (err) {
      setFound(null);
      setError(codeOf(err));
    } finally {
      setBusy(false);
    }
  }

  const noPolicy = holdings !== null && holdings.length === 0 && !listError;
  const hospitals = found?.list ?? [];
  const pages = Math.max(1, Math.ceil(hospitals.length / perPage));
  // A resize can make pages fewer than the current one; clamp instead of showing an empty list.
  const at = Math.min(page, pages - 1);
  const cashlessCount = hospitals.filter((h) => h.cashless).length;
  return (
    <div className={t.page}>
      {holdings === null && !listError ? <Skeleton shape="list" /> : null}
      {noPolicy ? <EmptyState title="No policy yet" body="Add your policy and we can show the hospitals in its network." cta="Add a policy" href="/covers/add" /> : null}

      {!noPolicy && id ? (
        <Card style={{ padding: 24 }}>
          <form className={t.find} onSubmit={(e) => void search(e)}>
            <div className={t.pincode}>
              <Field label="Pincode">
                <input
                  inputMode="numeric"
                  autoComplete="postal-code"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => {
                    const next = e.target.value.replace(/\D/g, "");
                    pinEditedRef.current = true;
                    setPin(next);
                    if (next) writeSessionJson("hospitals", { pincode: next });
                    else removeSessionJson("hospitals");
                  }}
                  aria-invalid={pin.length > 0 && !valid}
                />
              </Field>
            </div>
            {holdings && holdings.length > 1 ? (
              <div className={t.cover}>
                <Field label="Cover">
                  <select value={id} onChange={(e) => { setFound(null); select(e.target.value); }}>
                    <CoverOptions holdings={holdings} />
                  </select>
                </Field>
              </div>
            ) : null}
            <Button type="submit" state={busy ? "busy" : "idle"} busyLabel="Searching" disabled={!valid || busy}>Find hospitals</Button>
          </form>
        </Card>
      ) : null}

      {listError || error ? <p className={t.alert} role="alert">{errorText(error ?? listError ?? "")}</p> : null}

      {!noPolicy && !found && !error && !listError ? <p className={t.lead}>Type a pincode to see which hospitals take your policy without cash.</p> : null}

      {found && hospitals.length === 0 ? <p className={t.line}>No network hospital is listed for this pincode. Try a nearby one.</p> : null}

      {found && hospitals.length > 0 ? (
        <>
          <p className={t.count} data-testid="hospital-count">
            {hospitals.length === 1 ? "1 hospital" : `${hospitals.length} hospitals`} near {found.pincode} · {cashlessCount} cashless
          </p>
          <ul ref={listRef} aria-label="Hospitals" className={t.hlist}>
            {hospitals.slice(at * perPage, at * perPage + perPage).map((h) => {
              const address = [h.address, h.city, h.pincode].filter(Boolean).join(", ");
              return (
                <li key={h.id} className={t.hrow} data-row data-enter>
                  <b className={t.hname} data-truncate title={h.name}>{h.name}</b>
                  <span className={t.haddress} data-truncate title={address}>{address}</span>
                  <span data-cashless={h.cashless}>{h.cashless ? <Signal kind="ok">Cashless</Signal> : <Signal kind="warn">Cashless not listed</Signal>}</span>
                </li>
              );
            })}
          </ul>
          <CashlessPrompt holdingId={id!} hospitals={hospitals.slice(at * perPage, at * perPage + perPage).map((h) => ({ id: h.id, name: h.name }))} />
          {hospitals.length > perPage ? (
            <div className={`${t.pager} ${t.pagerEnd}`}>
              <button type="button" data-btn="secondary" disabled={at === 0} onClick={() => setPage(at - 1)}>Back</button>
              <p className={t.pageText} role="status">Page {at + 1} of {pages}</p>
              <button type="button" data-btn="secondary" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
