"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Analytics } from "@vercel/analytics/next";

// Vercel Analytics, Speed Insights and the Cloudflare beacon render only while the person's analytics choice is "granted" (DPDP s6).
// Why a client component: the choice lives in an HttpOnly cookie, and reading it with cookies() in the root layout would make every
// route dynamic (next.config.ts avoids that on purpose). Any doubt (fetch error, bad body, no answer) means not granted.

// Cloudflare Web Analytics token: public by design, ships in the page. Cookieless.
const CF_BEACON = JSON.stringify({ token: "4ca4716292c644ef8ca736a08800b726" });
const CONSENT_EVENT = "knowvia:analytics-consent"; // fired by the Your data page (src/adapters/privacy.ts) after the choice is stored

export function ConsentedAnalytics() {
  const [granted, setGranted] = useState(false);
  const rendered = useRef(false); // mirrors `granted` for the event handler, which must decide without a state updater side effect

  useEffect(() => {
    let alive = true;
    fetch("/api/app/analytics/consent", { headers: { "x-knowvia-app": "1" }, cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { analytics?: unknown } | null) => { if (alive && body?.analytics === "granted") { rendered.current = true; setGranted(true); } })
      .catch(() => undefined);
    const onChoice = (e: Event) => {
      const choice = (e as CustomEvent<unknown>).detail;
      if (choice === "granted") { rendered.current = true; setGranted(true); }
      // A script that already ran cannot be unloaded; a reload is the only way to stop it right now.
      else if (choice === "denied" && rendered.current) window.location.reload();
    };
    window.addEventListener(CONSENT_EVENT, onChoice);
    return () => { alive = false; window.removeEventListener(CONSENT_EVENT, onChoice); };
  }, []);

  if (!granted) return null;
  return (
    <>
      <SpeedInsights />
      <Analytics />
      {process.env.NODE_ENV === "production" && <Script src="https://static.cloudflareinsights.com/beacon.min.js" strategy="afterInteractive" data-cf-beacon={CF_BEACON} />}
    </>
  );
}
