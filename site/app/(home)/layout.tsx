import { SkipLink } from "@/components/skip-link";
import { HomeLayout } from "fumadocs-ui/layouts/home";
import type { ReactNode } from "react";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <SkipLink target="content" />
      <HomeLayout
        nav={{ title: "singularrag" }}
        links={[
          { text: "Docs", url: "/docs" },
          { text: "GitHub", url: "https://github.com/bromso/singularrag" },
        ]}
      >
        {children}
      </HomeLayout>
    </>
  );
}
