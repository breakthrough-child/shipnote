import type { ReactNode } from "react";

export default function Prose({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <article className="mx-auto max-w-2xl space-y-6 [&_h2]:mt-10 [&_h2]:text-2xl [&_li]:ml-5 [&_li]:list-disc [&_li]:py-0.5 [&_p]:text-[1.02rem] [&_p]:leading-7 [&_ul]:space-y-1">
      <header className="space-y-2 border-b border-line pb-6"><h1 className="text-4xl sm:text-5xl">{title}</h1><p className="text-sm text-muted">Last updated {updated}</p></header>
      {children}
    </article>
  );
}
