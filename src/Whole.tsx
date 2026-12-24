// The cover of what's playing on the whole screen, black beside it. It grows out of its place in now
// playing and goes back there. All that moves is moved by the graphics card, so nothing hum does
// meanwhile makes it stutter.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { currentMonitor } from "@tauri-apps/api/window";
import { inApp } from "./api";
import { covered } from "./awake";
import { Cover, dots, largest } from "./bits";
import { justLeft } from "./Drift";
import { win } from "./look";
import { Melting } from "./melt";
import { still } from "./motion";
import { idOf, useShown } from "./scene";
import { get, set, use } from "./store";

const IN = 640, OUT = 520, SOFT = "cubic-bezier(.45,.05,.15,1)", DIP = 180;
/** A Mac moves its windows to full screen itself, and takes its time over it. */
const mac = /Mac/.test(navigator.userAgent);

let leave: (() => void) | null = null;
export const closeWhole = () => leave?.();
export function openWhole() {
  const s = get();
  if (!s.whole && s.now && !s.drift && !justLeft() && s.shown?.image_key) set({ whole: true, menu: null });
}

/** Kept, or the browser would let go of it again. */
const warmed: HTMLImageElement[] = [];
/** Lies on the cover in now playing. The large picture is fetched as soon as the mouse is there. */
export function Enlarge() {
  const warm = () => {
    const k = get().shown?.image_key;
    if (k) (warmed[0] = Object.assign(new Image(), { src: largest(k) })).decode().catch(() => {});
  };
  return <button className="enlarge" aria-label="Cover full screen" onPointerEnter={warm} onClick={openWhole} />;
}

