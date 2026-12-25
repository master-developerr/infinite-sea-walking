#!/usr/bin/env python3
"""Encode the 4K master PNGs into 4K JPEGs (high quality) for embedding in the GLB."""
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.normpath(os.path.join(HERE, '..', 'textures', '4k'))
DST = os.path.normpath(os.path.join(HERE, '..', 'textures', 'web'))
os.makedirs(DST, exist_ok=True)

for fn in sorted(os.listdir(SRC)):
    if not fn.endswith('.png') or fn.startswith('decals'):
        continue
    q = 95 if fn.endswith('_emissive.png') else 88 if fn.endswith('_normal.png') else 92
    im = Image.open(os.path.join(SRC, fn)).convert('RGB')
    assert im.size == (4096, 4096), (fn, im.size)
    out = os.path.join(DST, fn[:-4] + '.jpg')
    im.save(out, quality=q, subsampling=0, optimize=True)
    print(f'{fn[:-4]}.jpg  {os.path.getsize(out) / 1e6:.1f} MB')
