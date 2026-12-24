# Puts stills side by side (or in a grid) with a label on each: python scripts/picsheet.py out.png [--cols N] [--width W] label=path ...
import sys
from PIL import Image, ImageDraw, ImageFont

args = sys.argv[1:]
out = args.pop(0)
cols = 2
width = 1280
items = []
while args:
    a = args.pop(0)
    if a == '--cols':
        cols = int(args.pop(0))
    elif a == '--width':
        width = int(args.pop(0))
    else:
        label, path = a.split('=', 1)
        items.append((label, path))
try:
    font = ImageFont.truetype('arial.ttf', 26)
except OSError:
    font = ImageFont.load_default()
tiles = []
for label, path in items:
    im = Image.open(path).convert('RGB')
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    d = ImageDraw.Draw(im)
    box = d.textbbox((0, 0), label, font=font)
    d.rectangle((0, 0, box[2] + 24, box[3] + 18), fill=(0, 0, 0))
    d.text((12, 8), label, fill=(255, 255, 255), font=font)
    tiles.append(im)
rows = (len(tiles) + cols - 1) // cols
heights = [max(t.height for t in tiles[r * cols:(r + 1) * cols]) for r in range(rows)]
sheet = Image.new('RGB', (cols * width + (cols - 1) * 8, sum(heights) + (rows - 1) * 8), (16, 16, 16))
y = 0
for r in range(rows):
    for c, t in enumerate(tiles[r * cols:(r + 1) * cols]):
        sheet.paste(t, (c * (width + 8), y))
    y += heights[r] + 8
sheet.save(out)
print(out, sheet.size)
