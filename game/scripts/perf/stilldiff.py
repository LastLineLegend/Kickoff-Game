# How far apart two sets of stills are (scripts/perf/stills.mjs): per still, the mean and the largest difference of a
# pixel (0-255), and the share of pixels more than 2 and more than 8 steps apart. --heat dir writes difference maps.
#   python3 scripts/perf/stilldiff.py dirA dirB [--heat outdir]
import sys, os
import numpy as np
from PIL import Image

a, b = sys.argv[1], sys.argv[2]
heat = sys.argv[sys.argv.index('--heat') + 1] if '--heat' in sys.argv else None
if heat: os.makedirs(heat, exist_ok=True)
for name in sorted(os.listdir(a)):
    if not name.endswith('.png') or not os.path.exists(os.path.join(b, name)): continue
    x = np.asarray(Image.open(os.path.join(a, name)).convert('RGB')).astype(np.int16)
    y = np.asarray(Image.open(os.path.join(b, name)).convert('RGB')).astype(np.int16)
    if x.shape != y.shape:
        print(f'{name}: sizes differ {x.shape} {y.shape}'); continue
    d = np.abs(x - y).max(axis=2)
    print(f'{name}: mean {d.mean():.3f}  max {d.max():3d}  >2: {(d > 2).mean() * 100:.3f}%  >8: {(d > 8).mean() * 100:.3f}%')
    if heat: Image.fromarray(np.clip(d * 16, 0, 255).astype(np.uint8)).save(os.path.join(heat, name))
