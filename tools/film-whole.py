# Which pictures of a film differ from the one before, and how: for film-whole.mjs.
import base64, io, subprocess, sys
import numpy as np
from PIL import Image

film, name = sys.argv[1:3]
w, h = map(int, subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", film], text=True).strip().split(",")[:2])
p = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-i", film, "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
last, kept, said = None, [], []
n = 0
while len(b := p.stdout.read(w * h * 3)) == w * h * 3:
    f = np.frombuffer(b, np.uint8).reshape(h, w, 3)
    s = f[::2, ::2].astype(np.int16)
    if last is not None:
        d = np.abs(s - last).max(axis=2)
        m = float(d.mean())
        if m > 0.05:
            ys, xs = np.nonzero(d > 12)
            box = (int(xs.min()) * 2, int(ys.min()) * 2, int(xs.max()) * 2, int(ys.max()) * 2) if len(xs) else None
            # The middle of the screen, a bar at the side, and the strip where the taskbar was.
            said.append(f"{n} {n / 60:.2f}s diff {m:.2f} box {box} mean {f.mean():.1f} left {f[h // 2, 6]} foot {f[h - 12, 40]} footmid {f[h - 12, w // 2]}")
            kept.append((n, f.copy()))
    last = s
    n += 1
print(name, w, h, n, "pictures")
print("\n".join(said))
for n, f in kept[-0:]:
    i = Image.fromarray(f)
    i.thumbnail((480, 480))
    o = io.BytesIO()
    i.save(o, "JPEG", quality=60)
    print(f"PIC {name}-{n:04d} {base64.b64encode(o.getvalue()).decode()}")
