# Contact sheets of pad stills: python scripts/padsheet.py <out.png> <cols> <cell width> <label:file> ...
import sys
from PIL import Image, ImageDraw
out, cols, cw = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
items = [a.split('=', 1) for a in sys.argv[4:]]
ims = []
for label, path in items:
    crop = None
    if '@' in path:
        path, c = path.split('@')
        crop = [int(v) for v in c.split(',')]
    im = Image.open(path).convert('RGB')
    if crop: im = im.crop(crop)
    im = im.resize((cw, round(cw * im.height / im.width)), Image.LANCZOS)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 9 + 7 * len(label), 18], fill=(0, 0, 0))
    d.text((5, 3), label, fill=(255, 255, 255))
    ims.append(im)
ch = max(i.height for i in ims)
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (cols * cw, rows * ch), (20, 20, 20))
for i, im in enumerate(ims): sheet.paste(im, ((i % cols) * cw, (i // cols) * ch))
sheet.save(out)
