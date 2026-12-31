import { RootProvider } from "fumadocs-ui/provider/next";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./global.css";

export const metadata: Metadata = {
  title: { template: "%s · singularrag", default: "singularrag" },
  description: "A local, model-optional tool for a person understanding a corpus.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <RootProvider
          search={{ options: { type: "static", api: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/search` } }}
        >
          {children}
        </RootProvider>
      </body>
    </html>
  );
}
