# Before | after pairs of the pad stills, side by side: python scripts/padpairs.py
import os
from PIL import Image, ImageDraw
B, A, OUT = 'shots/vq/pads/before/', 'shots/vq/pads/after/', 'shots/vq/pads/'
def pair(out, rows, crop=None, cw=800):
    cells = []
    for label, name in rows:
        for side, d in (('before', B), ('after', A)):
            im = Image.open(d + name + '.png').convert('RGB')
            if crop: im = im.crop(crop)
            im = im.resize((cw, round(cw * im.height / im.width)), Image.LANCZOS)
            dr = ImageDraw.Draw(im)
            t = f'{side}: {label}'
            dr.rectangle([0, 0, 10 + 6.5 * len(t), 18], fill=(0, 0, 0))
            dr.text((5, 3), t, fill=(255, 255, 255))
            cells.append(im)
    h = cells[0].height
    sheet = Image.new('RGB', (cw * 2, h * len(rows)), (20, 20, 20))
    for i, im in enumerate(cells): sheet.paste(im, ((i % 2) * cw, (i // 2) * h))
    sheet.save(OUT + out)
    print(OUT + out)
pair('pair_ready.png', [('big pad, ready', 'big_close_ready'), ('small pad, ready', 'small_close_ready'), ('big, from above', 'top_ready'), ('small, from above', 'top_small_ready')])
pair('pair_taken.png', [('big pad, just taken', 'big_close_taken'), ('small pad, just taken', 'small_close_taken'), ('big pad, back', 'big_close_back'), ('small pad, back', 'small_close_back')])
pair('pair_recharging.png', [('big, 3 s of 10', 'big_close_charge0.3'), ('big, 8 s of 10', 'big_close_charge0.8'), ('small, 1.2 s of 4', 'small_close_charge0.3'), ('small, 3.2 s of 4', 'small_close_charge0.8')])
pair('pair_distance_sun.png', [('big, 5 m, chase camera', 'big_5m_ready'), ('big, 20 m', 'big_20m_ready'), ('big (left) and small, 60 m', 'big_60m_ready'), ('small, 5 m', 'small_5m_ready'), ('small, 20 m', 'small_20m_ready'), ('small, 60 m', 'small_60m_ready')], crop=(400, 225, 1200, 675))
pair('pair_distance_shade.png', [('big, 5 m, under the roof', 'shade_big_5m_ready'), ('small, 5 m, under the roof', 'shade_small_5m_ready'), ('big, 20 m, under the roof', 'shade_20m_ready')], crop=(400, 225, 1200, 675))
pair('pair_distance_states.png', [('big, 5 m, 8 s of 10', 'big_5m_charge0.8'), ('small, 5 m, 3.2 s of 4', 'small_5m_charge0.8'), ('big, 20 m, just taken', 'big_20m_taken'), ('whole pitch, ready', 'pitch_ready'), ('whole pitch, 8 s of 10', 'pitch_charge0.8')])
