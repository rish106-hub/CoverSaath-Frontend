"use client";

// Person records for one family member: emergency contact, advisor, note and the other record types the backend allows without a
// special consent. The form is generated from the backend's capture schema, read when the sheet opens, so a field the backend adds
// or drops shows up here without a code change. Types that need a consent grant (consentCategory is not null) get no form.

import { useCallback, useEffect, useState } from "react";
import { backendRecords, RecordSaveError, type CaptureSchema, type FieldDescriptor, type RecordTypeSchema, type StoredRecord } from "@/adapters/records";
import { SwButton, SwChip } from "@/components/sw";
import styles from "./family.module.css";

// Field kinds this form can draw. A type that has any other kind (list, object, month) is left out whole: saving it from a
// partial form would replace the stored record and silently drop the fields the form cannot show.
const TEXT_KINDS = new Set(["text", "phone", "email", "date"]);
const NUMBER_KINDS = new Set(["int", "year"]);
const SUPPORTED_KINDS = new Set([...TEXT_KINDS, ...NUMBER_KINDS, "enum", "bool"]);

type Draft = Record<string, string>;
type FormType = { name: string; meta: RecordTypeSchema };

const humanise = (key: string) => {
  const words = key.replace(/([A-Z])/g, " $1").replace(/_/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The types the sheet draws: no consent needed, and every field is a kind this form can draw. Read from the schema, never a fixed list. */
export function formTypes(schema: CaptureSchema): FormType[] {
  return Object.entries(schema.recordTypes)
    .filter(([, meta]) => meta.consentCategory === null)
    .filter(([, meta]) => Object.values(meta.fields).every((f) => SUPPORTED_KINDS.has(f.type)))
    .map(([name, meta]) => ({ name, meta }));
}

const draftOf = (meta: RecordTypeSchema, data: Record<string, unknown>): Draft =>
  Object.fromEntries(Object.keys(meta.fields).map((k) => [k, data[k] === undefined || data[k] === null ? "" : String(data[k])]));

/** Turns the draft into the body. A blank field that held a value is sent as null (the backend clears it); a blank new field is left out. */
function payloadOf(meta: RecordTypeSchema, draft: Draft, previous: Record<string, unknown>): { data: Record<string, unknown> } | { errors: Record<string, string> } {
  const data: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const [key, field] of Object.entries(meta.fields)) {
    const raw = (draft[key] ?? "").trim();
    if (raw === "") {
      if (previous[key] !== undefined && previous[key] !== null) data[key] = null;
      continue;
    }
    if (NUMBER_KINDS.has(field.type)) {
      const n = Number(raw);
      if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(n) || (field.min !== undefined && n < field.min) || (field.max !== undefined && n > field.max)) {
        errors[key] = field.min !== undefined && field.max !== undefined ? `Enter a whole number from ${field.min} to ${field.max}.` : "Enter a whole number.";
        continue;
      }
      data[key] = n;
    } else if (field.type === "bool") {
      data[key] = raw === "true";
    } else {
      if (field.max !== undefined && raw.length > field.max) {
        errors[key] = `Use at most ${field.max} characters.`;
        continue;
      }
      data[key] = raw;
    }
  }
  return Object.keys(errors).length > 0 ? { errors } : { data };
}

// Messages never repeat what the person typed.
const SENSITIVE_TEXT = "This looks like a number Knowvia never stores (Aadhaar, PAN, card, password or one-time code). Remove it and try again.";
const saveFailure = (e: unknown): { field: string | null; text: string } => {
  const code = e && typeof e === "object" && typeof (e as { code?: unknown }).code === "string" ? (e as { code: string }).code : "";
  const field = e instanceof RecordSaveError ? e.field : null;
  if (code === "SENSITIVE_IDENTIFIER_REJECTED") return { field, text: SENSITIVE_TEXT };
  if (code === "REVISION_CONFLICT") return { field: null, text: "This was changed somewhere else. Reload and try again." };
  if (code === "RECORD_CAPACITY_REACHED") return { field: null, text: "There is no room for another of these." };
  if (code === "INVALID_INPUT") return { field: null, text: "Check the details and try again." };
  if (code === "FORBIDDEN") return { field: null, text: "You can look at this but not change it." };
  return { field: null, text: "Could not save. Try again." };
};

function FieldInput({ name, field, value, error, onChange }: { name: string; field: FieldDescriptor; value: string; error?: string; onChange: (v: string) => void }) {
  const label = humanise(name);
  if (field.type === "enum") {
    return (
      <div className={styles.field} role="group" aria-label={label}>
        {label}
        <div className={styles.chips}>
          {(field.values ?? []).map((v) => (
            <SwChip key={v} selected={value === v} onSelect={() => onChange(value === v ? "" : v)}>{humanise(v)}</SwChip>
          ))}
        </div>
        {error ? <span className={styles.err} role="alert">{error}</span> : null}
      </div>
    );
  }
  if (field.type === "bool") {
    return (
      <div className={styles.field} role="group" aria-label={label}>
        {label}
        <div className={styles.chips}>
          <SwChip selected={value === "true"} onSelect={() => onChange(value === "true" ? "" : "true")}>Yes</SwChip>
          <SwChip selected={value === "false"} onSelect={() => onChange(value === "false" ? "" : "false")}>No</SwChip>
        </div>
      </div>
    );
  }
  const hint = field.type === "date" ? "YYYY-MM-DD" : field.type === "phone" ? "Mobile number" : undefined;
  return (
    <label className={styles.field}>
      {label}
      <input
        className={styles.input}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputMode={NUMBER_KINDS.has(field.type) ? "numeric" : field.type === "phone" ? "tel" : undefined}
        type={field.type === "email" ? "email" : "text"}
        placeholder={hint}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
      />
      {error ? <span className={styles.err} role="alert">{error}</span> : null}
    </label>
  );
}

