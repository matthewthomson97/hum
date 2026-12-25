// Looking at the cover, the window, and whether anyone is there.
import { invoke } from "@tauri-apps/api/core";
import { art, inApp } from "./api";
import type { Backdrop } from "./logic";
import { mac } from "./platform";
import { COARSE, COVER, REACH, washed, type Grid } from "./wash";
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
function ask<T>(what: Omit<Ask, "id">) {
  painter ??= new Worker(new URL("./wash.worker.ts", import.meta.url), { type: "module" });
  const id = ++asked, p = painter;
  return new Promise<T>((ok, no) => {
    const done = (f: () => void) => (p.removeEventListener("message", heard), p.removeEventListener("error", failed), f());
    const heard = ({ data }: MessageEvent<{ id: number; made: T }>) => data.id === id && done(() => ok(data.made));
    const failed = () => done(no);
    p.addEventListener("message", heard);
    p.addEventListener("error", failed);
    p.postMessage({ id, ...what });
  });
}
/** Has it painted, once for each cover and window size: then it only lies there. */
export const paint = (grid: Grid, w: number, h: number) => ask<ImageBitmap>({ grid, w, h, scale: devicePixelRatio, reach });
/** How far the fine pattern has to go here. */
export const reach = mac ? REACH.turned : REACH.asGiven;
/** The fine pattern by itself. */
export const pattern = () => ask<Float32Array>({});

/** Tells how many dots the screen has for an element, now and when that changes. One more or less, and
 *  the fine pattern would smear. On a Mac only the size in pixels is told of, and that stays the same
 *  when the window goes to a screen with bigger or smaller dots, so that's watched for as well. */
export function eachDot(el: Element, tell: (w: number, h: number) => void) {
  const o = new ResizeObserver(([e]) => {
    const d = e.devicePixelContentBoxSize?.[0];
    tell(d?.inlineSize ?? Math.round(e.contentRect.width * devicePixelRatio), d?.blockSize ?? Math.round(e.contentRect.height * devicePixelRatio));
  });
  const watch = () => {
    o.disconnect();
    try { o.observe(el, { box: "device-pixel-content-box" }); } catch { o.observe(el); }
  };
  let screen: MediaQueryList | undefined;
  const moved = () => {
    screen?.removeEventListener("change", moved);
    screen = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    screen.addEventListener("change", moved);
    watch();
  };
  moved();
  // The page isn't always told at once, or at all: the window itself knows.
  let gone = false, off: (() => void) | undefined, later = 0;
  if (mac && inApp) win().then((w) => w.onScaleChanged(() => (clearTimeout(later), (later = window.setTimeout(moved, 300))))).then((f) => (gone ? f() : (off = f)), () => {});
  return () => ((gone = true), clearTimeout(later), off?.(), screen?.removeEventListener("change", moved), o.disconnect());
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
let filled = false;
/** The Mac's three round buttons share their corner with "hum.": they come while the pointer is there.
 *  `full` is macOS's own full screen, where they come with the menu bar. `there` hears of both. */
export function roundButtons(full: boolean, there: (yes: boolean) => void) {
  if (!mac || !inApp) return;
  void invoke("lights", { on: full });
  if (full) return;
  let busy = false;
  const near = (e: PointerEvent) => {
    if (busy || filled || e.buttons || e.clientX >= 92 || e.clientY >= 44) return;
    busy = true;
    there(true);
    // The page hears nothing of a pointer over the buttons, so macOS says when it's gone.
    void invoke("by_lights").catch(() => {}).then(() => (busy = false, there(false)));
  };
  addEventListener("pointermove", near, { capture: true, passive: true });
  return () => removeEventListener("pointermove", near, { capture: true });
}

/** Fills the screen for a while, for Drift and the cover. A Mac would slide the window over to a desktop
 *  of its own for that, which takes about a second. So there it covers this one, menu bar and all. */
export async function fillScreen(on: boolean) {
  if (!mac && !(on ? await grows() : filled)) return (await win()).setFullscreen(on);
  const did = await invoke<boolean>("cover_screen", { on, ahead: false });
  filled = on && did;
  if (on && !did) await (await win()).setFullscreen(on);
}
/** On Windows a maximised window covers the taskbar in one step (see win.rs). The page is drawn as large
 *  as the screen before that, so nothing in it moves or comes late. */
async function grows() {
  const was = innerHeight;
  if (!(await invoke<boolean>("cover_screen", { on: true, ahead: true }).catch(() => false))) return false;
  const frame = () => new Promise((r) => (requestAnimationFrame(r), setTimeout(r, 100)));
  for (const most = performance.now() + 400; innerHeight === was && performance.now() < most; ) await frame();
  for (let n = 0; n < 4; n++) await frame();
  return true;
}
/** Whether it does, in either way. */
export const fillsScreen = async () => filled || (await win()).isFullscreen();

/** Seconds since anyone touched Hum, and since anyone touched the PC at all. */
export const alone = () => (performance.now() - touched) / 1000;
export const idle = async () => (inApp ? Math.min(alone(), await invoke<number>("idle")) : alone());
