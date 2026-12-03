#!/usr/bin/env python3
"""Draws the cat (pet that runs behind the player) into client/assets/textures and the manifest.
   python3 design/assets-preview/make-cat.py     (needs Pillow)
Side view facing right, 16 x 16 per frame, cream fur with amber stripes, the outline colour of the other sprites.
cat-idle: 2 frames (the tail flicks), cat-walk: 4 frames (the legs run)."""
import json, os
from PIL import Image

root = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
K = (13, 16, 18, 255); FUR = (214, 190, 150, 255); FURD = (170, 146, 110, 255)
STRIPE = (232, 145, 58, 255); EYE = (242, 182, 50, 255); BELLY = (242, 220, 176, 255)

def frame(legs, tail):
    g = [[None] * 16 for _ in range(16)]
    def r(x0, y0, x1, y1, c):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                g[y][x] = c
    r(4, 6, 11, 10, FUR)                 # body
    r(4, 10, 11, 10, BELLY)
    r(5, 6, 5, 8, STRIPE); r(7, 6, 7, 8, STRIPE); r(9, 6, 9, 7, STRIPE)   # stripes
    r(10, 4, 14, 8, FUR)                 # head
    r(10, 2, 10, 3, FUR); r(13, 2, 13, 3, FUR)                             # ears
    r(14, 6, 14, 6, BELLY)               # muzzle
    g[5][12] = EYE; g[5][13] = None; g[5][13] = FUR
    g[6][14] = K                         # nose
    # legs: four positions, front pair at x 10-11, back pair at x 4-5
    for (fx, fy, bx, by) in [legs]:
        r(10, 11, 10, 11 + fy, FURD); r(11 - 1 + 1, 11, 11, 11 + (1 - fy), FURD)
        r(4, 11, 4, 11 + by, FURD); r(5, 11, 5, 11 + (1 - by), FURD)
    # tail
    for i, (x, y) in enumerate(tail):
        g[y][x] = FUR if i % 2 == 0 else STRIPE
    out = [row[:] for row in g]
    for y in range(16):
        for x in range(16):
            if g[y][x] is None:
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        yy, xx = y + dy, x + dx
                        if 0 <= yy < 16 and 0 <= xx < 16 and g[yy][xx] is not None:
                            out[y][x] = K
    return out

TAIL_UP = [(3, 6), (2, 5), (2, 4), (2, 3)]
TAIL_BACK = [(3, 7), (2, 7), (1, 6), (1, 5)]
TAIL_FLICK = [(3, 6), (2, 5), (3, 4), (3, 3)]
WALK = [((0, 1), 1, 0), ((1, 0), 1, 0), ((1, 1), 0, 1), ((0, 0), 0, 1)]

def strip(frames):
    im = Image.new('RGBA', (16 * len(frames), 16), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        for y in range(16):
            for x in range(16):
                if f[y][x] is not None:
                    im.putpixel((i * 16 + x, y), f[y][x])
    return im

def legs(a, b):
    return (0, a, 0, b)

idle = [frame(legs(0, 0), TAIL_UP), frame(legs(0, 0), TAIL_FLICK)]
walk = [frame(legs(a, b), TAIL_BACK) for (_, a, b) in WALK]
out = os.path.join(root, 'client', 'assets', 'textures')
strip(idle).save(os.path.join(out, 'cat-idle.png'))
strip(walk).save(os.path.join(out, 'cat-walk.png'))
path = os.path.join(root, 'client', 'assets', 'manifest.json')
m = json.load(open(path, encoding='utf8'))
for key, n, fps, text in (('cat-idle', 2, 2, 'Katze (Haustier) steht'), ('cat-walk', 4, 10, 'Katze (Haustier) rennt')):
    cfg = {'frame': [16, 16], 'frames': n, 'fps': fps, 'anchor': [0.5, 0.8]}
    m['textures'][key] = {'file': key + '.png', 'kind': 'figure', 'description': text + ' (PET-CAT)', 'flat': cfg, 'iso': dict(cfg)}
open(path, 'w', encoding='utf8').write(json.dumps(m, indent=2, ensure_ascii=False) + '\n')
