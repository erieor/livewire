import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Livewire Studio",
  description: "Developer studio where the canvas is the runtime",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
