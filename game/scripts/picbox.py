# Mean colour and luma of boxes in a still: python scripts/picbox.py image name=x0,y0,x1,y1 ...
import sys
import numpy as np
from PIL import Image
im = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(np.float32)
for a in sys.argv[2:]:
    name, box = a.split('=')
    x0, y0, x1, y1 = map(int, box.split(','))
    c = im[y0:y1, x0:x1].reshape(-1, 3).mean(0)
    mx, mn = c.max(), c.min()
    print(f"{name:14s} rgb {c[0]:5.0f} {c[1]:5.0f} {c[2]:5.0f}  luma {(0.2126*c[0]+0.7152*c[1]+0.0722*c[2])/255:.2f}  sat {(mx-mn)/max(mx,1):.2f}")
