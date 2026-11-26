import { execFileSync } from "node:child_process";
import fs from "node:fs";

export function hasFfmpeg(): boolean {
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; }
}

/** webm -> H.264 MP4 (yuv420p, faststart) */
export function toMp4(input: string, output: string): void {
  execFileSync("ffmpeg", ["-y", "-i", input, "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", output], { stdio: "ignore" });
}

/** JPEG frame sequence (NNNNN.jpg at `fps`) -> H.264 MP4, played back at 25fps. */
export function framesToMp4(dir: string, fps: number, output: string): void {
  execFileSync("ffmpeg", ["-y", "-framerate", String(fps), "-i", `${dir}/%05d.jpg`, "-vf", "scale=1280:800", "-r", "25", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output], { stdio: "ignore" });
}

/** Short GIF (first 12s, 800px, 10fps) using a generated palette. */
export function toGif(input: string, output: string): void {
  const vf = "fps=10,scale=800:-1:flags=lanczos";
  execFileSync("ffmpeg", ["-y", "-t", "12", "-i", input, "-filter_complex", `[0:v]${vf},split[a][b];[a]palettegen[p];[b][p]paletteuse`, output], { stdio: "ignore" });
  if (!fs.existsSync(output)) throw new Error("GIF not produced");
}
