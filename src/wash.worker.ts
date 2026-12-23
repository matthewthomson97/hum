// Paints the picture behind everything away from the page, which goes on moving meanwhile.
import { painted, speckle, type Grid } from "./wash";

/** Without a grid it's for the fine pattern alone. */
export type Ask = { id: number; grid?: Grid; w?: number; h?: number; scale?: number };
const answer = postMessage as (m: unknown, t?: Transferable[]) => void;
let fine: Float32Array | undefined;
onmessage = ({ data: { id, grid, w = 1, h = 1, scale = 1 } }: MessageEvent<Ask>) => {
  fine ??= speckle();
  if (!grid) return answer({ id, made: fine });
  const c = new OffscreenCanvas(w, h);
  c.getContext("2d", { alpha: false })!.putImageData(new ImageData(painted(grid, w, h, scale, fine), w, h), 0, 0);
  const made = c.transferToImageBitmap();
  answer({ id, made }, [made]);
};
