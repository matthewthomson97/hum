// Scroll bars show while somebody scrolls, and fade out shortly after. A list hum moves by itself,
// for the next song or on coming back to a page, keeps its bar hidden.
const KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", " "]);
const STAYS = 900, HAND = 400;

export function hideScrollbars() {
  const shown = new Map<HTMLElement, number>();
  let hand = -Infinity;
  const touched = () => void (hand = performance.now());
  addEventListener("wheel", touched, { capture: true, passive: true });
  addEventListener("touchmove", touched, { capture: true, passive: true });
  addEventListener("keydown", (e) => KEYS.has(e.key) && touched(), true);
  // The wheel pressed down, for scrolling by moving the mouse.
  addEventListener("pointerdown", (e) => e.button === 1 && touched(), true);
  addEventListener("scroll", (e) => {
    const el = e.target;
    if (!(el instanceof HTMLElement)) return;
    const was = shown.get(el);
    if (was === undefined && performance.now() - hand > HAND) return;
    clearTimeout(was);
    if (was === undefined) el.dataset.scrolls = "";
    shown.set(el, window.setTimeout(() => (shown.delete(el), delete el.dataset.scrolls), STAYS));
  }, { capture: true, passive: true });
}
