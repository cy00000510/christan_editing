import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/components/GoogleAuth";

export const metadata: Metadata = {
  title: "기독교 원고 교정실",
  description: "맞춤법·문체·기독교 용어 교열",
  icons: { icon: '/favicon.ico' },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko">
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
