"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Analytics } from "@vercel/analytics/next";
import { subscribeAnalyticsChoice, type AnalyticsChoice } from "@/adapters/privacy";

// Vercel Analytics, Speed Insights and the Cloudflare beacon render only while the person's analytics choice is "granted" (DPDP s6).
// Why a client component: the choice lives in an HttpOnly cookie, and reading it with cookies() in the root layout would make every
// route dynamic (next.config.ts avoids that on purpose). Any doubt (fetch error, bad body, no answer) means not granted.

// Cloudflare Web Analytics token: public by design, ships in the page. Cookieless.
const CF_BEACON = JSON.stringify({ token: "4ca4716292c644ef8ca736a08800b726" }); // gitleaks:allow

export function ConsentedAnalytics() {
  const [granted, setGranted] = useState(false);
  const deniedSeen = useRef(false); // a denied event beats a slower mount fetch that still reports the old granted cookie
  const rendered = useRef(false); // mirrors `granted` for the event handler, which must decide without a state updater side effect

  useEffect(() => {
    let alive = true;
    fetch("/api/app/analytics/consent", { headers: { "x-knowvia-app": "1" }, cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { analytics?: unknown } | null) => { if (alive && !deniedSeen.current && body?.analytics === "granted") { rendered.current = true; setGranted(true); } })
      .catch(() => undefined);
    const onChoice = (choice: AnalyticsChoice) => {
      if (choice === "granted") { deniedSeen.current = false; rendered.current = true; setGranted(true); }
      else {
        deniedSeen.current = true;
        const wasRendered = rendered.current;
        rendered.current = false;
        setGranted(false);
        // A script that already ran cannot be unloaded; a reload is the only way to stop it right now.
        if (wasRendered) window.location.reload();
      }
    };
    const unsubscribe = subscribeAnalyticsChoice(onChoice);
    return () => { alive = false; unsubscribe(); };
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
