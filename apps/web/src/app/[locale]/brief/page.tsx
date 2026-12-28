import type { Metadata } from "next";
import { Suspense } from "react";
import { BriefClient } from "./BriefClient";

export const metadata: Metadata = {
  title: "Research brief · Ilm",
  description:
    "A source-first research brief with coverage, evidence, and open gaps.",
};

export default function BriefPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-4xl px-5 py-16 text-sm text-fg-muted">
          Loading brief…
        </div>
      }
    >
      <BriefClient />
    </Suspense>
  );
}
