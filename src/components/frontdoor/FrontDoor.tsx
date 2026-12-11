"use client";

// Front door at /: the one sign-in page. One sample policy card, one primary "Continue with Google" action,
// Microsoft and Apple shown as "Soon", and the name-and-email trial tucked behind a quiet button.
// Exists so there is a single door; /signin only redirects here. Auth code (BFF, proxy, return paths) is untouched.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { adapters, googleSignIn, usingBackend } from "@/adapters";
import { AccessCard, GOOGLE_ERRORS } from "@/components/access/AccessCard";
import { BrandMark } from "@/components/brand/BrandMark";
import { invalidateMe, useMe } from "@/components/shell/useMe";
import { SwButton, SwCard } from "@/components/sw";
import { ThemeToggle } from "@/components/theme";
import { Icon, type IconName } from "@/components/ui/Icon";
import { FRONT_DOOR_TRUST } from "@/lib/privacy-notice";
import { useReturnPath } from "@/lib/use-return-path";
import { useSingleFlight } from "@/lib/use-single-flight";
import { LakeScene } from "./LakeScene";
import { SampleDemo } from "./SampleDemo";
import styles from "./frontdoor.module.css";

const DOWN = "Can’t reach Knowvia right now. Try again in a moment.";
const TRUST_ICONS: IconName[] = ["lock", "share", "trash"];

const noSubscribe = () => () => {};
const readError = () => new URLSearchParams(window.location.search).get("error");
const readHasEmail = () => new URLSearchParams(window.location.search).has("email");

export function FrontDoor() {
  const router = useRouter();
  const returnTo = useReturnPath();
  const { state } = useMe();
  const flight = useSingleFlight();
  const urlError = useSyncExternalStore(noSubscribe, readError, () => null);
  const hasEmail = useSyncExternalStore(noSubscribe, readHasEmail, () => false);
  const [failure, setFailure] = useState<string | null>(null);
  // null = visitor has not touched the trial button; the URL then decides. A waitlist hand-off must mount AccessCard at load.
  const [trialToggled, setTrialToggled] = useState<boolean | null>(null);
  const [handoffSeen, setHandoffSeen] = useState(false);
  // AccessCard scrubs ?email= from the address bar once it signs the visitor in; this latch keeps the panel (and the
  // sign-in in flight) alive and blocks the signed-in redirect after the URL no longer shows the hand-off.
  const suppressRedirect = useRef(false);

  // Only a Google error code this page can explain stops the signed-in redirect; a stray ?error= must not trap a signed-in visitor.
  const knownError = urlError && GOOGLE_ERRORS[urlError] ? urlError : null;
  const googleLive = usingBackend && googleSignIn;
  const googleSoon = usingBackend && !googleSignIn;
  const trialOpen = trialToggled ?? (hasEmail || handoffSeen || googleSoon);

  useEffect(() => {
    if (hasEmail) {
      suppressRedirect.current = true;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- latch of a URL value that is later scrubbed from the address bar
      setHandoffSeen(true);
    }
    if (knownError) suppressRedirect.current = true;
  }, [hasEmail, knownError]);

  useEffect(() => {
    // Mock mode skips this: the mock me() is always signed in, so it would bounce every visitor off the door.
    if (!usingBackend || state.status !== "ready" || suppressRedirect.current || hasEmail || knownError) return;
    router.replace(returnTo ?? "/home");
  }, [state.status, hasEmail, knownError, returnTo, router]);

  async function withMockGoogle() {
    setFailure(null);
    await flight.run(async () => {
      try {
        const res = await adapters.auth.signInWithProvider("google");
        if (!flight.alive()) return;
        if (!res.ok) {
          setFailure(DOWN);
          return;
        }
        invalidateMe();
        router.push(returnTo ?? "/welcome");
      } catch {
        if (flight.alive()) setFailure(DOWN);
      }
    });
  }

  const googleLabel = (
    <>
      <span className={styles.g} aria-hidden="true">G</span>
      Continue with Google
    </>
  );
  const alertText = failure ?? (urlError ? GOOGLE_ERRORS[urlError] : undefined);

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <BrandMark href="/" size={32} />
        <ThemeToggle />
      </header>
      <main className={styles.body}>
        <div className={styles.scene}>
          <LakeScene />
          <SwCard tone="raised" className={styles.how}>
            <h2 className={styles.howTitle}>{FRONT_DOOR_TRUST.howItWorksTitle}</h2>
            <p className={styles.howText}>{FRONT_DOOR_TRUST.howItWorks}</p>
          </SwCard>
        </div>
        <div className={styles.login}>
          <h1 className={styles.title}>Understand your family&apos;s health cover</h1>
          <p className={styles.lede}>Add a policy PDF. See who is covered, for what, and what to do next.</p>
          <SampleDemo />
          {googleLive ? (
            <SwButton className={styles.wide} href={returnTo ? `/api/app/auth/google?next=${encodeURIComponent(returnTo)}` : "/api/app/auth/google"}>
              {googleLabel}
            </SwButton>
          ) : googleSoon ? (
            <SwButton className={styles.wide} soon>{googleLabel}</SwButton>
          ) : (
            <SwButton className={styles.wide} onClick={withMockGoogle} disabled={flight.busy}>{googleLabel}</SwButton>
          )}
          {alertText ? <p role="alert" className={styles.alert}>{alertText}</p> : null}
          <div className={styles.providers}>
            <SwButton variant="secondary" soon>Microsoft</SwButton>
            <SwButton variant="secondary" soon>Apple</SwButton>
          </div>
          <SwButton variant="quiet" aria-expanded={trialOpen} aria-controls="trial-panel" onClick={() => setTrialToggled(!trialOpen)}>
            Try it without an account (nothing is kept)
          </SwButton>
          {trialOpen ? (
            <div id="trial-panel">
              <AccessCard showGoogle={false} />
            </div>
          ) : null}
          <p className={styles.promise}>{FRONT_DOOR_TRUST.promise}</p>
          <ul className={styles.trust}>
            {FRONT_DOOR_TRUST.chips.map((chip, index) => (
              <li key={chip} className={styles.trustChip}>
                <Icon name={TRUST_ICONS[index]} size={16} />
                {chip}
              </li>
            ))}
          </ul>
        </div>
      </main>
      <footer className={styles.foot}>
        <nav aria-label="Legal" className={styles.footNav}>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/cancellation-and-refund">Refund</Link>
          <Link href="/shipping-and-exchange">Shipping</Link>
          <Link href="/contact">Contact</Link>
        </nav>
      </footer>
    </div>
  );
}
