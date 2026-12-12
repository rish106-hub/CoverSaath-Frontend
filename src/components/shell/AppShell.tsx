"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AgentProvider, AgentLayer, HeaderMic, useAgent } from "@/components/agent";
import { groupOf } from "@/lib/ia";
import { signInUrl } from "@/lib/return-path";
import { PageHeader } from "./PageHeader";
import { AppSidebar } from "./AppSidebar";
import { SaathiAsk } from "./SaathiAsk";
import { useMe } from "./useMe";
import { AdultAttestationGate } from "@/components/privacy/AdultAttestation";
import { SwButton } from "@/components/sw/SwButton";
import { ThemeControl } from "@/components/theme/ThemeControl";
import { InShellHeader } from "@/components/type";
import { Icon } from "@/components/ui/Icon";
import styles from "./AppShell.module.css";

/** Top bar: "Search or jump to" on the left; voice, the labelled Ask button and the theme control on the right. Lives inside AgentProvider so it can open the palette and Ask. */
function TopBar() {
  const { setPaletteOpen, open } = useAgent();
  return (
    <div className={styles.bar}>
      <button type="button" className={styles.search} onClick={() => setPaletteOpen(true)}>
        Search or jump to <kbd className={styles.kbd}>⌘K</kbd>
      </button>
      <div className={styles.tools}>
        <HeaderMic />
        {/* data-ask-trigger makes this the element the "/" shortcut opens from and returns focus to. */}
        <SwButton variant="secondary" aria-label="Ask a question" data-ask-trigger="" data-testid="topbar-ask" onClick={(e) => open(e.currentTarget, { mode: "text" })}>
          <Icon name="chat" size={20} />
          <span className={styles.askWord}>Ask a question</span>
        </SwButton>
        <ThemeControl compact />
      </div>
    </div>
  );
}

/**
 * One layout for every app page: six-space rail, a top bar with search, Ask and theme, the space header (h1 and segmented nav), the page, and Saathi bottom-right.
 * Under 1024px the rail becomes a bottom bar. The ask bar and the laptop-only viewport gate are no longer rendered.
 */
export function AppShell({ pathname: given, children }: { pathname?: string; children: ReactNode }) {
  const current = usePathname();
  const router = useRouter();
  const { state } = useMe();
  const signedOut = state.status === "signed-out";
  const pathname = given ?? current ?? "/home";
  useEffect(() => {
    // Keep the page the person was on, so signing in again brings them back to it (the helper drops any unsafe path).
    if (signedOut) router.replace(signInUrl({ path: pathname }));
  }, [signedOut, router, pathname]);
  // The add-a-policy wizard owns the whole screen: no rail, top bar or Saathi. The sign-in redirect above still applies.
  const bare = pathname === "/covers/add";
  if (bare) {
    return (
      <AgentProvider>
        <div className={styles.bare} data-shell="bare">
          <main id="main-content" tabIndex={-1}>{children}</main>
        </div>
        <AdultAttestationGate />
      </AgentProvider>
    );
  }
  return (
    <AgentProvider>
      <div className={styles.shell} data-group={groupOf(pathname)}>
        <a href="#main-content" className={styles.skip}>Skip to content</a>
        <AppSidebar pathname={pathname} />
        <div className={styles.column}>
          <TopBar />
          <main id="main-content" tabIndex={-1} className={`${styles.content} k-content`}>
            <InShellHeader.Provider value={true}>
              <PageHeader pathname={pathname} />
              {children}
            </InShellHeader.Provider>
          </main>
        </div>
        <AgentLayer />
        <SaathiAsk />
      </div>
      <AdultAttestationGate />
    </AgentProvider>
  );
}
