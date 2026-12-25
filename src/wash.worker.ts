// Paints the picture behind everything away from the page, which goes on moving meanwhile.
import { painted, speckle, type Grid } from "./wash";

/** Without a grid it's for the fine pattern alone. */
export type Ask = { id: number; grid?: Grid; w?: number; h?: number; scale?: number; reach?: number };
const answer = postMessage as (m: unknown, t?: Transferable[]) => void;
let fine: Float32Array | undefined;
onmessage = ({ data: { id, grid, w = 1, h = 1, scale = 1, reach } }: MessageEvent<Ask>) => {
  fine ??= speckle();
  if (!grid) return answer({ id, made: fine });
  // A piece at a time: as one it would leave as much behind again as the picture takes, for each song.
  const c = new OffscreenCanvas(w, h), x = c.getContext("2d", { alpha: false })!;
  for (let y = 0; y < h; y += 96) {
    const rows = Math.min(96, h - y);
    x.putImageData(new ImageData(painted(grid, w, h, scale, fine, y, rows, reach), w, rows), 0, y);
  }
  const made = c.transferToImageBitmap();
  c.width = c.height = 1;
  answer({ id, made }, [made]);
};
