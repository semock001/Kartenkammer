#!/usr/bin/env python3
"""
Ergänzt die Schriften um ş und Ş (für „Pişti“): s und S aus der jeweiligen Schrift, darunter ihre eigene Cedille.
Schreibt je Schrift eine winzige Datei assets/fonts/zusatz-*.woff2, die app/styles/base.css nur für diese beiden Zeichen benutzt.
Braucht fontTools und brotli: python3 tools/grafik/schriftzusatz.py
"""
import os
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import Glyph, GlyphComponent

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'fonts')
FONTS = {'jersey-10-latin-400-normal': 'zusatz-jersey-10', 'jersey-15-latin-400-normal': 'zusatz-jersey-15', 'grenze-latin-500-normal': 'zusatz-grenze-500', 'grenze-latin-700-normal': 'zusatz-grenze-700'}
GRID = {'jersey-10-latin-400-normal': 75, 'jersey-15-latin-400-normal': 50}   # Pixelschriften bleiben auf ihrem Raster


def part(name, x):
    c = GlyphComponent(); c.glyphName = name; c.x = x; c.y = 0; c.flags = 0x4 | 0x2; return c


for source, target in FONTS.items():
    font = TTFont(os.path.join(ROOT, f'{source}.woff2')); cmap = font.getBestCmap(); glyf = font['glyf']; hmtx = font['hmtx']; mark = cmap[0xB8]; made = {}
    for code, base in ((0x15E, 'S'), (0x15F, 's')):
        b = glyf[cmap[ord(base)]]; m = glyf[mark]; g = GRID.get(source, 1); x = round(((b.xMin + b.xMax) / 2 - (m.xMin + m.xMax) / 2) / g) * g
        new = Glyph(); new.numberOfContours = -1; new.components = [part(cmap[ord(base)], 0), part(mark, x)]; name = f'uni{code:04X}'
        font.setGlyphOrder(font.getGlyphOrder() + [name]) if name not in font.getGlyphOrder() else None
        glyf.glyphs[name] = new; hmtx[name] = hmtx[cmap[ord(base)]]; new.recalcBounds(glyf); hmtx[name] = (hmtx[name][0], new.xMin); made[code] = name
    for table in font['cmap'].tables:
        if table.isUnicode(): table.cmap.update(made)
    font['maxp'].numGlyphs = len(font.getGlyphOrder())
    options = subset.Options(); options.layout_features = []; options.name_IDs = [0, 13, 14]; options.notdef_outline = False
    cut = subset.Subsetter(options); cut.populate(unicodes=list(made)); cut.subset(font); font.flavor = 'woff2'; out = os.path.join(ROOT, f'{target}.woff2'); font.save(out); print(target, os.path.getsize(out), 'Bytes')
