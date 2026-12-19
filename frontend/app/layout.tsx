import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "RADAR BRD · Poznań",
  description: "Analiza przypadków SOR i obsługa spraw BRD",
};
export default function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pl">
      <body>{children}</body>
    </html>
  );
}
