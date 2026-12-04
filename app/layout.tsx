import type { Metadata } from "next";
import "./globals.css";
import "./pocket-ui.css";
export const metadata: Metadata = {
  title: "Учебный продукт",
  description: "Курс технической грамотности",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
