"use client";

// JobRows: the two background jobs behind setup (reading the policy, getting the insurer's wording) as plain status lines.
// Why it exists: the backend reports job state on every view, and the owner should see why a step is waiting or why wording is missing.
// The reading row appears only while reading is queued or running; after that the people step explains what was found. A job that is
// off has no row.
import type { SetupView } from "@/adapters/setup-contract";
import { SETUP_JOB_COPY } from "@/components/covers/wizard-copy";
import s from "./setup.module.css";

export function JobRows({ jobs }: { jobs: SetupView["jobs"] }) {
  const lines: string[] = [];
  if (jobs.reading === "queued" || jobs.reading === "running") lines.push(SETUP_JOB_COPY.reading[jobs.reading]);
  if (jobs.wording !== "off") lines.push(SETUP_JOB_COPY.wording[jobs.wording]);
  if (lines.length === 0) return null;
  return (
    <ul className={s.jobs} role="status">
      {lines.map((l) => <li key={l}>{l}</li>)}
    </ul>
  );
}
