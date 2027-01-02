"""Cuts one font file per text size: every letter as wide as Android draws it at that size.

    grid_fonts.py < jobs.json

jobs (on standard input): [{"src": <ttf or woff2>, "wght": <weight, or null for a static font>, "px": <size in pixels>, "out": <woff2>}, ...]

Why: Android (Compose's default text, no sub-pixel positioning) rounds the width of every letter to a whole pixel at the
size it is drawn: the measured rule, see "Text: the width of a line" in PORTING.md. A browser keeps the fractions, so a
line of text came out up to 5 px wider or narrower than on Android. A font made for one size can carry the rounded
widths itself:

* unitsPerEm becomes a whole multiple of the size, so one pixel is a whole number of font units;
* every advance is set to Android's rounded width: FreeType's sum for an unhinted font, the advance scaled to 26.6
  fixed point and rounded to the nearest pixel (ties upward), from the advance in the source's own units;
* kerning keeps its fractions, because Android keeps them too (only the letters' own widths are rounded);
* the shapes are only scaled, so the letters look exactly as before.

A browser that rounds advances itself (an old TV without sub-pixel text positioning) then rounds whole numbers, which
changes nothing: the width comes out the same everywhere.
"""
import copy
import json
import math
import sys
from concurrent.futures import ProcessPoolExecutor
from fontTools.ttLib import TTFont
from fontTools.ttLib.scaleUpem import scale_upem
from fontTools.varLib import instancer

# Font units per pixel. Kerning is stored in whole units, so this is how exactly it keeps Android's fractions: with
# 64 the many small roundings of a long line added up to 0.07 px and a text that is 328.07 px wide on Android
# came out 328.00 (its box one pixel narrower); 256 keeps such a line within 0.01 px. A bigger number only makes
# the files bigger (a weight of Geist: 35 KB with 64, 37 KB with 256, 41 KB with 525).
UNITS_PER_PX = 256
# The largest unitsPerEm a font may have is 16384, and every coordinate must fit in 16 bits: for a very big size
# the scale is lowered so that the widest shape of the font stays under this.
COORD_LIMIT = 32000
# Variable fonts are scaled to this before their weight is fixed, so kerning keeps the fractions of a font unit that
# the weight's deltas give it (Android's HarfBuzz keeps them as well).
FINE_UPEM = 16000


def ft_round(units, upem, px):
    """FreeType's advance for an unhinted glyph at px pixels per em: scaled to 26.6 fixed point, then FT_PIX_ROUND."""
    a = math.floor(units * px * 64 / upem + 0.5)
    return (a + 32) // 64


def max_extent(font):
    glyf = font['glyf']
    m = 1
    for name in font.getGlyphOrder():
        g = glyf[name]
        if g.numberOfContours:
            m = max(m, abs(g.xMin), abs(g.xMax), abs(g.yMin), abs(g.yMax))
    return m / font['head'].unitsPerEm


_cache = {}


def bases(src, wght):
    """(the font at its own unitsPerEm, the same at a fine unitsPerEm), with the weight fixed for a variable font."""
    key = (src, wght)
    if key not in _cache:
        coarse = TTFont(src)
        if 'fvar' in coarse:
            fine = TTFont(src)
            scale_upem(fine, FINE_UPEM)
            axes = {a.axisTag: a.defaultValue for a in coarse['fvar'].axes}
            axes['wght'] = wght
            coarse = instancer.instantiateVariableFont(coarse, axes, updateFontNames=False)
            fine = instancer.instantiateVariableFont(fine, axes, updateFontNames=False)
        else:
            fine = copy.deepcopy(coarse)
        _cache[key] = (coarse, fine)
    return _cache[key]


def cut(job):
    coarse, fine = bases(job['src'], job['wght'])
    px = job['px']
    upem = coarse['head'].unitsPerEm
    per_px = max(1, min(UNITS_PER_PX, int(min(16384, COORD_LIMIT / max_extent(fine)) // px)))
    font = copy.deepcopy(fine)
    scale_upem(font, px * per_px)
    hmtx = font['hmtx'].metrics
    src_hmtx = coarse['hmtx'].metrics
    for name, (adv, lsb) in list(hmtx.items()):
        hmtx[name] = (ft_round(src_hmtx[name][0], upem, px) * per_px, lsb)
    font['hhea'].advanceWidthMax = max(a for a, _ in hmtx.values())
    font.flavor = 'woff2'
    font['head'].modified = font['head'].created   # the same bytes every run
    font.recalcTimestamp = False  # fontTools puts the time of saving in it otherwise
    font.save(job['out'])
    return job['out']


def by_source(jobs):
    """Jobs of one source and weight go to one worker, so each variable font is fixed at a weight only once."""
    groups = {}
    for j in jobs:
        groups.setdefault((j['src'], j['wght']), []).append(j)
    return list(groups.values())


def run_group(group):
    return [cut(j) for j in group]


if __name__ == '__main__':
    jobs = json.load(sys.stdin)
    with ProcessPoolExecutor() as pool:
        for outs in pool.map(run_group, by_source(jobs)):
            for o in outs:
                print(o)
