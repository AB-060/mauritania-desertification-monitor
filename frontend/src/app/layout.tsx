import type { Metadata } from "next";
import { JetBrains_Mono, Share_Tech_Mono } from "next/font/google";
import "./globals.css";

const jetbrains = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
});

const shareTech = Share_Tech_Mono({
  variable: "--font-share-tech",
  weight: "400",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SAHEL-SAT // MRT-OSINT",
  description: "Mauritania vegetation & desertification monitoring — Sentinel-2 / Google Earth Engine",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${jetbrains.variable} ${shareTech.variable} h-full antialiased`}>
      <body className="h-full">
        {children}
        <div className="crt-overlay" aria-hidden />
      </body>
    </html>
  );
}
