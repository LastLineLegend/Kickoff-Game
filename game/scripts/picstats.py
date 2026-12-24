# Picture numbers for the light and grade work: python scripts/picstats.py <image> [<image> ...]
# For each still: whole-picture luma percentiles and saturation, then the same for turf (green hues), sky (blue hues
# in the upper half) and neutral structure (low saturation), found by hue so like cameras compare without hand boxes.
# Luma is Rec.709 on display values (0-1); saturation is HSV.
import sys
import numpy as np
from PIL import Image


def stats(path):
    im = np.asarray(Image.open(path).convert('RGB')).astype(np.float32) / 255.0
    h, w, _ = im.shape
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    mx = im.max(-1)
    mn = im.min(-1)
    luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    sat = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0)
    d = np.maximum(mx - mn, 1e-5)
    hue = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    yy = np.linspace(0, 1, h)[:, None] * np.ones((1, w))
    out = {}

    def put(name, mask):
        n = int(mask.sum())
        if n < 500:
            out[name] = None
            return
        l = luma[mask]
        s = sat[mask]
        p = np.percentile(l, [2, 10, 50, 90, 98])
        lo = l <= p[1]
        hi = l >= p[3]
        out[name] = dict(share=n / (h * w), p2=p[0], p10=p[1], p50=p[2], p90=p[3], p98=p[4], mean=l.mean(), sd=l.std(),
                         sat=s.mean(), satLo=s[lo].mean(), satHi=s[hi].mean(),
                         rgb=tuple(im[mask].mean(0)))

    put('all', np.ones_like(luma, bool))
    put('turf', (hue > 70) & (hue < 165) & (sat > 0.10) & (yy > 0.35))
    put('sky', (hue > 195) & (hue < 250) & (sat > 0.25) & (yy < 0.5) & (luma > 0.25))
    put('neutral', (sat < 0.12) & (yy < 0.75))
    put('upper', yy < 0.5)
    return out


def fmt(name, d):
    if d is None:
        return f'  {name:8s} (none)'
    rgb = ' '.join(f'{int(c * 255):3d}' for c in d['rgb'])
    return (f"  {name:8s} share {d['share']:.2f}  luma p2 {d['p2']:.2f} p10 {d['p10']:.2f} p50 {d['p50']:.2f} p90 {d['p90']:.2f} "
            f"p98 {d['p98']:.2f} sd {d['sd']:.2f}  sat {d['sat']:.2f} (dark {d['satLo']:.2f}, bright {d['satHi']:.2f})  rgb {rgb}")


for path in sys.argv[1:]:
    print(path)
    for k, v in stats(path).items():
        print(fmt(k, v))
