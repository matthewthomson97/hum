// Looking at the cover, the window, and whether anyone is there.
import { invoke } from "@tauri-apps/api/core";
import { art, inApp } from "./api";

export const win = () => import("@tauri-apps/api/window").then((m) => m.getCurrentWindow());

/** A cover as 12 by 12 pixels, to tell its colours by. */
export function pixels(key: string) {
  return new Promise<{ url: string; px?: Uint8ClampedArray }>((ok, no) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = 12;
      const x = c.getContext("2d", { willReadFrequently: true })!;
      x.drawImage(img, 0, 0, 12, 12);
      try { ok({ url: img.src, px: x.getImageData(0, 0, 12, 12).data }); } catch { ok({ url: img.src }); }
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
