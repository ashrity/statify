import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { HowItWorks } from "@/components/HowItWorks";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Statify - NFL player prop projections",
  description:
    "Weekly NFL player prop projections built from usage and efficiency, measured against the sportsbook line.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <HowItWorks />
      </body>
    </html>
  );
}
