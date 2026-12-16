// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSessionScreenState,
  MOCK_STATE_PREFIX,
  readSessionJson,
  removeSessionJson,
  SESSION_STATE_PREFIX,
  writeSessionJson,
} from "@/lib/session-screen-state";
import { mockProfile, resetMockProfile } from "@/adapters/mock/profile";
import { mockMembers, mockScenarios } from "@/adapters/mock/scenarios";
import { mockOnboarding, mockPreferences } from "@/adapters/mock/user-data";

beforeEach(() => {
  sessionStorage.clear();
  resetMockProfile();
});

afterEach(() => {
  vi.unstubAllEnvs();
  sessionStorage.clear();
  resetMockProfile();
});

describe("session-screen-state", () => {
  it("round-trips JSON values under default and custom prefixes and handles invalid JSON", () => {
    writeSessionJson("stress", { policyId: "h1", bill: "250000" });
    writeSessionJson("draft", { step: 2 }, MOCK_STATE_PREFIX);

    expect(readSessionJson<{ policyId: string; bill: string }>("stress")).toEqual({ policyId: "h1", bill: "250000" });
    expect(readSessionJson<{ step: number }>("draft", MOCK_STATE_PREFIX)).toEqual({ step: 2 });

    sessionStorage.setItem(`${SESSION_STATE_PREFIX}corrupt`, "{not-valid-json");
    expect(readSessionJson("corrupt")).toBeNull();

    writeSessionJson("stress", undefined);
    expect(readSessionJson("stress")).toBeNull();

    removeSessionJson("draft", MOCK_STATE_PREFIX);
    expect(readSessionJson("draft", MOCK_STATE_PREFIX)).toBeNull();
  });

  it("clearSessionScreenState deletes kv:screen:v1:* and kv:mock:v1:* while leaving unrelated keys intact", () => {
    sessionStorage.setItem(`${SESSION_STATE_PREFIX}compare`, JSON.stringify({ onlyDiff: true }));
    sessionStorage.setItem(`${SESSION_STATE_PREFIX}hospitals`, JSON.stringify({ pincode: "560038" }));
    sessionStorage.setItem(`${MOCK_STATE_PREFIX}profile`, JSON.stringify({ placeSeq: 1 }));
    sessionStorage.setItem("other:key", "preserve-me");

    clearSessionScreenState();

    expect(sessionStorage.getItem(`${SESSION_STATE_PREFIX}compare`)).toBeNull();
    expect(sessionStorage.getItem(`${SESSION_STATE_PREFIX}hospitals`)).toBeNull();
    expect(sessionStorage.getItem(`${MOCK_STATE_PREFIX}profile`)).toBeNull();
    expect(sessionStorage.getItem("other:key")).toBe("preserve-me");
  });

  it("keeps NODE_ENV=test hermetic without writing mock adapter state to sessionStorage", async () => {
    await mockProfile.saveContact({ mobile: "9876543210" });
    expect(sessionStorage.getItem(`${MOCK_STATE_PREFIX}profile`)).toBeNull();
    expect((await mockProfile.get()).mobile).toBe("+919876543210");
  });

  it("persists mock adapters to sessionStorage when NODE_ENV !== 'test' and clears cleanly", async () => {
    vi.stubEnv("NODE_ENV", "development");

    await mockProfile.saveContact({ mobile: "9876543210" });
    await mockScenarios.save("tax", { regime: "new" }, 0);
    const member = await mockMembers.add({ name: "Asha", relation: "Spouse" });
    await mockPreferences.update({ theme: "dark" });
    await mockOnboarding.save({ step: 2, completed: false });

    expect(sessionStorage.getItem(`${MOCK_STATE_PREFIX}profile`)).toContain("+919876543210");
    expect(sessionStorage.getItem(`${MOCK_STATE_PREFIX}scenarios`)).toContain("new");
    expect(sessionStorage.getItem(`${MOCK_STATE_PREFIX}members`)).toContain(member.id);
    expect(sessionStorage.getItem(`${MOCK_STATE_PREFIX}prefs`)).toContain("dark");
    expect(sessionStorage.getItem(`${MOCK_STATE_PREFIX}onboarding`)).toContain('"step":2');

    clearSessionScreenState();

    expect((await mockProfile.get()).mobile).toBeNull();
    expect(await mockScenarios.load("tax")).toEqual({ inputs: null, revision: 0 });
    expect(await mockMembers.list()).toEqual([]);
    expect(await mockPreferences.get()).toBeNull();
    expect(await mockOnboarding.get()).toBeNull();
  });
});