type Box = { x: number; y: number; w: number; h: number };
const boxOf = (el: Element): Box => (({ left: x, top: y, width: w, height: h }) => ({ x, y, w, h }))(el.getBoundingClientRect());
/** The largest square in the middle of a screen that's `x`, `y` away from the window's own corner. */
const fit = (w: number, h: number, x = 0, y = 0): Box => {
  const side = Math.min(w, h);
  return { x: x + (w - side) / 2, y: y + (h - side) / 2, w: side, h: side };
};
/** Waits for something, but not for ever: the system could be slow to answer about the window. */
const within = <T,>(ms: number, p: Promise<T>) => Promise.race([p.catch(() => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);
const frame = () => new Promise((r) => requestAnimationFrame(r));

/** Whether the window fills its screen, and where that screen is, seen from the window. */
async function around() {
  if (!inApp) return;
  const w = await win(), [full, max, at, screen] = await Promise.all([w.isFullscreen(), w.isMaximized(), w.innerPosition(), currentMonitor()]);
  const by = screen?.scaleFactor ?? devicePixelRatio;
  return { full, max, screen: screen && { x: (screen.position.x - at.x) / by, y: (screen.position.y - at.y) / by, w: screen.size.width / by, h: screen.size.height / by } };
}
/** Done once the page has its new size, too. */
async function fill(on: boolean) {
  let last = 0;
  const heard = () => (last = performance.now()), quiet = mac ? 200 : 50, most = performance.now() + (mac ? 1800 : 700);
  addEventListener("resize", heard);
  try {
    await within(700, win().then((w) => w.setFullscreen(on)));
    while (performance.now() < most && !(last && performance.now() - last > quiet)) await frame();
  } finally {
    removeEventListener("resize", heard);
  }
  await frame();
}

/** The cover in now playing, and how it lies there. */
function home() {
  const el = document.querySelector<HTMLElement>('.now [data-melt^="cover "]:not(.ghost)'), img = el?.querySelector("img");
  if (!el || !img || !el.offsetWidth) return;
  const { borderRadius, boxShadow } = getComputedStyle(el);
  return { r: boxOf(el), src: img.currentSrc || img.src, round: borderRadius.includes("%") ? borderRadius : `${((parseFloat(borderRadius) || 0) / el.offsetWidth) * 100}%`, shadow: boxShadow };
}
type Home = NonNullable<ReturnType<typeof home>>;

/** A cover on its way. It's as large as the screen from the start and only drawn smaller, so it lands
 *  sharp. The round corners and the shadow of the small one lie under the square large one. */
function traveller(into: HTMLElement, big: Box, h: Home, src: string) {
  const el = document.createElement("div"), shade = document.createElement("i"), round = document.createElement("div"), line = document.createElement("i"), square = document.createElement("div");
  const at = (r: Box) => `translate(${r.x - big.x}px, ${r.y - big.y}px) scale(${r.w / big.w}, ${r.h / big.h})`, pic = (src: string) => Object.assign(new Image(), { src });
  el.className = "traveller";
  Object.assign(el.style, { left: `${big.x}px`, top: `${big.y}px`, width: `${big.w}px`, height: `${big.h}px` });
  shade.style.boxShadow = h.shadow.replace(/(-?[\d.]+)px/g, (_, n) => `${(n * big.w) / h.r.w}px`);
  shade.style.borderRadius = round.style.borderRadius = h.round;
  // The fine line around it, one pixel wide where it starts.
  line.style.boxShadow = `inset 0 0 0 ${big.w / h.r.w}px rgba(255, 255, 255, 0.22)`;
  round.append(pic(h.src), line);
  square.append(pic(h.src));
  el.append(shade, round, square);
  into.append(el);
  const fine = pic(src);
  let gone = false;
  const sharp = fine.decode().then(() => {
    if (gone) return;
    square.append(fine);
    fine.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
  }, () => {});
  return {
    el, sharp,
    /** Large on the way in, small on the way out. */
    async go(from: Box, to: Box, larger: boolean, ms: number) {
      const time = { duration: ms, fill: "both" as const }, ends = larger ? [0, 1] : [1, 0], [a, b] = larger ? [0.3, 0.75] : [0.15, 0.6], was = larger ? 0 : Number(getComputedStyle(square).opacity);
      square.animate([{ opacity: was }, { opacity: was, offset: a }, { opacity: ends[1], offset: b }, { opacity: ends[1] }], time);
      shade.animate([{ opacity: ends[1] }, { opacity: ends[0] }], time);
      await el.animate([{ transform: at(from) }, { transform: at(to) }], { ...time, easing: SOFT }).finished.catch(() => {});
    },
    place: (r: Box) => ((el.style.transform = at(r)), (square.style.opacity = "1"), (shade.style.opacity = "0")),
    remove: () => ((gone = true), el.remove()),
  };
}

export function Whole() {
  const n = useShown(), next = use((s) => s.queue.slice(1, 3).map((i) => i.image_key).join("|")), drift = use((s) => !!s.drift);
  const root = useRef<HTMLDivElement>(null), veil = useRef<HTMLDivElement>(null), frameOf = useRef<HTMLDivElement>(null);
  const [there, setThere] = useState(false), [touched, setTouched] = useState(false), [size] = useState(dots);

  useLayoutEffect(() => {
    const page = document.documentElement, box = root.current!, dark = veil.current!, before = document.activeElement as HTMLElement | null, ms = (n: number) => (still() ? 0 : n);
    const cover = () => frameOf.current!.querySelector(".cover")!, src = () => largest(get().shown?.image_key ?? "");
    let on: ReturnType<typeof traveller> | undefined, mine = false, dips = false, off = { x: 0, y: 0 }, leaving = false, gone = false, changing: Promise<unknown> = Promise.resolve();
    const resize = (to: boolean) => ((mine = to), (changing = fill(to).catch(() => {})));
    const fade = (to: number, time: number, how = "ease-in-out") => {
      const from = getComputedStyle(dark).opacity;
      dark.getAnimations().forEach((a) => a.cancel());
      dark.style.opacity = String(to);
      return dark.animate([{ opacity: from }, { opacity: to }], { duration: time, easing: how }).finished.catch(() => {});
    };
    const end = () => {
      if (gone) return;
      delete page.dataset.whole;
      set({ whole: false });
    };
    box.focus({ preventScroll: true });

    const open = async () => {
      const h = home(), a = await within(250, around());
      if (gone || leaving) return;
      const goes = !!a && !a.full;
      // Filling the screen but for the taskbar, only that has to make way at the end. From anywhere
      // else the window jumps, and that's done in the dark.
      dips = goes && !a.max && !mac;
      if (dips) {
        await fade(1, ms(DIP));
        if (gone || leaving) return;
        await resize(true);
      }
      if (gone || leaving) return;
      if (goes && !mac && !dips && a.screen) off = a.screen;
      const to = goes && !mac && !dips && a.screen ? fit(a.screen.w, a.screen.h, a.screen.x, a.screen.y) : fit(innerWidth, innerHeight);
      if (h) {
        page.dataset.whole = "in";
        on = traveller(box, to, h, src());
        // The window's corner has moved to that of the screen by now, but it still starts where it was seen.
        const from = dips && a?.screen ? { ...h.r, x: h.r.x - a.screen.x, y: h.r.y - a.screen.y } : h.r;
        if (dips) on.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms(200) });
        else void fade(1, ms(IN * 0.7));
        await on.go(from, to, true, ms(IN));
      } else await fade(1, ms(DIP));
      if (gone || leaving) return;
      if (goes && !mac && !dips) await resize(true);
      if (gone || leaving) return;
      // The real one takes over once it has the same picture.
      await within(400, Promise.all([on?.sharp, cover().querySelector("img")?.decode()]));
      if (gone || leaving) return;
      setThere(true);
      page.dataset.whole = "on";
      await frame();
      await frame();
      if (!leaving) (on?.remove(), (on = undefined));
      if (goes && mac && !leaving && !gone) await resize(true);
    };

    const close = async () => {
      if (leaving) return;
      leaving = true;
      const shown = !on;
      await changing;
      if (gone) return;
      setTouched(false);
      if (!on && !page.dataset.whole) return void (mine && (await resize(false)), await fade(0, ms(DIP)), end());
      page.dataset.whole = "in";
      if (dips) {
        // Out the way it came in: through the dark.
        await Promise.all([on?.el, frameOf.current].map((el) => el?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms(DIP), fill: "forwards" }).finished.catch(() => {})));
        await resize(false);
        delete page.dataset.whole;
        await fade(0, ms(260));
        return end();
      }
      if (mac && mine) await resize(false);
      let from = on ? boxOf(on.el) : boxOf(cover());
      const h = home();
      if (!on && h) {
        on = traveller(box, from, h, src());
        on.place(from);
        await within(150, on.sharp);
        await frame();
      }
      setThere(false);
      if (!mac && mine) {
        // The taskbar comes back first. The cover stays where it is on the screen meanwhile.
        await resize(false);
        if (shown && (off.x || off.y)) on?.place((from = { ...from, x: from.x + off.x, y: from.y + off.y }));
      }
      if (gone) return;
      const to = home() ?? h;
      void fade(0, ms(OUT * 0.8));
      if (on && to) await on.go(from, to.r, false, ms(OUT));
      end();
    };
    leave = () => void close();
    void open();
    return () => {
      gone = true;
      leave = null;
      delete page.dataset.whole;
      on?.remove();
      if (mine) void changing.then(() => fill(false)).catch(() => {});
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  // Nothing under it is drawn while it can't be seen.
  useEffect(() => {
    covered(there && !drift);
    return () => covered(false);
  }, [there, drift]);

  const ahead = useRef<HTMLImageElement[]>([]);
  useEffect(() => void (ahead.current = next.split("|").filter(Boolean).map((k) => Object.assign(new Image(), { src: largest(k) }))), [next]);

  // Nothing playing any more: there's nothing to show.
  const some = !!n?.image_key;
  useEffect(() => void (some || closeWhole()), [some]);

  useEffect(() => {
    let t = 0, from: [number, number] | undefined;
    const move = (e: PointerEvent) => {
      from ??= [e.screenX, e.screenY];
      if (Math.hypot(e.screenX - from[0], e.screenY - from[1]) < 6) return;
      from = [e.screenX, e.screenY];
      setTouched(true);
      clearTimeout(t);
      t = window.setTimeout(() => setTouched(false), 2000);
    };
    addEventListener("pointermove", move);
    return () => (removeEventListener("pointermove", move), clearTimeout(t));
  }, []);

  return (
    <div ref={root} className={`wholescreen ${touched ? "touched" : ""} ${there ? "there" : ""}`} role="dialog" aria-label="Cover full screen. Click to go back" tabIndex={-1} onClick={closeWhole} onContextMenu={(e) => (e.preventDefault(), closeWhole())}>
      <div className="veil" ref={veil} />
      <div className="wholecover" ref={frameOf}>
        <Melting k={idOf(n)} box={() => frameOf.current} />
        <Cover k={n?.image_key} size={size} now />
      </div>
    </div>
  );
}
