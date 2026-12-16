import type { CoverProfileAdapter, ProfileAdapter } from "../types";
import { AdapterError } from "../types";
import { addressSchema, currentLocationSchema, mobileSchema, placeAddressSchema, type Address, type Profile, type SavedPlace } from "../schemas";
import { roundCoarse } from "@/lib/india";
import { coverProfileIn, coverProfileWire, normaliseCoverProfile } from "../setup-contract";
import { canPersistMockState, MOCK_STATE_PREFIX, readSessionJson, removeSessionJson, writeSessionJson } from "@/lib/session-screen-state";
import { delay } from "./delay";
import coverProfileFixture from "./fixtures/cover-profile/v1/two-holdings.json";

// Mock mode only (NEXT_PUBLIC_ADAPTERS=mock, tests). Persisted in sessionStorage in browser sessions; the real implementation is ../user-data.ts.
// The Rao family address is synthetic.
const RAO_ADDRESS: Address = {
  line1: "14, Lakeview Residency", line2: "3rd Cross, Indiranagar", landmark: "Near the metro station",
  city: "Bengaluru", state: "Karnataka", pincode: "560038", country: "IN",
};

type StoredProfile = { profile: Profile; placeSeq: number };
const emptyProfile = (): Profile => ({ mobile: null, address: null, addressSource: null, permissions: {}, currentLocation: null, places: [] });

let state: Profile = emptyProfile();
let placeSeq = 0;

function loadState(): StoredProfile {
  if (canPersistMockState()) {
    const stored = readSessionJson<StoredProfile>("profile", MOCK_STATE_PREFIX);
    if (stored && typeof stored === "object" && stored.profile && typeof stored.profile === "object" && typeof stored.placeSeq === "number" && Number.isFinite(stored.placeSeq)) {
      return structuredClone(stored);
    }
    return { profile: emptyProfile(), placeSeq: 0 };
  }
  return { profile: structuredClone(state), placeSeq };
}

function saveState(next: StoredProfile): void {
  if (canPersistMockState()) {
    writeSessionJson("profile", next, MOCK_STATE_PREFIX);
    return;
  }
  state = structuredClone(next.profile);
  placeSeq = next.placeSeq;
}

export const mockProfile: ProfileAdapter = {
  get: () => delay(loadState().profile),
  saveContact: async ({ mobile }) => {
    const parsed = mobileSchema.safeParse(mobile);
    if (!parsed.success) throw new AdapterError("INVALID_MOBILE");
    const cur = loadState();
    saveState({ ...cur, profile: { ...cur.profile, mobile: parsed.data } });
    return delay({ mobile: parsed.data });
  },
  saveAddress: async (address, source = "user_typed") => {
    const parsed = addressSchema.safeParse(address);
    if (!parsed.success) throw new AdapterError("INVALID_ADDRESS");
    const cur = loadState();
    saveState({ ...cur, profile: { ...cur.profile, address: parsed.data, addressSource: source } });
    return delay(parsed.data);
  },
  deleteAddress: async () => {
    const cur = loadState();
    saveState({ ...cur, profile: { ...cur.profile, address: null, addressSource: null } });
    return delay(undefined);
  },
  fetchAddressFromDigiLocker: () => delay({ ...RAO_ADDRESS }, 900),
  setPermission: async (permission, value) => {
    const cur = loadState();
    const profile: Profile = { ...cur.profile, permissions: { ...cur.profile.permissions, [permission]: value } };
    // Turning location off erases the saved current position at once.
    if (permission === "location" && (value === "denied" || value === "revoked")) profile.currentLocation = null;
    saveState({ ...cur, profile });
    return delay(undefined);
  },
  saveCurrentLocation: async (input) => {
    const coarse = input.precision === "coarse";
    const loc = currentLocationSchema.parse({
      ...input,
      lat: coarse ? roundCoarse(input.lat) : input.lat,
      lng: coarse ? roundCoarse(input.lng) : input.lng,
    });
    const cur = loadState();
    saveState({ ...cur, profile: { ...cur.profile, currentLocation: loc } });
    return delay(loc);
  },
  clearCurrentLocation: async () => {
    const cur = loadState();
    saveState({ ...cur, profile: { ...cur.profile, currentLocation: null } });
    return delay(undefined);
  },
  savePlace: async (kind, label, address) => {
    const cur = loadState();
    const nextSeq = cur.placeSeq + 1;
    const place: SavedPlace = { id: `place-${nextSeq}`, kind, label: label.trim() || kind, address: placeAddressSchema.parse(address) };
    saveState({ profile: { ...cur.profile, places: [...cur.profile.places, place] }, placeSeq: nextSeq });
    return delay(place);
  },
  deletePlace: async (id) => {
    const cur = loadState();
    saveState({ ...cur, profile: { ...cur.profile, places: cur.profile.places.filter((p) => p.id !== id) } });
    return delay(undefined);
  },
};

/** Test helper: back to an empty profile. */
export function resetMockProfile() {
  state = emptyProfile();
  placeSeq = 0;
  removeSessionJson("profile", MOCK_STATE_PREFIX);
}

// The "Your cover" profile (contract cover-profile/v1). Not the contact profile above: this one is the fixture under
// ./fixtures/cover-profile (a byte copy of the backend fixture), read and normalised exactly as the BFF does.
export const mockCoverProfile: CoverProfileAdapter = {
  async get() {
    const wire = coverProfileWire.safeParse(structuredClone(coverProfileFixture.body));
    if (!wire.success) throw new AdapterError("BACKEND_BAD_RESPONSE");
    const r = coverProfileIn.safeParse(normaliseCoverProfile(wire.data));
    if (!r.success) throw new AdapterError("BACKEND_BAD_RESPONSE");
    return delay(r.data);
  },
};
