import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter, JetBrains_Mono, Share_Tech_Mono } from "next/font/google";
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

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex",
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SAHEL-SAT // MRT-OSINT",
  description: "Mauritania vegetation & desertification monitoring — Sentinel-2 / Google Earth Engine",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${jetbrains.variable} ${shareTech.variable} ${plexMono.variable} ${inter.variable} h-full antialiased`}>
      <body className="h-full">
        {children}
        <div className="crt-overlay" aria-hidden />
      </body>
    </html>
  );
}
