# Tiles effect captures into one labelled sheet.
# python scripts/fxsheet.py out.png cols tileWidth "label=path[@x,y,w,h]" ...   (the optional part crops first)
import sys
from PIL import Image, ImageDraw, ImageFont

out, cols, tw = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
items = sys.argv[4:]
tiles = []
for it in items:
    label, path = it.split('=', 1)
    crop = None
    if '@' in path:
        path, c = path.split('@')
        crop = [int(v) for v in c.split(',')]
    im = Image.open(path).convert('RGB')
    if crop:
        im = im.crop((crop[0], crop[1], crop[0] + crop[2], crop[1] + crop[3]))
    th = round(im.height * tw / im.width)
    tiles.append((label, im.resize((tw, th), Image.LANCZOS)))
th = max(t[1].height for t in tiles)
rows = (len(tiles) + cols - 1) // cols
bar = 30
sheet = Image.new('RGB', (cols * tw + (cols + 1) * 6, rows * (th + bar + 6) + 6), (18, 20, 24))
d = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 17)
except Exception:
    font = ImageFont.load_default()
for i, (label, im) in enumerate(tiles):
    x = 6 + (i % cols) * (tw + 6)
    y = 6 + (i // cols) * (th + bar + 6)
    d.text((x + 6, y + 5), label, fill=(235, 238, 242), font=font)
    sheet.paste(im, (x, y + bar))
sheet.save(out)
print(out, sheet.size)
