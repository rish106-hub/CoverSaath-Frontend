import { AdapterError, type SetupAdapter } from "../types";
import { answerIn, setupView, type SetupView } from "../setup-contract";
import { delay } from "./delay";
import { mockHoldingConfirmed } from "./covers";
import policyWithUin from "./fixtures/holding-setup/v2/confirm-policy-with-uin.json";
import policyNullUin from "./fixtures/holding-setup/v2/confirm-policy-null-uin.json";
import policyNoCandidate from "./fixtures/holding-setup/v2/confirm-policy-no-candidate.json";
import people from "./fixtures/holding-setup/v2/confirm-people.json";
import peopleConsentNeeded from "./fixtures/holding-setup/v2/confirm-people-consent-needed.json";
import fallbackNoneFound from "./fixtures/holding-setup/v2/confirm-people-fallback-none-found.json";
import fallbackNotRead from "./fixtures/holding-setup/v2/confirm-people-fallback-not-read.json";
import fallbackReadFailed from "./fixtures/holding-setup/v2/confirm-people-fallback-read-failed.json";
import waitQueued from "./fixtures/holding-setup/v2/wait-queued.json";
import waitRunning from "./fixtures/holding-setup/v2/wait-running.json";
import declared from "./fixtures/holding-setup/v2/declared-conditions.json";
import other from "./fixtures/holding-setup/v2/other-conditions.json";
import ready from "./fixtures/holding-setup/v2/ready.json";

// Mock mode only (NEXT_PUBLIC_ADAPTERS=mock, tests). Every view is a fixture under ./fixtures/holding-setup (see the README there for
// where each one comes from), parsed with the same contract as the real path, so the mock cannot drift from the wire. It holds no
// setup wording: prompts, labels and buttons are all in the fixtures. In memory for the session.
//
// Holding ids pick a state to look at: `holding-wait-queued`, `holding-wait-running`, `holding-no-candidate`, `holding-null-uin`,
// `holding-fallback-none-found`, `holding-fallback-not-read`, `holding-fallback-read-failed`. Any other id walks the full flow:
// confirm_policy -> confirm_people (consent card first) -> declared_conditions -> ready. other_conditions is the backend's
// SETUP_OTHER_CONDITIONS_ENABLED step and is off in that flow, as it is off on the backend until legal review (owner Q2);
// `holding-other-conditions` shows it, and any id that starts with `holding-optional-` walks it: ... -> declared_conditions ->
// other_conditions (skip or save) -> ready. Errors are the coded ones of the backend: SETUP_STEP_INVALID, SETUP_REVISION_CONFLICT (409), SETUP_ANSWER_INVALID (400),
// CONSENT_REQUIRED (403). Like the backend (features/holding-setup/index.js normalisePeople, checkSetupAnswer), a people answer with any
// `added` entry is typed input, so it must say inputKind "typed": "tap" gives SETUP_ANSWER_INVALID.

type Fixture = { status: number; body: unknown };
const CANDIDATE_ID = "cand-1";
const view = (f: Fixture, override: Record<string, unknown> = {}): SetupView => {
  const r = setupView.safeParse({ ...structuredClone(f.body) as object, ...override });
  if (!r.success) throw new AdapterError("BACKEND_BAD_RESPONSE");
  return r.data;
};

const FIXED: Record<string, Fixture> = {
  "holding-wait-queued": waitQueued,
  "holding-wait-running": waitRunning,
  "holding-no-candidate": policyNoCandidate,
  "holding-null-uin": policyNullUin,
  "holding-fallback-none-found": fallbackNoneFound,
  "holding-fallback-not-read": fallbackNotRead,
  "holding-fallback-read-failed": fallbackReadFailed,
  "holding-other-conditions": other,
};

type Flow = { step: "confirm_policy" | "confirm_people" | "declared_conditions" | "other_conditions" | "ready"; revision: number; consentGranted: boolean };
const flows = new Map<string, Flow>();
const flowOf = (holdingId: string): Flow => {
  let f = flows.get(holdingId);
  if (!f) flows.set(holdingId, (f = { step: mockHoldingConfirmed(holdingId) ? "confirm_people" : "confirm_policy", revision: 0, consentGranted: false }));
  return f;
};

function current(holdingId: string): SetupView {
  const fixed = FIXED[holdingId];
  if (fixed) return view(fixed);
  const f = flowOf(holdingId);
  const at = { holdingId, revision: f.revision };
  if (f.step === "confirm_policy") return view(policyWithUin, at);
  if (f.step === "confirm_people") return view(f.consentGranted ? people : peopleConsentNeeded, at);
  if (f.step === "declared_conditions") return view(declared, at);
  if (f.step === "other_conditions") return view(other, at);
  return view(ready, at);
}

const hasOptionalStep = (holdingId: string) => holdingId.startsWith("holding-optional-");
const sameRows = (offered: string[], answered: string[]) => {
  const a = [...offered].sort();
  const b = [...answered].sort();
  return a.length === b.length && a.every((id, i) => id === b[i]);
};

const bad = (code: string) => new AdapterError(code, false);

export const mockSetup: SetupAdapter = {
  view: (holdingId) => delay(current(holdingId)),
  async answer(holdingId, answer) {
    const parsed = answerIn.safeParse(answer);
    if (!parsed.success) throw bad("SETUP_ANSWER_INVALID");
    const shown = current(holdingId);
    if (parsed.data.ifMatch !== shown.revision) throw bad("SETUP_REVISION_CONFLICT");
    if (parsed.data.step !== shown.step) throw bad("SETUP_STEP_INVALID");
    const f = flowOf(holdingId);
    // Fixed-state holdings only show a screen: there is no flow behind them to move.
    if (FIXED[holdingId]) throw bad("SETUP_STEP_INVALID");
    if (parsed.data.step === "confirm_policy") {
      if (parsed.data.answers.candidateId !== CANDIDATE_ID) throw bad("SETUP_REVISION_CONFLICT");
      f.step = "confirm_people";
    } else if (parsed.data.step === "confirm_people") {
      if (!f.consentGranted) throw bad("CONSENT_REQUIRED");
      if (shown.step !== "confirm_people") throw bad("SETUP_STEP_INVALID");
      if ((parsed.data.answers.added?.length ?? 0) > 0 && parsed.data.inputKind === "tap") throw bad("SETUP_ANSWER_INVALID");
      if (!sameRows(shown.items.map((i) => i.rowId), parsed.data.answers.members.map((m) => m.rowId))) throw bad("SETUP_ANSWER_INVALID");
      f.step = "declared_conditions";
    } else if (parsed.data.step === "declared_conditions") {
      f.step = hasOptionalStep(holdingId) ? "other_conditions" : "ready";
    } else if (parsed.data.step === "other_conditions" && shown.step === "other_conditions") {
      const answers = parsed.data.answers;
      if (answers.choice === "save" && !sameRows(shown.items.map((i) => i.rowId), answers.members.map((m) => m.rowId))) throw bad("SETUP_ANSWER_INVALID");
      f.step = "ready";
    } else {
      throw bad("SETUP_STEP_INVALID");
    }
    f.revision += 1;
    return delay(current(holdingId));
  },
  async grantConsent(holdingId) {
    flowOf(holdingId).consentGranted = true;
    return delay(undefined);
  },
};
