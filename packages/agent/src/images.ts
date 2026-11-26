import fs from "node:fs";
import sharp from "sharp";

export interface ModelImage { media_type: "image/jpeg"; data: string; approxTokens: number }

/** Downscale to <=1024px wide JPEG for the model. Originals stay untouched for posting. */
export async function downscaleForModel(file: string, maxWidth = 1024): Promise<ModelImage> {
  const { data, info } = await sharp(fs.readFileSync(file)).resize({ width: maxWidth, withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer({ resolveWithObject: true });
  return { media_type: "image/jpeg", data: data.toString("base64"), approxTokens: Math.ceil((info.width * info.height) / 750) };
}

/** Pick up to `max` items spread across the list (first, then evenly spaced). */
export function pickForModel<T>(items: T[], max = 4): T[] {
  if (items.length <= max) return items;
  return Array.from({ length: max }, (_, i) => items[Math.round((i * (items.length - 1)) / (max - 1))]!);
}
