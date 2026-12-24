# Puts the stadium's before and after stills side by side: python scripts/stadiumpairs.py
import os, sys
from PIL import Image, ImageDraw
B, A, OUT = 'shots/vq/stadium/before', 'shots/vq/stadium/after', 'shots/vq/stadium/pairs'
os.makedirs(OUT, exist_ok=True)
names = [f[:-4] for f in sorted(os.listdir(A)) if f.endswith('.png') and os.path.exists(os.path.join(B, f))]
for n in names:
    b, a = Image.open(os.path.join(B, n + '.png')).convert('RGB'), Image.open(os.path.join(A, n + '.png')).convert('RGB')
    w, h = b.size
    im = Image.new('RGB', (w * 2 + 8, h), (0, 0, 0))
    im.paste(b, (0, 0)); im.paste(a, (w + 8, 0))
    d = ImageDraw.Draw(im)
    for x, t in ((0, 'before'), (w + 8, 'after')):
        d.rectangle((x, 0, x + 70, 18), fill=(0, 0, 0)); d.text((x + 6, 3), t, fill=(255, 255, 255))
    im.save(os.path.join(OUT, n + '.png'))
print('pairs', len(names), '->', OUT)
