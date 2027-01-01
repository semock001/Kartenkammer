#!/usr/bin/env python3
"""
Schneidet die chinesische Pixelschrift auf das zurecht, was die App braucht: alle Zeichen aus sprachen/zh/ und die 3755 häufigsten (GB 2312, Stufe 1).
Der Rest, etwa seltene Zeichen in Namen, kommt aus der Schrift des Geräts.
Braucht fontTools und brotli, dazu Fusion Pixel: npm i @fontsource/fusion-pixel-12px-proportional-sc
  python3 tools/grafik/schrift_zh.py <ordner>/node_modules
"""
import glob, os, sys
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
chars = set()
for a in range(0xB0, 0xD8):
    for b in range(0xA1, 0xFF):
        try: chars.add(ord(bytes([a, b]).decode('gb2312')))
        except UnicodeDecodeError: pass
for f in glob.glob(os.path.join(ROOT, 'sprachen', 'zh', '*.json')): chars.update(ord(c) for c in open(f, encoding='utf8').read() if ord(c) > 0x2000)
chars.update(map(ord, '，。！？：；、（）“”‘’…《》·￥'))
font = TTFont(os.path.join(sys.argv[1], '@fontsource/fusion-pixel-12px-proportional-sc/files/fusion-pixel-12px-proportional-sc-extra-400-normal.woff2'))
have = set(font.getBestCmap()); options = subset.Options(); options.flavor = 'woff2'; options.name_IDs = [0, 13, 14]
cut = subset.Subsetter(options); cut.populate(unicodes=chars & have); cut.subset(font); font.flavor = 'woff2'
out = os.path.join(ROOT, 'assets', 'fonts', 'sprachen', 'zh-fusion.woff2'); font.save(out)
print(len(chars & have), 'Zeichen,', os.path.getsize(out), 'Bytes, es fehlen:', ''.join(map(chr, sorted(chars - have)))[:80])
