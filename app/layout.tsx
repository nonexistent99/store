import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Kng Store",
  description: "Assinatura individual de tecnologia e IA com preco abaixo do mercado, checkout PIX e suporte rapido.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>
        {children}
      </body>
    </html>
  );
}
