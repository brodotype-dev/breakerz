import type { Metadata, Viewport } from "next";
import { Public_Sans, Roboto_Mono } from "next/font/google";
import "./globals.css";

const publicSans = Public_Sans({
  variable: "--font-public-sans",
  subsets: ["latin"],
});

const robotoMono = Roboto_Mono({
  variable: "--font-roboto-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "BreakIQ — Stop buying breaks blind.",
  description: "Every break you buy, in one place — research it, log it, learn from it.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "https://www.getbreakiq.com"),
  applicationName: "BreakIQ",
  appleWebApp: {
    capable: true,
    title: "BreakIQ",
    statusBarStyle: "black-translucent",
  },
  openGraph: {
    title: "BreakIQ — Stop buying breaks blind.",
    description: "The break terminal for collectors and pros. Research it, log it, learn from it.",
    type: "website",
    siteName: "BreakIQ",
  },
  twitter: {
    card: "summary_large_image",
    title: "BreakIQ — Stop buying breaks blind.",
    description: "The break terminal for collectors and pros. Research it, log it, learn from it.",
  },
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#fbfaf8",
  viewportFit: "cover",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    /* The font variables belong on <html>, not <body>.
       globals.css declares `--font-mono: var(--font-roboto-mono), …` under
       `:root, [data-theme]`. A custom property containing an unresolvable
       var() is substituted ONCE, at the element that declares it, and
       computes to the guaranteed-invalid value — which is then what
       inherits. With --font-roboto-mono scoped to <body>, --font-mono was
       invalid at :root and stayed empty all the way down, so `font-mono`,
       .t-meta, .t-mark and every .t-figure* rendered in the sans fallback.
       --font-sans was invalid the same way, so Public Sans never loaded
       either and <body> fell through to Tailwind's ui-sans-serif. */
    <html lang="en" className={`${publicSans.variable} ${robotoMono.variable}`}>
      <body className="antialiased">
        {children}
      </body>
    </html>
  );
}
