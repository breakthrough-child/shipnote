"use client";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { card } from "@/lib/ui";

export interface ProjectCard { id: string; name: string; status: "draft" | "approved" | "published"; summary: string; updated: string }

const chip: Record<ProjectCard["status"], string> = {
  draft: "border-line text-muted",
  approved: "border-primary text-primary",
  published: "border-success text-success",
};

export default function ProjectList({ projects }: { projects: ProjectCard[] }) {
  const reduce = useReducedMotion();
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {projects.map((p, i) => (
        <motion.li key={p.id} initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05, duration: 0.45, ease: [0.22, 0.8, 0.3, 1] }} whileHover={reduce ? undefined : { y: -2 }}>
          <Link href={`/projects/${p.id}`} className={`${card} block h-full no-underline transition hover:border-[var(--line-strong)]`}>
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-2xl text-text">{p.name}</h2>
              <span className={`mt-1 shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium ${chip[p.status]}`}>{p.status}</span>
            </div>
            <p className="mt-2 line-clamp-2 text-[0.95rem] text-muted">{p.summary || "No summary yet."}</p>
            <hr className="rule my-4" />
            <p className="text-xs text-muted">Updated {p.updated}</p>
          </Link>
        </motion.li>
      ))}
    </ul>
  );
}
