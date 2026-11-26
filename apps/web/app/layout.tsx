import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Fraunces, Inter_Tight, JetBrains_Mono } from "next/font/google";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import { cookies } from "next/headers";
import { supabaseServer } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/env";

const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", display: "swap", axes: ["opsz"] });
const inter = Inter_Tight({ subsets: ["latin"], variable: "--font-inter-tight", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jbmono", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "Shipnote: put your finished work on record", template: "%s | Shipnote" },
  description: "Point Shipnote at a finished project. It reads the code, runs the app, captures real screenshots and a demo, then drafts your LinkedIn post, portfolio entry and CV line for you to approve.",
  openGraph: { title: "Shipnote", description: "Your finished work, put on record. Briefing, screenshots, LinkedIn, portfolio and CV, grounded in your real code.", type: "website" },
};

export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F6F1E7" }, { media: "(prefers-color-scheme: dark)", color: "#120B14" }],
};

// Runs before first paint so there is no theme flash. "system" (the default) follows the OS.
const THEME_SCRIPT = `(function(){try{var p=localStorage.getItem('shipnote-theme')||'system';var d=p==='dark'||(p==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light'}catch(e){}})()`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  let signedIn = false;
  try {
    const { data } = await (await supabaseServer()).auth.getUser();
    signedIn = !!data.user;
  } catch { /* env not configured yet: render as signed out */ }
  // Development only: lets scripts/phone-screenshots.mjs show the signed-in header on the /dev/preview pages. Never in production.
  if (!signedIn && process.env.NODE_ENV !== "production") signedIn = (await cookies()).get("shipnote-preview")?.value === "signed-in";
  return (
    <html lang="en" className={`${fraunces.variable} ${inter.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* Without JS the scroll-reveal never runs, so never leave content hidden. */}
        <noscript><style>{`[style*="opacity: 0"]{opacity:1!important;transform:none!important}`}</style></noscript>
      </head>
      <body className="min-h-screen">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
        <SiteHeader signedIn={signedIn} />
        <main id="main" className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
