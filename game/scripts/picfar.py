# Far-end haze numbers for the kickoff view: python scripts/picfar.py <ours ko_kickoff.png> ...
# Median luma (0-255) of the far wall band, the far goal, the far stands behind it and the far turf, beside the
# reference frame shots/night/ref/s12_start.png (same spot, 1280x720). Boxes picked by eye for each picture.
import sys
import numpy as np
from PIL import Image
REF = dict(wall=[(240, 345, 590, 360), (715, 345, 1040, 360)], goal=[(590, 318, 705, 352)], stands=[(420, 235, 590, 325), (710, 235, 840, 325)],
           turf=[(300, 368, 1000, 385)], near=[(200, 640, 400, 700)])
OURS = dict(wall=[(240, 274, 550, 294), (690, 274, 1040, 294)], goal=[(560, 243, 688, 292)], stands=[(440, 162, 580, 236), (700, 162, 840, 236)],
            turf=[(300, 300, 1000, 318)], near=[(200, 640, 400, 700)])
def med(path, boxes):
    im = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    l = 0.2126 * im[..., 0] + 0.7152 * im[..., 1] + 0.0722 * im[..., 2]
    out = {}
    for k, bs in boxes.items():
        v = np.concatenate([l[y0:y1, x0:x1].ravel() for x0, y0, x1, y1 in bs])
        out[k] = (np.median(v), np.percentile(v, 10), np.percentile(v, 90))
    return out
def show(name, d):
    print(f'{name:40s} ' + '  '.join(f'{k} {v[0]:5.1f} ({v[1]:3.0f}-{v[2]:3.0f})' for k, v in d.items()))
show('reference s12_start', med('shots/night/ref/s12_start.png', REF))
for p in sys.argv[1:]:
    show(p[-40:], med(p, OURS))
