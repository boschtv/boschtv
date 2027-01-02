"""Cuts fixed weights out of Roboto, the font Android draws the text styles with that the app's theme leaves alone.

    cut_roboto.py <Roboto-Regular.ttf> <out folder> <weight>...

The source is Android's own file (/system/fonts/Roboto-Regular.ttf of an Android 12 or later image, the same file
as AOSP's external/roboto-fonts; one file with every weight in it, Apache License 2.0). Old TVs cannot use such a
file, so each weight becomes a file of its own, upright and at the normal width, with every letter kept: these
styles draw programme and channel names, which can be in any language Roboto covers.

The results are kept in the repository (public/fonts/roboto-<weight>.woff2), so a build needs neither the big font
nor this script. Run it again only for another weight: see "Fonts" in PORTING.md.
"""
import os
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

src, out, weights = sys.argv[1], sys.argv[2], [int(w) for w in sys.argv[3:]]
for weight in weights:
    font = TTFont(src)
    axes = {a.axisTag: a.defaultValue for a in font["fvar"].axes}
    axes["wght"] = weight
    font = instancer.instantiateVariableFont(font, axes)
    font.flavor = "woff2"
    font["head"].modified = font["head"].created   # the same bytes every run
    font.recalcTimestamp = False  # fontTools puts the time of saving in it otherwise
    path = os.path.join(out, f"roboto-{weight}.woff2")
    font.save(path)
    print(f"{path}: {len(font.getGlyphOrder())} glyphs")
