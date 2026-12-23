import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Job tracker",
  description: "An agent that searches the web for jobs that fit you and saves them to Excel.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
