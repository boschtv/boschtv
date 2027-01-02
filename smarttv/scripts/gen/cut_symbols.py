"""Cuts the few symbols the screens draw as text out of Noto Sans Symbols, the font Android takes them from.

    cut_symbols.py <NotoSansSymbols-Regular.ttf> <out.woff2> <hex code point>...

The result is kept in the repository (public/fonts/symbols.woff2), so a build needs neither the big font nor
this script. Run it again only to add a symbol: see "Fonts" in PORTING.md.
"""
import sys
from fontTools import subset
from fontTools.ttLib import TTFont

src, out, points = sys.argv[1], sys.argv[2], [int(p, 16) for p in sys.argv[3:]]
options = subset.Options()
options.layout_features = []          # single symbols: no kerning, no ligatures
options.name_IDs = ["*"]              # keeps the copyright and licence lines the licence asks for
options.notdef_outline = False
options.hinting = False
font = TTFont(src)
missing = [hex(p) for p in points if p not in font.getBestCmap()]
if missing:
    sys.exit("not in this font: " + ", ".join(missing))
cutter = subset.Subsetter(options)
cutter.populate(unicodes=points)
cutter.subset(font)
font.flavor = "woff2"
font["head"].modified = font["head"].created   # the same bytes every run
font.recalcTimestamp = False  # fontTools puts the time of saving in it otherwise
font.save(out)
print(f"{out}: {len(points)} symbols")
