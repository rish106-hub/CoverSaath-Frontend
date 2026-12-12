import type { Metadata } from "next";
import { Newsreader, Geist, Geist_Mono, Source_Sans_3, Figtree } from "next/font/google";
import { ThemeProvider, themeInitScript, CapabilityInit } from "@/components/theme";
import { ConsentedAnalytics } from "@/components/analytics/ConsentedAnalytics";
import { MotionRoot } from "@/components/ui/MotionRoot";
import "@/styles/globals.css";

const newsreader = Newsreader({ subsets: ["latin", "latin-ext"], variable: "--font-newsreader", weight: ["400", "500", "600"], display: "swap" });
const geist = Geist({ subsets: ["latin", "latin-ext"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });
const sourceSans = Source_Sans_3({ subsets: ["latin", "latin-ext"], variable: "--font-source-sans", weight: ["500", "600", "700"], display: "swap" });
const figtree = Figtree({ subsets: ["latin"], variable: "--font-figtree", weight: ["400", "500", "600"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Knowvia", template: "%s · Knowvia" },
  description: "Your family's health cover, explained in rupees.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" data-theme="light" className={`${newsreader.variable} ${geist.variable} ${geistMono.variable} ${sourceSans.variable} ${figtree.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <ThemeProvider><MotionRoot>{children}</MotionRoot></ThemeProvider>
        <CapabilityInit />
        <ConsentedAnalytics />
      </body>
    </html>
  );
}
