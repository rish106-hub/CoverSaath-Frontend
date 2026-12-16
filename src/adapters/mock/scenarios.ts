import type { MemberAdapter, MemberRecord, ScenarioAdapter, ScenarioRecord } from "../scenarios";
import { AdapterError } from "../types";
import { canPersistMockState, MOCK_STATE_PREFIX, readSessionJson, writeSessionJson } from "@/lib/session-screen-state";
import { delay } from "./delay";

// Session-backed stand-ins in browser sessions (in-memory during tests) with the same revision rules as the backend.

const saved = new Map<string, ScenarioRecord>();

function readScenarios(): Record<string, ScenarioRecord> {
  if (canPersistMockState()) {
    const stored = readSessionJson<Record<string, ScenarioRecord>>("scenarios", MOCK_STATE_PREFIX);
    return stored && typeof stored === "object" ? stored : {};
  }
  return Object.fromEntries(saved.entries());
}

function writeScenario(tool: string, next: ScenarioRecord): void {
  if (canPersistMockState()) {
    const all = readScenarios();
    writeSessionJson("scenarios", { ...all, [tool]: next }, MOCK_STATE_PREFIX);
    return;
  }
  saved.set(tool, next);
}

export const mockScenarios: ScenarioAdapter = {
  load: (tool) => delay(structuredClone(readScenarios()[tool] ?? { inputs: null, revision: 0 })),
  save: async (tool, inputs, revision) => {
    const cur = readScenarios()[tool] ?? { inputs: null, revision: 0 };
    if (revision !== undefined && revision !== cur.revision) throw new AdapterError("REVISION_CONFLICT", true);
    const next = { inputs: structuredClone(inputs), revision: cur.revision + 1 };
    writeScenario(tool, next);
    return delay({ revision: next.revision });
  },
};

type StoredMembers = { seq: number; rows: MemberRecord[] };
let n = 0;
const rows = new Map<string, MemberRecord>();

function readMembers(): StoredMembers {
  if (canPersistMockState()) {
    const stored = readSessionJson<StoredMembers>("members", MOCK_STATE_PREFIX);
    if (stored && typeof stored === "object" && Array.isArray(stored.rows) && typeof stored.seq === "number" && Number.isFinite(stored.seq)) {
      return stored;
    }
    return { seq: 0, rows: [] };
  }
  return { seq: n, rows: [...rows.values()] };
}

function writeMembers(next: StoredMembers): void {
  if (canPersistMockState()) {
    writeSessionJson("members", next, MOCK_STATE_PREFIX);
    return;
  }
  n = next.seq;
  rows.clear();
  for (const r of next.rows) rows.set(r.id, r);
}

export const mockMembers: MemberAdapter = {
  list: () => delay(structuredClone(readMembers().rows)),
  add: async ({ name, relation }) => {
    const cur = readMembers();
    const seq = cur.seq + 1;
    const m: MemberRecord = { id: `mock-member-${seq}`, name, relation, ageYears: null, isOwner: false, isYou: false };
    writeMembers({ seq, rows: [...cur.rows, m] });
    return delay(m);
  },
  update: async (id, { name, relation }) => {
    const cur = readMembers();
    const existing = cur.rows.find((r) => r.id === id);
    if (!existing) throw new AdapterError("NOT_FOUND");
    const m = { ...existing, ...(name !== undefined ? { name } : {}), ...(relation !== undefined ? { relation } : {}) };
    writeMembers({ seq: cur.seq, rows: cur.rows.map((r) => (r.id === id ? m : r)) });
    return delay(m);
  },
  remove: async (id) => {
    const cur = readMembers();
    writeMembers({ seq: cur.seq, rows: cur.rows.filter((r) => r.id !== id) });
  },
};
