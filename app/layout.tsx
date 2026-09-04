import type { Metadata } from "next";

import { GoogleAnalytics } from "@/components/google-analytics";
import { MetaPixel } from "@/components/meta-pixel";

import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://kngstores.netlify.app"),
  title: "KNG Store | Planos Claude Code com limites claros",
  description: "Compare planos KNG para Claude Code, pague no PIX e receba orientação de ativação com suporte em português.",
  applicationName: "KNG Store",
  icons: { icon: "/kng-logo.jpg", apple: "/kng-logo.jpg" },
  openGraph: {
    title: "Mais Claude Code. Menos custo. Limites claros.",
    description: "Planos KNG com pagamento no PIX e suporte em português.",
    siteName: "KNG Store",
    locale: "pt_BR",
    type: "website",
    images: [{ url: "/kng-logo.jpg", width: 1024, height: 1024, alt: "KNG Store" }],
  },
  twitter: { card: "summary_large_image", title: "KNG Store", description: "Planos Claude Code com limites claros.", images: ["/kng-logo.jpg"] },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>
        {children}
        <MetaPixel />
        <GoogleAnalytics />
      </body>
    </html>
  );
}
