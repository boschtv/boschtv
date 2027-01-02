"""Cuts static WOFF2 instances out of a variable TTF. Usage: instance_fonts.py <ttf> <outdir> <weight>..."""
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

src, out, weights = sys.argv[1], sys.argv[2], [int(w) for w in sys.argv[3:]]
for w in weights:
    font = TTFont(src)
    inst = instancer.instantiateVariableFont(font, {"wght": w}, inplace=False, updateFontNames=False)
    inst.flavor = "woff2"
    # Same bytes every run: no timestamps.
    inst["head"].modified = inst["head"].created
    inst.recalcTimestamp = False  # fontTools puts the time of saving in it otherwise
    inst.save(f"{out}/geist-{w}.woff2")
    print(f"geist-{w}.woff2")
