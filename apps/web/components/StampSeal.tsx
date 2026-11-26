"use client";
import { motion, useReducedMotion } from "framer-motion";
import { SealMark } from "./SealMark";

/** A seal pressed onto the page: drops in, settles, and sends out a faint ring. Static under reduced motion. */
export default function StampSeal({ size = 72 }: { size?: number }) {
  const reduce = useReducedMotion();
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }} aria-hidden>
      {!reduce && (
        <motion.span
          className="absolute inset-0 rounded-full border border-[var(--line-strong)]"
          initial={{ scale: 0.9, opacity: 0.7 }}
          animate={{ scale: 1.7, opacity: 0 }}
          transition={{ delay: 0.32, duration: 0.9, ease: "easeOut" }}
        />
      )}
      <motion.div
        initial={reduce ? false : { scale: 1.9, y: -34, rotate: -16, opacity: 0 }}
        animate={{ scale: 1, y: 0, rotate: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 420, damping: 22, mass: 0.9 }}
        style={{ width: size, height: size, filter: "drop-shadow(0 6px 8px rgb(0 0 0 / 0.25))" }}
      >
        <SealMark className="h-full w-full" />
      </motion.div>
    </div>
  );
}
