import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/hooks/useAuth";
import { Navbar } from "@/components/layout/Navbar";
import { NavigationProgress } from "@/components/layout/NavigationProgress";
import { PwaRegister } from "@/components/layout/PwaRegister";

export const metadata: Metadata = {
  title: "Krikbuzz Live — Real-Time Cricket Match Centre",
  description:
    "Live ball-by-ball cricket scoreboard, reconnect-safe WebSocket updates, over predictions, fan chat, and grounded Gemini AI commentary.",
  manifest: "/manifest.webmanifest",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#090d16] text-slate-100">
        <AuthProvider>
          <PwaRegister />
          <NavigationProgress />
          <Navbar />
          <main className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6">
            {children}
          </main>
        </AuthProvider>
      </body>
    </html>
  );
}
