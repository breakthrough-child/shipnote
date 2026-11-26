import { notFound } from "next/navigation";
import SealStill from "@/components/landing/SealStill";

/** Used only to render public/seal-static.png (see scripts/render-seal.mjs). Hidden in production. */
export default function SealCapture() {
  if (process.env.NODE_ENV === "production") notFound();
  return <SealStill />;
}
