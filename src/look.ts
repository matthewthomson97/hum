// Looking at the cover, the window, and whether anyone is there.
import { invoke } from "@tauri-apps/api/core";
import { art, inApp } from "./api";
import type { Backdrop } from "./logic";
import { COARSE, COVER, washed, type Grid } from "./wash";
import type { Ask } from "./wash.worker";

export const win = () => import("@tauri-apps/api/window").then((m) => m.getCurrentWindow());

/** What's behind the glass: the cover blurred and dimmed, or nothing if it can't be read. */
export function wash(img: HTMLImageElement, b: Backdrop): Grid | undefined {
  const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true })!, out = (COARSE - COVER) / 2;
  c.width = c.height = COARSE;
  x.imageSmoothingQuality = "high";
  // The first is larger, so that the blur has something to take in past the edges.
  x.drawImage(img, 0, 0, COARSE, COARSE);
  x.drawImage(img, out, out, COVER, COVER);
  try { return washed(x.getImageData(0, 0, COARSE, COARSE).data, b); } catch { return; }
}

let painter: Worker | undefined, asked = 0;
/** Has it painted, once for each cover and window size: then it only lies there. */
export function paint(grid: Grid, w: number, h: number, scale: number) {
  painter ??= new Worker(new URL("./wash.worker.ts", import.meta.url), { type: "module" });
  const id = ++asked, p = painter;
  return new Promise<ImageBitmap>((ok, no) => {
    const done = (f: () => void) => (p.removeEventListener("message", heard), p.removeEventListener("error", failed), f());
    const heard = ({ data }: MessageEvent<{ id: number; picture: ImageBitmap }>) => data.id === id && done(() => ok(data.picture));
    const failed = () => done(no);
    p.addEventListener("message", heard);
    p.addEventListener("error", failed);
    p.postMessage({ id, grid, w, h, scale } satisfies Ask);
  });
}

/** A cover as 12 by 12 pixels, to tell its colours by. */
export function pixels(key: string) {
  return new Promise<{ url: string; img: HTMLImageElement; px?: Uint8ClampedArray }>((ok, no) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = 12;
      const x = c.getContext("2d", { willReadFrequently: true })!;
      x.drawImage(img, 0, 0, 12, 12);
      try { ok({ url: img.src, img, px: x.getImageData(0, 0, 12, 12).data }); } catch { ok({ url: img.src, img }); }
    };
    img.onerror = no;
    img.src = art(key, 120);
  });
}

let touched = performance.now();
for (const e of ["pointermove", "pointerdown", "keydown", "wheel"]) addEventListener(e, () => (touched = performance.now()), { capture: true, passive: true });
/** Seconds since anyone touched Hum, and since anyone touched the PC at all. */
export const alone = () => (performance.now() - touched) / 1000;
export const idle = async () => (inApp ? Math.min(alone(), await invoke<number>("idle")) : alone());
