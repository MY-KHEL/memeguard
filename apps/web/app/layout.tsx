import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { DesktopNav, MobileNav } from "@/components/main-nav";
import { RiskDisclosure } from "@/components/risk-disclosure";
import { WalletProviders } from "@/components/wallet/wallet-providers";
import { WalletButton } from "@/components/wallet/wallet-button";
import { LiveStatus } from "@/lib/live";
import { NotificationBell } from "@/components/notifications/bell";
import { RegimeBanner } from "@/components/regime-banner";
import { ThemeToggle } from "@/components/theme-toggle";
import { OfficialDomain } from "@/components/official-domain";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Meme Guard",
  description:
    "Risk-reduced, non-custodial Solana meme coin app. Blocks avoidable losses and enforces discipline. No check removes all risk.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col overflow-x-clip font-sans" suppressHydrationWarning>
        <WalletProviders>
          <header className="sticky top-0 z-40 border-b border-border/80 bg-white/85 shadow-[0_1px_0_rgb(15_23_42/0.04),0_12px_32px_-24px_rgb(30_64_175/0.55)] backdrop-blur-xl dark:bg-background/80 dark:shadow-none">
            <div className="mx-auto flex h-14 w-full max-w-6xl min-w-0 items-center gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6 lg:px-8">
              <MobileNav />
              <Link href="/" className="min-w-0 truncate text-[15px] font-semibold tracking-tight">
                Meme Guard
              </Link>
              <OfficialDomain />
              <DesktopNav />
              <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
                <LiveStatus className="hidden xl:inline-flex" />
                <div className="hidden sm:block">
                  <ThemeToggle />
                </div>
                <NotificationBell />
                <WalletButton />
              </div>
            </div>
          </header>
          <RegimeBanner />
          <RiskDisclosure />
          <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 py-8 font-sans sm:px-6 sm:py-12 lg:px-8 lg:py-16">{children}</main>
          <footer className="border-t border-border px-4 py-8 text-center font-sans text-xs leading-relaxed text-muted-foreground sm:px-6 lg:px-8">
            Non-custodial. Meme Guard never holds funds, seed phrases or private keys. Risk-reduced, not risk-free.{" "}
            <Link href="/onboarding" className="underline underline-offset-2">
              Onboarding
            </Link>
            {" · "}
            <Link href="/legal" className="underline underline-offset-2">
              Legal
            </Link>
          </footer>
        </WalletProviders>
      </body>
    </html>
  );
}
