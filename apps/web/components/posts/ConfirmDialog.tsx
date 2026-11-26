"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import StampSeal from "@/components/StampSeal";
import { btnPrimary, btnSecondary } from "@/lib/ui";

/**
 * The confirmation every publish goes through, now or scheduled: a seal is pressed, the exact content is shown,
 * and nothing happens until the person says yes. Escape or a click outside cancels.
 */
export default function ConfirmDialog({ open, title, subtitle, confirmLabel, confirmDisabled, busy, onConfirm, onCancel, children }: {
  open: boolean; title: string; subtitle: string; confirmLabel: string; confirmDisabled?: boolean; busy?: boolean;
  onConfirm: () => void; onCancel: () => void; children: ReactNode;
}) {
  const reduce = useReducedMotion();
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onCancel(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-[color-mix(in_srgb,var(--bg)_70%,black_30%)]/80 p-4 backdrop-blur-sm sm:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => !busy && onCancel()}>
          <motion.div role="dialog" aria-modal="true" aria-labelledby="confirm-title" initial={reduce ? false : { y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 12, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 32 }} onClick={(e) => e.stopPropagation()} className="max-h-[90vh] w-full max-w-lg space-y-5 overflow-y-auto rounded-3xl border border-[var(--line-strong)] bg-surface p-5 shadow-[var(--shadow)] sm:p-8">
            <div className="flex items-center gap-4">
              <StampSeal />
              <div><h2 id="confirm-title" className="text-2xl">{title}</h2><p className="text-sm text-muted">{subtitle}</p></div>
            </div>
            <hr className="rule" />
            {children}
            <div className="flex flex-wrap justify-end gap-3">
              <button ref={cancelRef} type="button" className={btnSecondary} disabled={busy} onClick={onCancel}>Cancel</button>
              <button type="button" className={btnPrimary} disabled={busy || confirmDisabled} onClick={onConfirm}>{busy ? "Working…" : confirmLabel}</button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
