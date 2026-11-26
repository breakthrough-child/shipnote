"use client";
import dynamic from "next/dynamic";

const SealScene = dynamic(() => import("./SealScene"), { ssr: false });

export default function SealStill() {
  return (
    <div id="seal-capture" style={{ width: 900, height: 900, background: "transparent" }}>
      <SealScene still />
    </div>
  );
}