function RecordForm({ type, memberId, slot, record, onChanged, onRemoved }: { type: FormType; memberId: string; slot: string; record: StoredRecord | null; onChanged: (r: StoredRecord) => void; onRemoved: (slot: string) => void }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(type.meta, record?.data ?? {}));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (busy) return;
    setMessage(null);
    const built = payloadOf(type.meta, draft, record?.data ?? {});
    if ("errors" in built) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      // The revision the person saw goes as If-Match (0 for a new record) so a change made elsewhere is not overwritten.
      const stored = await backendRecords.save(type.name, slot, memberId, built.data, record?.revision ?? 0);
      setDraft(draftOf(type.meta, stored.data));
      setMessage("Saved.");
      onChanged(stored);
    } catch (e) {
      const failure = saveFailure(e);
      if (failure.field && failure.field in type.meta.fields) setErrors({ [failure.field]: failure.text });
      else setMessage(failure.text);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy || !record) return;
    setMessage(null);
    setBusy(true);
    try {
      await backendRecords.remove(type.name, slot, memberId, record.revision);
      onRemoved(slot);
    } catch (e) {
      setMessage(saveFailure(e).text);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.stack} role="group" aria-label={`${type.meta.label} ${slot === "main" ? "" : slot}`.trim()}>
      {Object.entries(type.meta.fields).map(([key, field]) => (
        <FieldInput key={key} name={key} field={field} value={draft[key] ?? ""} error={errors[key]} onChange={(v) => setDraft((d) => ({ ...d, [key]: v }))} />
      ))}
      <div className={styles.sheetFoot}>
        <SwButton variant="primary" onClick={() => void save()} disabled={busy} aria-label={`Save ${type.meta.label}`}>Save</SwButton>
        {record ? <SwButton variant="quiet" onClick={() => void remove()} disabled={busy} aria-label={`Remove ${type.meta.label}`}>Remove</SwButton> : null}
        {message ? <span className={styles.note} role="status">{message}</span> : null}
      </div>
    </div>
  );
}

function RecordTypeSection({ type, memberId }: { type: FormType; memberId: string }) {
  const [records, setRecords] = useState<StoredRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const single = type.meta.maxSlots === 1;

  useEffect(() => {
    let live = true;
    backendRecords.list(memberId, type.name).then(
      (r) => { if (live) setRecords(r); },
      () => { if (live) setFailed(true); },
    );
    return () => { live = false; };
  }, [memberId, type.name]);

  if (failed) return <p className={styles.note} role="alert">Could not load {type.meta.label.toLowerCase()}.</p>;
  if (records === null) return <p className={styles.note}>Loading {type.meta.label.toLowerCase()}.</p>;

  const changed = (r: StoredRecord) => { setRecords((list) => [...(list ?? []).filter((x) => x.slot !== r.slot), r]); setAdding(null); };
  const removed = (slot: string) => setRecords((list) => (list ?? []).filter((x) => x.slot !== slot));
  // A one-slot type always uses the slot "main" (backend parseSlot); others get a fresh slot per record.
  const newSlot = () => `r${Date.now().toString(36)}`;

  return (
    <section aria-label={type.meta.label}>
      <h3 className={styles.sheetTitle}>{type.meta.label}</h3>
      {single ? (
        <RecordForm key="main" type={type} memberId={memberId} slot="main" record={records[0] ?? null} onChanged={changed} onRemoved={removed} />
      ) : (
        <>
          {records.map((r) => (
            <RecordForm key={r.slot} type={type} memberId={memberId} slot={r.slot} record={r} onChanged={changed} onRemoved={removed} />
          ))}
          {adding ? <RecordForm key={adding} type={type} memberId={memberId} slot={adding} record={null} onChanged={changed} onRemoved={removed} /> : null}
          {!adding && records.length < type.meta.maxSlots ? (
            <SwButton variant="secondary" onClick={() => setAdding(newSlot())} aria-label={`Add ${type.meta.label}`}>Add</SwButton>
          ) : null}
        </>
      )}
    </section>
  );
}

/** Sheet with the record forms for one family member. */
export function MemberRecords({ member, onClose }: { member: { id: string; name: string }; onClose: () => void }) {
  const [types, setTypes] = useState<FormType[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    backendRecords.schema().then((s) => setTypes(formTypes(s)), () => setFailed(true));
  }, []);
  useEffect(() => {
    // The schema comes from the backend after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  return (
    <div className={styles.scrim} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label={`Details for ${member.name}`}>
        <div className={styles.sheetHead}>
          <h2 className={styles.sheetTitle}>Details for {member.name}</h2>
          <SwButton variant="quiet" onClick={onClose}>Close</SwButton>
        </div>
        {failed ? (
          <p className={styles.note} role="alert">
            Could not load the forms. <SwButton variant="secondary" onClick={load}>Retry</SwButton>
          </p>
        ) : null}
        {!failed && types === null ? <p className={styles.note}>Loading.</p> : null}
        {types?.map((t) => <RecordTypeSection key={t.name} type={t} memberId={member.id} />)}
      </div>
    </div>
  );
}
