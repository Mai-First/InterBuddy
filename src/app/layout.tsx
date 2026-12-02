import { Suspense } from "react";
import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { SampleModeBanner } from "@/components/SampleModeBanner";
import { SiteHeader } from "@/components/SiteHeader";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "InterBuddy: Personalized Mock Interview Coach",
  description:
    "Research real company interviews with verified public citations, practice in voice or live-coding mode, and receive evidence-based rubric feedback.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className={`${plusJakartaSans.variable} ${inter.variable} ${jetbrainsMono.variable} h-full`}
    >
      <head>
        {/* Strict no-op on normal http/https hosting. Only guards History API SecurityError in blob: preview iframes. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){if(typeof window==="undefined"||window.location.protocol!=="blob:")return;var origReplace=window.history.replaceState;var origPush=window.history.pushState;window.history.replaceState=function(s,t,u){try{return origReplace.call(window.history,s,t,u);}catch(e){try{return origReplace.call(window.history,s,t);}catch(_){}}};window.history.pushState=function(s,t,u){try{return origPush.call(window.history,s,t,u);}catch(e){try{return origPush.call(window.history,s,t);}catch(_){}}};})();`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <a href="#main-content" className="ib-skip-link">
          Skip to main content
        </a>
        <Suspense
          fallback={
            <header className="sticky top-0 z-30 h-16 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/92" />
          }
        >
          <SiteHeader />
        </Suspense>
        <SampleModeBanner />
        <main id="main-content" tabIndex={-1} className="flex-1 w-full focus:outline-none">
          {children}
        </main>
        <footer className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 py-5 mt-16">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
            <p>
              InterBuddy: grounded interview preparation and mock coaching.
              Sessions stay in your browser.
            </p>
            <p>Grounded prep · Live mock coaching · Evidence-based rubrics</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
