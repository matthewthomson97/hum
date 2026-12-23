// Paints the picture behind everything away from the page, which goes on moving meanwhile.
import { painted, speckle, type Grid } from "./wash";

export type Ask = { id: number; grid: Grid; w: number; h: number; scale: number };
let fine: Float32Array | undefined;
onmessage = ({ data: { id, grid, w, h, scale } }: MessageEvent<Ask>) => {
  const c = new OffscreenCanvas(w, h), dots = painted(grid, w, h, scale, (fine ??= speckle()));
  c.getContext("2d", { alpha: false })!.putImageData(new ImageData(dots, w, h), 0, 0);
  const picture = c.transferToImageBitmap();
  (postMessage as (m: unknown, t: Transferable[]) => void)({ id, picture }, [picture]);
};
