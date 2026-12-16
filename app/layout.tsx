import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./pocket-ui.css";
export const metadata: Metadata = {
  title: "Учебный продукт",
  description: "Курс технической грамотности",
};

export const viewport: Viewport = {
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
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
