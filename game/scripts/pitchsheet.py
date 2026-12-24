# Contact sheets and before/after pairs for the pitch helper's views.
#   python scripts/pitchsheet.py sheet <dir> <out.png> [cols] [thumb width] [name,name,...]
#   python scripts/pitchsheet.py pairs <before dir> <after dir> <out dir>
import os
import sys
from PIL import Image, ImageDraw, ImageFont


def font(size):
    try:
        return ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', size)
    except OSError:
        return ImageFont.load_default()


def label(img, text, size=18):
    d = ImageDraw.Draw(img)
    f = font(size)
    w = d.textlength(text, font=f)
    d.rectangle([0, 0, w + 16, size + 12], fill=(0, 0, 0))
    d.text((8, 4), text, fill=(255, 255, 255), font=f)


def sheet(src, out, cols=4, tw=640, names=None):
    files = sorted(f for f in os.listdir(src) if f.endswith('.png'))
    if names:
        files = [n + '.png' for n in names if os.path.exists(os.path.join(src, n + '.png'))]
    ims = []
    for f in files:
        im = Image.open(os.path.join(src, f)).convert('RGB')
        th = round(im.height * tw / im.width)
        im = im.resize((tw, th), Image.LANCZOS)
        label(im, f[:-4], 16)
        ims.append(im)
    if not ims:
        return
    th = ims[0].height
    rows = (len(ims) + cols - 1) // cols
    canvas = Image.new('RGB', (cols * tw, rows * th), (12, 12, 12))
    for i, im in enumerate(ims):
        canvas.paste(im, ((i % cols) * tw, (i // cols) * th))
    canvas.save(out)
    print(out, canvas.size)


def pairs(before, after, out):
    os.makedirs(out, exist_ok=True)
    for f in sorted(os.listdir(after)):
        if not f.endswith('.png') or not os.path.exists(os.path.join(before, f)):
            continue
        a = Image.open(os.path.join(before, f)).convert('RGB')
        b = Image.open(os.path.join(after, f)).convert('RGB')
        if a.size != b.size:
            a = a.resize(b.size, Image.LANCZOS)
        label(a, 'before')
        label(b, 'after')
        canvas = Image.new('RGB', (a.width + b.width + 8, b.height), (12, 12, 12))
        canvas.paste(a, (0, 0))
        canvas.paste(b, (a.width + 8, 0))
        canvas.save(os.path.join(out, f))
    print('pairs ->', out)


if sys.argv[1] == 'sheet':
    sheet(sys.argv[2], sys.argv[3], int(sys.argv[4]) if len(sys.argv) > 4 else 4, int(sys.argv[5]) if len(sys.argv) > 5 else 640,
          sys.argv[6].split(',') if len(sys.argv) > 6 else None)
else:
    pairs(sys.argv[2], sys.argv[3], sys.argv[4])
