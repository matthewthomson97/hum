// Looking at the cover, the window, and whether anyone is there.
import { invoke } from "@tauri-apps/api/core";
import { art, inApp } from "./api";
import type { Backdrop } from "./logic";

export const win = () => import("@tauri-apps/api/window").then((m) => m.getCurrentWindow());

/** What's behind the glass: the cover blurred and dimmed. Done once, on a small picture: left to the
 *  page, the blur is worked out again for every frame anything moves on top of it. */
export function washed(img: HTMLImageElement, { dim, tint, pools }: Backdrop) {
  const c = document.createElement("canvas"), x = c.getContext("2d")!, size = 160, out = 40;
  c.width = c.height = size;
  x.filter = `blur(9px) saturate(1.25) brightness(${dim})`;
  // The first is larger, so that the blur has something to take in past the edges.
  x.drawImage(img, -out, -out, size + 2 * out, size + 2 * out);
  x.drawImage(img, 0, 0, size, size);
  x.filter = "none";
  x.fillStyle = tint;
  x.fillRect(0, 0, size, size);
  x.globalCompositeOperation = "screen";
  // One low on the right and one high on the left, where a wide window shows them too.
  pools.forEach((colour, n) => {
    const [a, b, r] = n ? [14, 50, 46] : [138, 106, 66], g = x.createRadialGradient(a, b, 0, a, b, r);
    for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, colour.replace(/[\d.]+\)$/, (v) => `${(parseFloat(v) * (1 + Math.cos((Math.PI * i) / 8))) / 2})`));
    x.fillStyle = g;
    x.fillRect(0, 0, size, size);
  });
  try { return c.toDataURL("image/png"); } catch { return ""; }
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
