#!/usr/bin/env python3
"""Zeichnet das Quartettblatt „Kammermonster“: 32 Monster in acht Gruppen.
Aufruf: python3 tools/grafik/quartett.py   (schreibt nach packs/cards/quartett-monster)

Rang 7 bis A ist die Gruppe (A bis H), C S H D ist das Mitglied (1 bis 4). Jedes Monster wird auf eine
Bühne von 52 × 66 Pixeln gezeichnet, aus Formen mit Umriss und Schatten. Links oben liegt das
Schild mit dem Kürzel, dort gehört nichts Wichtiges hin."""
import json, math, os
from PIL import Image, ImageChops, ImageDraw
from karten import hexc, bitmap, base, put, INK, GOLD, GOLD2, WHITE

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
W, H = 60, 84
PW, PH = 52, 66          # Bühne
RANKS, SUITS = '789TJQKA', 'CSHD'
CREAM = '#fff6e3'

# ---------------------------------------------------------------- Schrift
BIG = {k: bitmap(v) for k, v in {   # Kürzel: hoch und schmal, damit es im engen Fächer ganz zu sehen ist
'A': ".####.\n######\n##..##\n##..##\n##..##\n######\n######\n##..##\n##..##\n##..##\n##..##",
'B': "#####.\n######\n##..##\n##..##\n#####.\n#####.\n##..##\n##..##\n##..##\n######\n#####.",
'C': ".####.\n######\n##..##\n##....\n##....\n##....\n##....\n##....\n##..##\n######\n.####.",
'D': "#####.\n######\n##..##\n##..##\n##..##\n##..##\n##..##\n##..##\n##..##\n######\n#####.",
'E': "######\n######\n##....\n##....\n#####.\n#####.\n##....\n##....\n##....\n######\n######",
'F': "######\n######\n##....\n##....\n#####.\n#####.\n##....\n##....\n##....\n##....\n##....",
'G': ".####.\n######\n##..##\n##....\n##....\n##.###\n##.###\n##..##\n##..##\n######\n.#####",
'H': "##..##\n##..##\n##..##\n##..##\n######\n######\n##..##\n##..##\n##..##\n##..##\n##..##",
'1': "..##\n.###\n####\n..##\n..##\n..##\n..##\n..##\n..##\n..##\n..##",
'2': ".####.\n######\n##..##\n....##\n....##\n...##.\n..##..\n.##...\n##....\n######\n######",
'3': "#####.\n######\n....##\n....##\n.####.\n.####.\n....##\n....##\n....##\n######\n#####.",
'4': "##..##\n##..##\n##..##\n##..##\n##..##\n######\n######\n....##\n....##\n....##\n....##",
}.items()}

SMALL = {k: bitmap(v.replace('/', '\n')) for k, v in {   # Name am unteren Rand
'A': '.##./#..#/#..#/####/#..#/#..#', 'B': '###./#..#/###./#..#/#..#/###.', 'C': '.###/#.../#.../#.../#.../.###', 'D': '###./#..#/#..#/#..#/#..#/###.',
'E': '####/#.../###./#.../#.../####', 'F': '####/#.../###./#.../#.../#...', 'G': '.###/#.../#.../#.##/#..#/.###', 'H': '#..#/#..#/####/#..#/#..#/#..#',
'I': '#/#/#/#/#/#', 'K': '#..#/#.#./##../#.#./#..#/#..#', 'L': '#.../#.../#.../#.../#.../####', 'M': '#...#/##.##/#.#.#/#...#/#...#/#...#',
'N': '#..#/##.#/##.#/#.##/#.##/#..#', 'O': '.##./#..#/#..#/#..#/#..#/.##.', 'P': '###./#..#/#..#/###./#.../#...', 'Q': '.##./#..#/#..#/#..#/#.#./.#.#',
'R': '###./#..#/#..#/###./#.#./#..#', 'S': '.###/#.../.##./...#/...#/###.', 'T': '###/.#./.#./.#./.#./.#.', 'U': '#..#/#..#/#..#/#..#/#..#/.##.',
'V': '#...#/#...#/#...#/.#.#./.#.#./..#..', 'W': '#...#/#...#/#...#/#.#.#/##.##/#...#', 'X': '#..#/#..#/.##./.##./#..#/#..#', 'Z': '####/...#/..#./.#../#.../####',
}.items()}
SMALL['Ö'] = bitmap('#..#\n....\n.##.\n#..#\n#..#\n#..#\n#..#\n.##.'); SMALL['Ä'] = bitmap('#..#\n....\n.##.\n#..#\n#..#\n####\n#..#\n#..#'); SMALL['Ü'] = bitmap('#..#\n....\n#..#\n#..#\n#..#\n#..#\n#..#\n.##.')

def mix(a, b, k):
    a, b = hexc(a), hexc(b); return tuple(round(a[i] + (b[i] - a[i]) * k) for i in range(3)) + (255,)

# ---------------------------------------------------------------- Pinsel
class Stage:
    """Bühne für ein Monster. form() malt eine Form mit Umriss, Licht von links oben und Schatten rechts unten."""
    def __init__(s): s.im = Image.new('RGBA', (PW, PH), (0, 0, 0, 0))

    def mask(s, prims):
        m = Image.new('L', (PW, PH), 0); d = ImageDraw.Draw(m)
        for k, *a in prims:
            if k == 'e': d.ellipse(a, fill=255)
            elif k == 'r': d.rectangle(a, fill=255)
            elif k == 'p': d.polygon(a[0], fill=255)
            elif k == 'l': d.line(a[0], fill=255, width=a[1], joint='curve')
            elif k == '-e': d.ellipse(a, fill=0)
            elif k == '-r': d.rectangle(a, fill=0)
            elif k == '-p': d.polygon(a[0], fill=0)
            elif k == 'dots':
                for x, y in a[0]: d.point((x, y), fill=255)
        return m

    @staticmethod
    def move(m, dx, dy):
        o = Image.new('L', m.size, 0); o.paste(m, (dx, dy)); return o

    def fill(s, m, c): s.im.paste(c if isinstance(c, tuple) else hexc(c), (0, 0), m)

    def form(s, c, *prims, out=INK, sh=2, light=.38, dark=.34, inside=None):
        m = s.mask(prims); mv = s.move
        if inside is not None: m = ImageChops.multiply(m, inside)
        if out:
            edge = m
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)): edge = ImageChops.lighter(edge, mv(m, dx, dy))
            s.fill(edge, out)
        s.fill(m, c)
        if sh:
            inv = ImageChops.invert
            lo = ImageChops.multiply(m, inv(mv(m, -sh, -sh))); hi = ImageChops.multiply(m, inv(mv(m, sh - 1 or 1, sh - 1 or 1)))
            s.fill(hi, mix(c, '#fff3c4', light)); s.fill(lo, mix(c, '#2a1650', dark))
        return m

    # Kleinkram ohne Umriss
    def r(s, x0, y0, x1, y1, c, inside=None):
        if inside is None: ImageDraw.Draw(s.im).rectangle([x0, y0, x1, y1], fill=hexc(c))
        else: s.flat(c, ('r', x0, y0, x1, y1), inside=inside)
    def flat(s, c, *prims, inside=None):
        m = s.mask(prims); s.fill(ImageChops.multiply(m, inside) if inside is not None else m, c)
    def p(s, c, *pts):
        for x, y in pts:
            if 0 <= x < PW and 0 <= y < PH: s.im.putpixel((x, y), c if isinstance(c, tuple) else hexc(c))
    def line(s, c, *pts, w=1): ImageDraw.Draw(s.im).line(pts, fill=hexc(c), width=w)
    def curve(s, pts, c, w, out=INK, sh=1):
        """Dicker Strich mit Umriss, z. B. Arme und Hälse."""
        return s.form(c, *[('l', [pts[i], pts[i+1]], w) for i in range(len(pts)-1)], *[('e', x-(w-1)/2, y-(w-1)/2, x+(w-1)/2, y+(w-1)/2) for x, y in pts], out=out, sh=sh)

    # Gesichter
    def eye(s, x, y, n=3, look=(0, 0), white=WHITE, iris=None, lid=None, out=INK):
        """Auge mit Halbmesser n um (x, y), der Blick verschiebt die Pupille."""
        m = s.form(white, ('e', x-n, y-n, x+n, y+n), out=out, sh=0); k = 1 if n < 4 else 2
        px, py = x + look[0], y + look[1]
        if iris: s.flat(iris, ('e', px-k-1, py-k-1, px+k+1, py+k+1), inside=m)
        s.flat(INK, ('e', px-k, py-k, px+k, py+k) if k > 1 else ('r', px-(n > 2), py-1, px, py+1), inside=m)
        s.p(WHITE, (px-k+(1 if k > 1 else 0) - (0 if n > 2 or k > 1 else -1), py-1))
        if lid: s.fill(ImageChops.multiply(m, s.mask([('r', x-n-1, y-n-1, x+n+1, y-1)])), lid); s.r(x-n, y-1, x+n, y-1, INK)
    def dot_eyes(s, x0, x1, y, h=3, c=INK, glint=True):
        for x in (x0, x1):
            s.r(x, y, x+1, y+h-1, c)
            if glint: s.p(WHITE, (x, y))
    def smile(s, x0, x1, y, d=2, c=INK):
        """Lächeln von x0 bis x1, d Pixel tief (negativ: Schmollmund)."""
        n = x1 - x0
        for x in range(x0, x1+1):
            t = (x - x0) / n * 2 - 1; s.p(c, (x, round(y + d * (1 - t*t))))
    def grin(s, x0, y0, x1, y1, teeth=(), tongue=True, c='#7a1f33', flat=True):
        """Offener Mund. teeth: x-Werte der oberen Zähne."""
        prims = [('e', x0, y0-(y1-y0), x1, y1), ('-r', 0, 0, PW, y0-1)] if flat else [('e', x0, y0, x1, y1)]
        m = s.form(c, *prims, sh=0)
        if tongue: s.flat('#ee7b86', ('e', (x0+x1)//2-(x1-x0)//4, y1-2, (x0+x1)//2+(x1-x0)//4+1, y1+3), inside=m)
        for x in teeth: s.r(x, y0, x+1, y0+1, WHITE)
        return m
    def cheeks(s, x0, x1, y, c='#f08a8a'): s.r(x0, y, x0+2, y+1, c); s.r(x1-2, y, x1, y+1, c)

def fur(cx, cy, rx, ry, n, amp, turn=0):
    """Zottige Form: ein Kreis mit Zacken."""
    pts = []
    for i in range(n * 2):
        a = i / (n * 2) * 2 * math.pi + turn; k = amp if i % 2 else 0
        pts.append((cx + math.cos(a) * (rx + k), cy + math.sin(a) * (ry + k)))
    return ('p', pts)

def leaf(s, x, y, dx, dy, c='#6fb04a'): s.form(c, ('p', [(x, y), (x+dx//2-dy//3, y+dy//2-abs(dx)//3), (x+dx, y+dy), (x+dx//2+dy//4, y+dy//2+abs(dx)//4)]), sh=1)

# ---------------------------------------------------------------- Bühnenbilder
def backdrop(g, k):
    im = Image.new('RGBA', (PW, PH)); d = ImageDraw.Draw(im); R = lambda x0, y0, x1, y1, c: d.rectangle([x0, y0, x1, y1], fill=hexc(c)); E = lambda x0, y0, x1, y1, c: d.ellipse([x0, y0, x1, y1], fill=hexc(c))
    if g == 'A':      # Keller: Mauer, Gewölbe, Fass
        R(0, 0, PW, PH, '#4a3a66')
        for j, y in enumerate(range(0, 56, 7)):
            R(0, y+6, PW, y+6, '#392c52')
            for x in range(-6 if j % 2 else 0, PW, 13): R(x, y, x, y+6, '#392c52')
        for x, y in ((18, 8), (44, 15), (31, 29), (5, 36), (45, 43)): R(x+1, y, x+9, y+4, '#554475')
        R(0, 55, PW, PH, '#33274a'); R(0, 55, PW, 55, '#271d3a')
        for x in range(4, PW, 12): R(x, 59+(x % 3), x+5, 59+(x % 3), '#3f3159')
    elif g == 'B':    # Sumpf: Dunst, Schilf, Wasser
        for y in range(PH): R(0, y, PW, y, ['#8fc7a4', '#7dbb98', '#6aad8b', '#579d7d'][min(3, y // 14)])
        E(33, 5, 45, 17, '#d7eec0')
        for x, y in ((2, 30), (6, 24), (47, 22), (50, 30), (43, 33)): R(x, y, x, 56, '#2f6e57'); R(x-1, y-1, x+1, y+5, '#5b4030')
        R(0, 53, PW, PH, '#2e6f68');
        for x, y in ((3, 56), (22, 63), (38, 57), (12, 60), (44, 62)): R(x, y, x+6, y, '#5fa79a')
    elif g == 'C':    # Regal
        R(0, 0, PW, PH, '#5b3526'); cols = ['#b5483f', '#3f7d74', '#d09a3c', '#4c5f97', '#8a5a7d', '#6f8a45']; n = k
        for y0, y1 in ((0, 15), (19, 34), (38, 53)):
            x = -2 + (y0 % 5)
            while x < PW:
                w = 4 + (n * 7) % 4; h = (n * 5) % 5; c = cols[(n * 5 + y0) % 6]; m = '#%02x%02x%02x' % tuple(int(v * .62) for v in hexc(c)[:3])
                R(x, y0+h, x+w-1, y1, m); R(x, y0+h+3, x+w-1, y0+h+3, '#a07a3e'); R(x+w-1, y0+h, x+w-1, y1, '#3a2018'); x += w; n += 1
            R(0, y1+1, PW, y1+2, '#8a5736'); R(0, y1+3, PW, y1+3, '#3a2018')
        R(0, 57, PW, PH, '#7a4a30'); R(0, 57, PW, 57, '#3a2018')
        for x in range(6, PW, 14): R(x, 58, x, PH, '#663b26')
    elif g == 'D':    # Himmel
        a = [('#6fa8d6', '#8dbfe4', '#b2d8ef'), ('#48507e', '#5d6798', '#7d88b8'), ('#9cc4e4', '#b9d9ef', '#d8ecf8'), ('#6cc0c9', '#8fd2d6', '#b5e4e2')][k]
        for y in range(PH): R(0, y, PW, y, a[min(2, y // 20)])
        for x, y in ((34, 5), (-6, 34), (41, 40)): E(x, y+2, x+10, y+9, WHITE if k != 1 else '#9aa3cc'); E(x+5, y, x+16, y+9, WHITE if k != 1 else '#9aa3cc')
        E(-8, 55, 24, 78, '#5fa06a' if k != 2 else '#eef6fb'); E(16, 57, 62, 80, '#4f8f5c' if k != 2 else '#d9e8f3')
    elif g == 'E':    # Küche: Kacheln und Tischkante
        R(0, 0, PW, PH, '#f3dcc0')
        for y in range(0, 54, 9):
            for x in range(0, PW, 9):
                if (x + y) // 9 % 2: R(x, y, x+8, y+8, '#e7b9a0')
        for y in range(0, 54, 9): R(0, y+8, PW, y+8, '#d8a78d')
        for x in range(0, PW, 9): R(x+8, 0, x+8, 54, '#d8a78d')
        R(0, 54, PW, PH, '#a85a3c'); R(0, 54, PW, 55, '#7a3b28'); R(0, 57, PW, 57, '#bf7350')
    elif g == 'F':    # Berge
        for y in range(PH): R(0, y, PW, y, ['#f0b48a', '#e29a8a', '#c0839a', '#94709a'][min(3, y // 13)])
        d.polygon([(-4, 58), (14, 20), (32, 58)], fill=hexc('#6a5a80')); d.polygon([(20, 58), (40, 12), (62, 58)], fill=hexc('#7a688e')); d.polygon([(35, 23), (40, 12), (45, 22), (42, 25), (39, 21)], fill=hexc('#efe3ea')); d.polygon([(10, 28), (14, 20), (18, 28), (14, 26)], fill=hexc('#d9ccd9'))
        R(0, 55, PW, PH, '#4e4660'); R(0, 55, PW, 55, '#3b3450')
        for x, y in ((4, 60), (20, 62), (38, 59), (47, 63)): R(x, y, x+4, y+1, '#675d7c')
    elif g == 'G':    # Weltraum
        R(0, 0, PW, PH, '#1c1f45')
        for y in range(0, PH, 2):
            for x in range(y // 2 % 2, PW, 2):
                if abs(x - y * .8 + 6) < 9: d.point((x, y), fill=hexc('#2c2f63'))
        n = 17 + k * 5
        for i in range(26): n = (n * 73 + 41) % 3431; x, y = n % PW, n // PW % PH; d.point((x, y), fill=hexc(['#f7ecd6', '#8d93d6', '#ffd97a'][i % 3]))
        for x, y in ((44, 7), (22, 5), (6, 40)): d.point([(x, y), (x+1, y), (x-1, y), (x, y+1), (x, y-1)], fill=hexc(WHITE))
        E(-14, 56, 66, 100, '#6d6a92'); E(-14, 57, 66, 101, '#8784ab'); E(5, 60, 13, 63, '#6d6a92'); E(36, 61, 46, 65, '#6d6a92')
    else:             # Zimmer: Tapete und Teppich
        R(0, 0, PW, PH, '#8f4a6b')
        for x in range(0, PW, 8): R(x, 0, x+3, 54, '#9d5677')
        for y in range(4, 54, 12):
            for x in range(5, PW, 16): d.point([(x+(y//12 % 2)*8, y), (x+(y//12 % 2)*8+1, y), (x+(y//12 % 2)*8, y+1), (x+(y//12 % 2)*8+1, y+1)], fill=hexc('#d08aa0'))
        R(0, 54, PW, PH, '#5a3046'); R(0, 54, PW, 55, '#e0b7a2'); E(2, 57, 54, 68, '#c98a4a'); E(5, 58, 51, 67, '#a85a4a')
    return im

def shadow(s, x0, x1, y=60, a=90):
    m = Image.new('RGBA', (PW, PH), (0, 0, 0, 0)); ImageDraw.Draw(m).ellipse([x0, y-2, x1, y+2], fill=(20, 10, 36, a)); m.alpha_composite(s.im); s.im = m

# ---------------------------------------------------------------- A Kellergeister
def mottrich(s):
    c = '#dcd6f0'; hole = '#4a3a66'
    s.curve([(16, 40), (11, 33), (12, 27)], c, 5); s.curve([(42, 40), (47, 35), (46, 28)], c, 5)
    m = s.form(c, ('e', 15, 13, 43, 45), ('r', 15, 29, 43, 53), ('p', [(15, 53), (15, 60), (19, 55), (24, 61), (29, 55), (34, 61), (39, 55), (43, 60), (43, 53)]))
    for x0, y0, x1, y1 in ((18, 45, 23, 51), (36, 42, 40, 46), (35, 51, 37, 53), (21, 16, 24, 18)): s.form(hole, ('r', x0+1, y0, x1-1, y1), ('r', x0, y0+1, x1, y1-1), sh=0, out='#9f96c4')
    s.form('#e2904c', ('r', 26, 45, 32, 51), sh=1, out='#8f86b5'); s.p(WHITE, (27, 44), (30, 44), (33, 47), (33, 50), (25, 46), (25, 49), (28, 52), (31, 52))
    s.eye(24, 28, 4, (1, -1)); s.eye(36, 28, 4, (1, -1)); s.form('#7a1f33', ('e', 28, 35, 32, 39), sh=0); s.cheeks(17, 41, 35, '#eab0c8')
    # die Motte
    s.form(GOLD, ('p', [(40, 10), (34, 4), (34, 10)]), ('p', [(41, 10), (47, 4), (47, 10)]), ('p', [(40, 11), (36, 15), (39, 15)]), ('p', [(41, 11), (45, 15), (42, 15)]), sh=1); s.r(40, 8, 41, 14, INK); s.p(INK, (39, 6), (42, 6)); s.r(36, 7, 36, 8, '#8a4e1c'); s.r(45, 7, 45, 8, '#8a4e1c')

def gurkuline(s):
    g = '#a7d3b4'
    m = s.form('#7fb89c', ('r', 17, 21, 43, 58), ('r', 15, 25, 45, 56), sh=0)
    s.flat(g, ('r', 17, 23, 43, 26), inside=m)
    def gherkin(x, y, t=False): s.form('#5c9a3c', ('e', x, y, x+(4 if t else 9), y+(9 if t else 4)), sh=1); s.p('#c5e08a', (x+2, y+2), (x+(2 if t else 5), y+(5 if t else 2)))
    gherkin(16, 28, True); gherkin(39, 44, True); gherkin(18, 52)
    c = '#eef7e6'
    s.form(c, ('e', 20, 27, 40, 47), ('p', [(21, 38), (24, 50), (31, 54), (38, 55), (43, 51), (37, 50), (39, 38)]), out='#3d6d58')
    s.eye(26, 35, 3, (0, 0)); s.eye(35, 35, 3, (0, 0)); s.p(INK, (22, 32), (23, 31), (38, 32), (37, 31)); s.grin(27, 41, 34, 45, tongue=True); s.cheeks(21, 39, 40)
    s.form(c, ('e', 14, 40, 19, 44), out='#3d6d58', sh=1); s.form(c, ('e', 41, 36, 46, 40), out='#3d6d58', sh=1)   # Hände am Glas
    s.r(18, 28, 18, 47, '#dff5e4'); s.r(20, 25, 20, 29, '#dff5e4'); s.r(42, 28, 42, 34, '#dff5e4')
    s.form(GOLD2, ('r', 16, 14, 44, 20)); s.r(17, 15, 43, 15, GOLD)
    for x in range(19, 44, 4): s.r(x, 16, x, 19, '#8a4e1c')
    s.form(WHITE, ('r', 32, 50, 41, 56), sh=0); s.r(34, 52, 39, 52, '#5c9a3c'); s.r(34, 54, 37, 54, '#8a4e1c')

def klimper(s):
    c = '#8fa3d8'
    s.form(c, ('p', [(20, 44), (22, 55), (30, 61), (41, 61), (47, 55), (46, 49), (41, 52), (39, 49), (41, 38)]), ('e', 15, 15, 43, 48))
    s.curve([(18, 39), (13, 44), (11, 47)], c, 5)
    for i, (x, y) in enumerate(((17, 43), (21, 46), (25, 48), (29, 49), (33, 48), (37, 46), (41, 42))): s.form('#c9ced8', ('e', x-2, y-1, x+2, y+2), sh=0); s.p('#5a6377', (x, y), (x+1, y+1))
    s.form(GOLD, ('r', 27, 50, 34, 56), sh=1); s.form('#c9ced8', ('e', 28, 46, 33, 51), ('-e', 29, 47, 32, 52), sh=0); s.r(30, 52, 31, 54, INK)
    s.eye(24, 28, 4, (0, 1), lid='#6f83bb'); s.eye(35, 28, 4, (0, 1), lid='#6f83bb'); s.grin(22, 35, 37, 41, teeth=(25, 33)); s.r(19, 21, 26, 22, '#4c5f97'); s.r(33, 21, 40, 22, '#4c5f97')
    s.form(GOLD, ('e', 5, 44, 16, 55), ('-e', 7, 46, 14, 53), sh=1)          # Schlüsselring
    for x, y in ((5, 54), (10, 57), (15, 53)): s.form(GOLD if x != 10 else '#c9ced8', ('r', x, y, x+1, y+7), ('r', x, y+4, x+3, y+4), ('r', x, y+7, x+3, y+7), sh=0)

def knollbert(s):
    c = '#c4975c'
    for x, y in ((14, 56), (40, 57)): s.form('#d6b27a', ('e', x-4, y-3, x+5, y+4), sh=2); s.p('#8a5a34', (x-1, y), (x+2, y+2))
    for a, b in (((29, 16), (24, 6)), ((30, 16), (33, 4)), ((31, 17), (40, 9))): s.curve([a, b], '#6fb04a', 2)
    for x, y in ((22, 4), (32, 2), (39, 6)): s.form('#8fce5a', ('e', x, y, x+4, y+3), sh=1)
    m = s.form(c, ('p', [(24, 20), (36, 20), (43, 32), (45, 47), (43, 58), (37, 60), (31, 58), (24, 61), (18, 59), (15, 47), (17, 32)]), ('p', [(22, 13), (38, 13), (35, 20), (25, 20)]))
    for y in range(24, 60, 4):
        for x in range(16 + (y // 4 % 2) * 2, 45, 4):
            if m.getpixel((x, y)) and m.getpixel((min(51, x+3), y)): s.p('#a87b44', (x, y), (x+1, y))
    s.form('#8a5a34', ('r', 24, 18, 36, 20), sh=0); s.curve([(36, 20), (41, 24)], '#8a5a34', 1)
    for x in (24, 36): s.form('#2a1a2e', ('e', x-4, 29, x+4, 38), out='#7a5530', sh=0); s.flat('#ffd75e', ('e', x-2, 31, x+2, 36)); s.r(x, 33, x, 35, INK); s.p(WHITE, (x-1, 32))
    s.smile(23, 37, 44, 4);
    for x, y in ((25, 45), (28, 46), (32, 46), (35, 45)): s.r(x, y, x, y+3, INK)
    s.form('#5f8fc4', ('r', 34, 49, 40, 55), sh=0, out='#7a5530'); s.p(WHITE, (35, 48), (38, 48), (41, 51), (41, 54), (35, 56), (38, 56), (33, 50), (33, 53))

# ---------------------------------------------------------------- B Sumpfwesen
def modderik(s):
    c = '#8a7038'
    s.curve([(34, 14), (37, 5), (43, 2)], '#4c8a4a', 2); s.form('#6b4430', ('r', 41, 0, 43, 5), sh=0); leaf(s, 33, 13, -9, -7)
    m = s.form(c, ('p', [(6, 60), (9, 50), (15, 42), (18, 28), (23, 17), (30, 12), (38, 17), (42, 28), (43, 40), (49, 50), (51, 60), (45, 63), (38, 61), (30, 64), (22, 61), (14, 63)]), sh=3)
    for x, y, h in ((15, 44, 7), (42, 41, 8), (20, 32, 4)): s.r(x, y, x+1, y+h, '#6b5528')
    s.eye(30, 28, 7, (-1, 1), iris='#e08a2e'); s.r(23, 20, 37, 21, '#5b471f'); s.r(24, 22, 36, 22, INK)
    s.grin(18, 42, 41, 51, teeth=(), c='#4a2a24'); s.r(23, 42, 25, 45, WHITE); s.r(35, 42, 36, 44, WHITE)
    for x, y in ((13, 53), (45, 55), (36, 57), (24, 56)): s.p('#b79a56', (x, y), (x+1, y), (x, y-1))
    s.form('#6fb04a', ('e', 8, 57, 16, 60), sh=0); s.form('#8a8a7a', ('e', 40, 58, 46, 62), sh=1)

def blubbine(s):
    c = '#6cbf8f'
    s.form('#4c9a72', ('p', [(20, 44), (13, 54), (15, 60), (43, 60), (45, 54), (38, 44)]))
    s.form(c, ('e', 12, 19, 47, 47)); s.flat('#c9edc4', ('e', 19, 36, 40, 46))
    s.form('#3f8a4a', ('e', 12, 11, 48, 22), ('-p', [(30, 16), (50, 10), (50, 15)])); s.line('#7ec77a', (18, 16), (30, 16)); s.line('#7ec77a', (24, 13), (30, 16)); s.line('#2d6a38', (30, 17), (38, 20))
    for x, y in ((28, 7), (24, 9), (32, 9), (26, 12), (31, 12)): s.form('#f6a5c0', ('e', x-2, y-2, x+3, y+2), sh=0, out='#b34a78')
    s.r(28, 8, 30, 10, GOLD)
    s.eye(22, 29, 4, (1, 0), iris='#8a5aa8'); s.eye(37, 29, 4, (-1, 0), iris='#8a5aa8')
    for x, d in ((17, -1), (42, 1)): s.p(INK, (x, 26), (x+d, 25), (x, 24), (x+d, 28))
    s.form('#e0567a', ('e', 23, 37, 30, 41), ('e', 29, 37, 36, 41), sh=1); s.r(24, 39, 35, 39, '#8a2448'); s.cheeks(14, 45, 36)
    s.curve([(17, 50), (12, 46), (9, 40)], c, 4); s.curve([(42, 50), (46, 53)], c, 4)
    for x, y, n in ((8, 32, 4), (4, 27, 2), (47, 40, 3), (12, 27, 1)): s.form('#bfe9ee', ('e', x-n, y-n, x+n, y+n), sh=0, out='#3d8a99'); s.p(WHITE, (x-n+1, y-n+1), (x-n+2, y-n+1))
    for x, y in ((20, 53), (28, 50), (36, 55), (30, 57)): s.p('#a5e0b8', (x, y), (x+1, y), (x, y+1))

def quabbo(s):
    c = '#a9c948'
    s.form('#86a634', ('e', 13, 54, 25, 61)); s.form('#86a634', ('e', 34, 54, 46, 61))
    s.form(c, ('e', 8, 25, 50, 59), sh=3)
    for x in (22, 40): s.form(c, ('e', x-6, 15, x+6, 29)); s.eye(x, 21, 4, (1 if x < 28 else -1, 1))
    m = s.form('#6b1f3a', ('e', 13, 34, 46, 55), sh=0); s.flat('#ee7b86', ('e', 18, 46, 41, 62), inside=m); s.line('#c9566a', (29, 48), (29, 54))
    for x in (16, 21, 26, 31, 36, 41): s.flat(WHITE, ('p', [(x, 35 + abs(x-28) // 5), (x+3, 35 + abs(x-27) // 5), (x+1, 39 + abs(x-28) // 6)]), inside=m)
    for x, y in ((11, 38), (47, 38), (13, 32), (45, 32)): s.p('#6f8a28', (x, y), (x+1, y), (x, y+1), (x+1, y+1))
    s.p('#6f8a28', (30, 31), (33, 31))
    s.r(28, 44, 30, 45, INK); s.p('#d9f0ff', (27, 42), (26, 43), (31, 42), (32, 43), (27, 43), (31, 43))        # Fliege

def lulatsch(s):
    c = '#3f9a9a'
    neck = [(22, 62), (20, 54), (27, 48), (35, 42), (36, 34), (31, 28), (27, 22), (28, 14)]
    for (x, y), (dx, dy) in zip(neck[1:-1], ((-5, 0), (-3, -6), (5, 2), (6, -1), (5, -3), (5, -2))): s.form('#f2904c', ('p', [(x+dx*1.6, y+dy*1.6), (x-dy*.7, y+dx*.7), (x+dy*.7, y-dx*.7)]), sh=0)
    s.curve(neck, c, 9, sh=2)
    for x, y in ((18, 55), (25, 50), (33, 43), (36, 36), (31, 29)): s.p('#c5ecd8', (x, y), (x+1, y), (x+2, y+1), (x+1, y+1))
    s.form(c, ('e', 19, 7, 38, 19)); s.form(c, ('e', 13, 12, 28, 20)); s.p(INK, (16, 14), (19, 14))      # Kopf mit langer Schnauze
    s.line(INK, (15, 18), (24, 18)); s.r(17, 18, 18, 19, WHITE)
    for x, y in ((25, 4), (34, 3)): s.curve([(x, y+6), (x, y+2)], c, 3); s.eye(x, y, 3, (-1, 0))
    s.form(c, ('e', 37, 54, 46, 61), sh=1); s.form(c, ('p', [(45, 63), (48, 52), (51, 46), (51, 63)]), sh=1); s.form(c, ('e', 8, 56, 15, 61), sh=1)      # Buckel und Schwanz
    for x0, x1, y in ((5, 17, 61), (14, 31, 62), (35, 51, 61)): s.r(x0, y, x1, y+4, '#2e6f68'); s.r(x0+1, y, x1-1, y, '#8fd0c0')

# ---------------------------------------------------------------- C Bücherwürmer
def book(s, x0, y0, x1, y1, c, spine='#7a2f2a'):
    s.form('#f3e6c8', ('r', x0+2, y0+2, x1-1, y1-2), sh=0);
    for y in range(y0+4, y1-2, 2): s.r(x0+3, y, x1-1, y, '#cdbb92')
    s.form(c, ('r', x0, y0, x1, y0+2), sh=1); s.form(c, ('r', x0, y1-2, x1, y1), sh=1); s.form(c, ('r', x0, y0, x0+3, y1), sh=1)

def schmoekrat(s):
    c = '#c9d255'
    book(s, 8, 47, 46, 54, '#b5483f'); book(s, 12, 55, 49, 62, '#4c5f97')
    pts = [(38, 47), (40, 40), (35, 35), (27, 37), (21, 34), (22, 26), (29, 22)]
    s.curve(pts, c, 9, sh=2)
    for x, y in ((41, 41), (33, 38), (24, 37), (20, 29)): s.line('#8f9a2e', (x-2, y-2), (x+1, y+2))
    s.form(c, ('e', 18, 9, 42, 30))
    for x in (24, 36): s.form('#d9f0ff', ('e', x-5, 14, x+5, 24), out='#7a3b28', sh=0); s.r(x, 18, x+1, 21, INK); s.p(WHITE, (x-3, 16), (x-2, 16), (x-3, 17), (x, 18))
    s.r(29, 18, 31, 19, '#7a3b28'); s.smile(27, 34, 25, 1); s.cheeks(20, 41, 24, '#e89a5a')
    s.curve([(26, 10), (23, 5)], c, 1); s.curve([(34, 10), (37, 5)], c, 1); s.form(GOLD, ('e', 21, 3, 24, 6), sh=0); s.form(GOLD, ('e', 36, 3, 39, 6), sh=0)
    s.form('#e2503f', ('p', [(22, 31), (28, 34), (22, 37)]), ('p', [(34, 31), (28, 34), (34, 37)]), sh=0); s.r(27, 33, 29, 35, GOLD)
    s.form('#b5483f', ('p', [(10, 47), (10, 61), (12, 59), (14, 61), (14, 47)]), sh=0)      # Lesezeichen

def tintula(s):
    c = '#5a78c8'
    s.form('#38406e', ('r', 14, 44, 44, 60), ('r', 12, 47, 46, 58), sh=3); s.form('#38406e', ('r', 19, 39, 39, 44), sh=1); s.r(15, 48, 16, 55, '#7d88c0'); s.r(18, 47, 19, 48, '#7d88c0')
    s.form(WHITE, ('r', 21, 48, 38, 56), sh=0); s.form('#27325a', ('p', [(29, 49), (26, 53), (29, 55), (32, 53)]), sh=0, out=None)
    s.curve([(29, 40), (29, 34), (28, 28)], c, 13, sh=2)
    s.form(c, ('e', 14, 13, 43, 35));
    for y in (37, 41): s.line('#3b559c', (23, y), (34, y))
    s.eye(23, 23, 4, (1, 1)); s.eye(35, 23, 4, (0, 1));
    for x, d in ((18, -1), (39, 1)): s.p(INK, (x, 20), (x+d, 19), (x, 18), (x+d, 22))
    s.form('#e0567a', ('e', 27, 28, 32, 31), sh=0); s.cheeks(16, 41, 28, '#a98ad8')
    s.form('#e8e4f4', ('p', [(30, 14), (32, 5), (39, 0), (48, 0), (47, 7), (41, 13), (34, 15)]), sh=2); s.line('#8d86b0', (31, 14), (45, 2)); s.p('#4a3a66', (39, 3), (43, 9), (36, 6), (40, 11))
    s.r(20, 11, 36, 13, '#27325a'); s.r(19, 13, 37, 14, INK)
    for x, y in ((9, 58), (47, 61), (6, 62)): s.form('#27325a', ('e', x-2, y-1, x+3, y+2), sh=0, out=None)
    s.r(41, 40, 42, 45, '#27325a'); s.r(18, 40, 18, 43, '#5a78c8')

def leselotte(s):
    c = '#ec93a8'
    s.form(c, ('e', 11, 31, 46, 61), sh=3)                                       # zusammengerollt
    s.im.paste(hexc('#b4566e'), (0, 0), s.mask([('e', 17, 37, 42, 60), ('-e', 18, 38, 41, 59)])); s.im.paste(hexc('#b4566e'), (0, 0), s.mask([('e', 23, 43, 37, 57), ('-e', 24, 44, 36, 56)]))
    s.form(c, ('e', 15, 11, 43, 34))
    s.form('#7a4526', ('e', 23, 4, 34, 13), ('e', 14, 10, 43, 19), ('-r', 10, 17, 50, 25)); s.r(27, 8, 30, 8, '#b5763f'); s.r(19, 14, 24, 14, '#b5763f'); s.r(22, 11, 35, 12, '#e2503f')
    for x in (23, 35): s.r(x-3, 25, x+3, 25, INK); s.p(INK, (x-3, 26), (x, 27), (x+3, 26), (x-1, 26), (x+1, 26))           # Blick gesenkt
    s.cheeks(17, 41, 28, '#d9607e'); s.smile(26, 32, 29, 1)
    s.form('#4c5f97', ('p', [(10, 39), (28, 43), (47, 39), (47, 55), (28, 59), (10, 55)]), sh=0); s.form(WHITE, ('p', [(12, 37), (20, 38), (28, 41), (28, 56), (20, 53), (12, 52)]), sh=0); s.form(WHITE, ('p', [(45, 37), (37, 38), (29, 41), (29, 56), (37, 53), (45, 52)]), sh=0)
    for y in (42, 45, 48): s.line('#a99f8a', (14, y-1), (25, y+2)); s.line('#a99f8a', (43, y-1), (32, y+2))
    s.form(c, ('e', 7, 43, 13, 48), sh=1); s.form(c, ('e', 44, 43, 50, 48), sh=1)

def foliantus(s):
    c = '#e8953f'
    for x, y, n in ((43, 53, 8), (35, 54, 9)): s.form(c, ('e', x-n, y-n, x+n, y+n)); s.r(x-1, y+n-3, x+1, y+n+1, '#8a4a1c')
    s.form(c, ('e', 10, 24, 40, 60), sh=3); s.flat('#f8cf8a', ('e', 15, 45, 34, 59));
    for y in (49, 53, 57): s.line('#d08a42', (17, y), (32, y))
    s.eye(19, 33, 4, (1, 0)); s.eye(31, 33, 4, (0, 0)); s.form(GOLD, ('e', 25, 27, 37, 39), ('-e', 26, 28, 36, 38), sh=0, out=None); s.line(GOLD, (36, 36), (39, 46)); s.r(14, 27, 22, 28, '#8a4a1c')
    s.form('#fff2dc', ('p', [(25, 40), (19, 39), (12, 44), (18, 45), (25, 43)]), ('p', [(25, 40), (31, 39), (38, 44), (32, 45), (25, 43)]), sh=1); s.form('#d2703a', ('e', 23, 36, 28, 40), sh=1)
    s.form('#7a2f3a', ('p', [(5, 26), (25, 13), (46, 26), (46, 29), (25, 17), (5, 29)]), sh=1); s.form(WHITE, ('p', [(8, 23), (24, 11), (25, 15), (10, 25)]), ('p', [(43, 23), (27, 11), (26, 15), (41, 25)]), sh=0); s.line('#b9ab8c', (13, 21), (23, 14)); s.line('#b9ab8c', (38, 21), (28, 14))
    s.form('#e2503f', ('r', 25, 12, 26, 22), ('p', [(25, 22), (24, 25), (27, 25)]), sh=0)

# ---------------------------------------------------------------- D Wetterkobolde
def pladder(s):
    y0 = '#f2b542'
    for x in (20, 32): s.form('#d8503f', ('r', x, 55, x+6, 61), ('r', x-2, 58, x+6, 61), sh=1)
    s.form(y0, ('p', [(22, 34), (36, 34), (42, 55), (15, 55)]), sh=3); s.line('#b87420', (29, 37), (29, 54)); s.p('#7a3b28', (31, 40), (31, 45), (31, 50))
    s.curve([(20, 39), (14, 44), (11, 43)], y0, 5); s.curve([(38, 39), (44, 35), (46, 31)], y0, 5); s.form('#9fd0ea', ('e', 8, 41, 12, 45), sh=0); s.form('#9fd0ea', ('e', 44, 27, 48, 31), sh=0)
    s.form('#9fd0ea', ('e', 18, 19, 40, 38)); s.dot_eyes(23, 33, 27, 4); s.grin(24, 32, 33, 36, teeth=(27,)); s.cheeks(19, 39, 31)
    s.form('#76839f', ('e', 12, 12, 26, 25), ('e', 20, 6, 38, 22), ('e', 32, 11, 47, 25), ('e', 15, 14, 44, 25), ('-r', 0, 25, 52, 30), sh=3, light=.5)
    for x, y in ((14, 29), (10, 34), (43, 38), (46, 45), (8, 51), (47, 53), (15, 50), (41, 28)): s.form('#4aa3e0', ('p', [(x, y-2), (x+2, y+2), (x, y+3), (x-2, y+2)]), sh=0, out='#2c6da8'); s.p(WHITE, (x-1, y+1))

def blitzine(s):
    c = '#ffd23f'
    s.curve([(23, 46), (19, 53), (21, 59), (17, 60)], c, 3); s.curve([(33, 46), (37, 53), (35, 59), (40, 60)], c, 3)
    s.curve([(18, 38), (11, 42), (13, 48)], c, 3); s.curve([(39, 36), (46, 33), (48, 27)], c, 3)
    for pts in ([(20, 24), (8, 21), (11, 28), (18, 32)], [(38, 24), (51, 20), (47, 27), (40, 32)], [(18, 26), (17, 8), (24, 15), (29, 2), (33, 14), (42, 7), (40, 26)]): s.form(c, ('p', pts), sh=2, light=.6)
    s.form(c, ('e', 16, 17, 42, 45), sh=3, light=.6)
    s.form(WHITE, ('p', [(31, 19), (24, 27), (28, 27), (26, 31), (33, 24), (29, 24)]), sh=0, out='#d08a1c')      # Blitz auf der Stirn
    s.eye(23, 31, 4, (1, 0), iris='#3e8fd0'); s.eye(36, 31, 4, (-1, 0), iris='#3e8fd0'); s.line(INK, (18, 25), (25, 28), w=2); s.line(INK, (41, 25), (34, 28), w=2)
    s.grin(22, 37, 37, 42, teeth=(25, 29, 33), tongue=False)
    for x, y in ((8, 54), (45, 46), (5, 37), (47, 55)): s.form('#fff3a8', ('p', [(x+2, y-3), (x-1, y+1), (x+1, y+1), (x, y+4), (x+4, y), (x+2, y)]), sh=0, out='#6a5a30')

def bibberich(s):
    c = '#bfe6f5'
    s.form(c, ('p', [(18, 32), (39, 32), (43, 48), (38, 53), (35, 62), (31, 54), (28, 64), (25, 54), (21, 61), (18, 52), (14, 47)]), sh=3)
    s.curve([(17, 42), (12, 45), (17, 49)], c, 4); s.curve([(41, 42), (46, 45), (40, 49)], c, 4)
    for x in (12, 46): s.flat('#eef9ff', ('p', [(x-2, 47), (x+2, 47), (x, 53)]))
    s.form(c, ('e', 14, 15, 43, 39), sh=3)
    s.eye(23, 26, 4, (0, 0), iris='#3e8fd0'); s.eye(34, 26, 4, (0, 0), iris='#3e8fd0'); s.p('#4a78a8', (18, 20), (19, 19), (20, 19), (38, 20), (37, 19), (36, 19))
    s.form(WHITE, ('r', 21, 32, 36, 36), sh=0)                                   # klappernde Zähne
    for i, x in enumerate(range(21, 37)): s.p(INK, (x, 34 + (i // 2) % 2))
    for x in (24, 28, 32): s.r(x, 32, x, 36, '#8fb8cc')
    s.cheeks(15, 42, 31, '#8fb6ec')
    s.form('#d8453f', ('r', 16, 38, 41, 43), ('p', [(32, 42), (39, 42), (42, 56), (36, 57)]), sh=2);
    for x in (20, 26, 32, 38): s.r(x, 39, x+1, 42, '#f7c9a8')
    s.r(36, 48, 40, 49, '#f7c9a8'); s.r(37, 53, 41, 54, '#f7c9a8')
    s.form('#d8453f', ('e', 16, 7, 41, 27), ('-r', 0, 18, 52, 30), sh=2); s.form(WHITE, ('r', 14, 16, 43, 20), sh=1); s.form(WHITE, ('e', 25, 1, 33, 9), sh=1)
    for x, h in ((17, 4), (39, 5), (21, 2)): s.flat('#eef9ff', ('p', [(x, 21), (x+2, 21), (x+1, 21+h)]))
    for x, y in ((47, 30), (8, 38), (6, 56), (49, 58), (11, 30)): s.p(WHITE, (x, y), (x-1, y), (x+1, y), (x, y-1), (x, y+1))

def pustolin(s):
    c = '#58b8a0'
    s.form('#3f9a86', ('e', 23, 55, 32, 61)); s.form('#3f9a86', ('e', 36, 55, 45, 61))
    for pts in ([(33, 27), (32, 9), (38, 14), (47, 5), (45, 16), (51, 18), (47, 30)],): s.form('#eafaf2', ('p', pts), sh=2)       # Haar im Wind
    s.line('#a5d8cc', (37, 24), (45, 10)); s.line('#a5d8cc', (42, 26), (48, 19))
    s.form(c, ('e', 17, 20, 49, 58), sh=3); s.form('#eafaf2', ('p', [(24, 24), (30, 17), (43, 20), (47, 28), (38, 25), (33, 27), (29, 23)]), sh=1)
    s.form('#8fdcc4', ('e', 13, 36, 28, 50), sh=2); s.form('#8fdcc4', ('e', 32, 36, 47, 50), sh=2)      # Pausbacken
    s.r(16, 40, 18, 42, '#f0a8a0'); s.r(41, 41, 44, 43, '#f0a8a0')
    s.form('#e07a6a', ('e', 23, 40, 32, 49), sh=1); s.form('#5a1430', ('e', 25, 42, 30, 47), sh=0, out=None)
    for x, d in ((22, 1), (36, -1)): s.r(x-2, 32, x+2, 32, INK); s.p(INK, (x-3, 31), (x+3, 31)); s.line('#eafaf2', (x-3, 28 + (d > 0)), (x+3, 28 + (d < 0)), w=2)
    s.curve([(46, 51), (50, 47)], c, 4)
    for pts in ([(20, 46), (13, 53), (6, 53), (2, 49), (4, 45), (8, 46), (7, 49)], [(22, 48), (17, 57), (9, 60), (1, 59)], [(18, 42), (10, 38), (3, 40), (1, 37)]): s.line('#3f8f8c', *[(x, y+1) for x, y in pts], w=2); s.line(WHITE, *pts, w=2)
    leaf(s, 2, 33, 9, -3, '#e08a2e'); s.form('#d8503f', ('p', [(12, 63), (15, 59), (20, 61), (16, 64)]), sh=1)

# ---------------------------------------------------------------- E Küchenmonster
def brodulf(s):
    c = '#4a4d63'
    for x in (12, 22, 32, 42): s.form('#f2904c', ('p', [(x-4, 64), (x-3, 58), (x, 55), (x+3, 59), (x+4, 64)]), sh=0, out='#c8413a'); s.flat('#ffe08a', ('p', [(x-1, 64), (x, 59), (x+2, 64)]))
    s.form(c, ('e', 9, 28, 48, 62), ('-r', 0, 0, 52, 33), sh=3); s.form('#6a6e88', ('r', 7, 31, 50, 35), sh=1); s.curve([(8, 39), (4, 42), (9, 46)], c, 3); s.curve([(49, 39), (51, 43)], c, 3)
    s.form('#8fce5a', ('e', 11, 23, 46, 33), ('e', 13, 27, 18, 42), ('e', 38, 27, 43, 38), ('-r', 19, 34, 37, 45), sh=1)      # überkochende Suppe
    s.form('#8fce5a', ('e', 16, 16, 41, 32)); s.eye(23, 24, 4, (1, 0)); s.eye(35, 24, 4, (-1, 0))
    s.form('#6a6e88', ('p', [(13, 18), (17, 11), (29, 7), (41, 9), (46, 15), (46, 17), (14, 21)]), sh=2); s.form(GOLD, ('e', 26, 3, 32, 8), sh=1)
    s.grin(16, 43, 41, 54, teeth=(20, 24, 32, 36)); s.r(12, 40, 12, 48, '#7d819e'); s.r(13, 49, 13, 51, '#7d819e')
    for x, y, n in ((9, 22, 2), (46, 24, 2), (12, 15, 1), (49, 12, 1)): s.form('#c5ec8a', ('e', x-n, y-n, x+n, y+n), sh=0, out='#5c9a3c')

def toastav(s):
    c = '#c3cad8'
    for x, d, h in ((15, 0, 8), (31, 1, 4)):
        s.form('#d9964c', ('e', x, h, x+12, h+9), ('r', x+1, h+4, x+11, 34), sh=0); s.form('#f3cf94', ('e', x+2, h+2, x+10, h+9), ('r', x+3, h+5, x+9, 34), sh=0, out=None)
        s.r(x+3, h+8, x+4, h+10, INK); s.r(x+8, h+8, x+9, h+10, INK); s.smile(x+4, x+8, h+13, 1)
    s.form('#7a3b28', ('r', 12, 58, 18, 61), sh=0); s.form('#7a3b28', ('r', 40, 58, 46, 61), sh=0)
    s.form(c, ('r', 9, 32, 49, 57), ('r', 11, 29, 47, 59), sh=3); s.form('#5a6377', ('r', 14, 28, 28, 30), sh=0); s.form('#5a6377', ('r', 31, 28, 45, 30), sh=0)
    s.eye(22, 41, 4, (0, 1)); s.eye(36, 41, 4, (0, 1)); s.r(17, 34, 26, 35, '#7a859c'); s.r(32, 34, 41, 35, '#7a859c'); s.grin(20, 48, 38, 55, teeth=(23, 28, 33))
    s.form('#d8453f', ('r', 48, 38, 51, 42), sh=0); s.r(12, 34, 13, 48, WHITE); s.r(12, 50, 13, 51, WHITE)
    s.curve([(9, 54), (5, 57), (4, 62)], '#2a1a2e', 2, out=None); s.form(GOLD, ('r', 2, 60, 6, 62), sh=0)
    for x, y in ((12, 26), (46, 24), (30, 24)): s.r(x, y, x+1, y, '#c4813f')

def zwiebella(s):
    c = '#c58ac0'
    for pts in ([(28, 17), (24, 9), (18, 5)], [(29, 17), (30, 8), (29, 1)], [(30, 17), (35, 9), (42, 6)]): s.curve(pts, '#7cbf5a', 3)
    s.form('#a86aa6', ('e', 17, 56, 27, 62)); s.form('#a86aa6', ('e', 32, 56, 42, 62))
    s.form(c, ('p', [(29, 14), (34, 20), (43, 26), (48, 37), (46, 49), (38, 57), (20, 57), (12, 49), (10, 37), (15, 26), (24, 20)]), sh=3, light=.5)
    for pts in ([(29, 17), (20, 26), (15, 38), (19, 54)], [(29, 17), (38, 26), (43, 38), (39, 54)]): s.line('#9a5a98', *pts)
    s.line('#e6bfe0', (28, 19), (23, 28)); s.line('#e6bfe0', (30, 19), (34, 27))
    s.eye(23, 36, 5, (1, -1), iris='#5c9a3c'); s.eye(36, 36, 5, (0, -1), iris='#5c9a3c'); s.line(INK, (17, 30), (23, 28)); s.line(INK, (42, 30), (36, 28))
    for x, y in ((18, 42), (40, 42)): s.form('#6cc0ee', ('p', [(x, y), (x+2, y+4), (x+1, y+7), (x-1, y+7), (x-2, y+4)]), sh=0, out='#2c6da8'); s.p(WHITE, (x-1, y+4))
    s.smile(26, 34, 50, -3); s.p('#e0567a', (30, 50), (29, 50), (31, 50)); s.form('#6cc0ee', ('e', 11, 58, 19, 61), sh=0, out='#2c6da8'); s.form('#6cc0ee', ('e', 40, 59, 50, 62), sh=0, out='#2c6da8')
    s.curve([(12, 42), (7, 47), (8, 51)], c, 3); s.curve([(47, 42), (50, 46)], c, 3)

def teekla(s):
    c = '#6cb7b0'
    s.form(c, ('e', 0, 32, 12, 48), ('-e', 3, 35, 12, 45), sh=1)                               # Henkel
    s.form(c, ('p', [(34, 50), (43, 41), (44, 32), (46, 28), (44, 25), (51, 25), (50, 31), (50, 41), (44, 52), (36, 58)]), sh=1)      # Tülle
    s.form('#4c938e', ('r', 17, 58, 34, 61), sh=1); s.form(c, ('e', 8, 27, 42, 60), sh=3)
    s.form(WHITE, ('r', 15, 26, 36, 29), sh=1); s.form(c, ('e', 16, 17, 35, 33), ('-r', 0, 26, 52, 40), sh=2); s.form('#e2503f', ('e', 22, 11, 28, 17), sh=1)
    s.eye(18, 38, 4, (1, 0)); s.eye(31, 38, 4, (1, 0))
    for x, d in ((13, -1), (36, 1)): s.p(INK, (x, 35), (x+d, 34), (x, 33), (x+d, 37))
    s.form('#e0567a', ('e', 21, 46, 28, 50), sh=0); s.r(22, 48, 27, 48, '#8a2448'); s.cheeks(10, 39, 43, '#f0a0a0')
    for x, y in ((15, 53), (25, 55), (34, 52)): s.p('#f6d0dc', (x, y-1), (x-1, y), (x+1, y), (x, y+1)); s.p(GOLD, (x, y))
    for x, y in ((46, 20), (43, 14), (47, 7)): s.form(WHITE, ('e', x-3, y-2, x+2, y+2), sh=0, out='#d8a78d')      # Dampf

# ---------------------------------------------------------------- F Felsbrummer
def geroelf(s):
    c = '#8f93a8'
    s.form('#767a90', ('r', 18, 53, 27, 61), sh=2); s.form('#767a90', ('r', 32, 53, 41, 61), sh=2)
    s.form(c, ('p', [(12, 26), (19, 21), (39, 21), (47, 27), (46, 48), (40, 55), (19, 55), (13, 48)]), sh=3)
    s.form(c, ('p', [(4, 30), (12, 26), (15, 35), (12, 43), (4, 42)]), sh=2); s.form(c, ('p', [(46, 27), (51, 31), (51, 43), (46, 43)]), sh=2)
    s.form('#a3a7bc', ('p', [(1, 46), (5, 42), (13, 43), (16, 50), (13, 59), (4, 60), (0, 55)]), sh=2); s.form('#a3a7bc', ('p', [(42, 47), (45, 42), (51, 43), (51, 60), (45, 60), (41, 54)]), sh=2)
    for x in (5, 9): s.line(INK, (x, 54), (x, 58))
    for x in (46, 50): s.line(INK, (x, 54), (x, 58))
    s.form(c, ('p', [(17, 14), (23, 9), (37, 9), (43, 15), (42, 32), (36, 36), (23, 36), (17, 31)]), sh=3)
    s.form('#6fa04a', ('e', 14, 7, 25, 15), ('e', 21, 4, 35, 13), ('e', 32, 6, 46, 16), ('p', [(16, 12), (17, 20), (20, 13)]), ('p', [(41, 13), (43, 21), (38, 14)]), sh=2); s.r(28, 2, 28, 5, '#4c7a30'); s.form('#f6a5c0', ('e', 26, 0, 31, 3), sh=0)
    s.r(20, 17, 39, 19, '#5a5e74'); s.r(23, 20, 26, 23, INK); s.r(33, 20, 36, 23, INK); s.r(24, 21, 25, 22, '#ffd75e'); s.r(34, 21, 35, 22, '#ffd75e')
    s.r(22, 28, 37, 29, INK); s.r(25, 26, 26, 28, WHITE); s.r(33, 26, 34, 28, WHITE)
    s.line('#5a5e74', (20, 42), (24, 45), (23, 49)); s.line('#5a5e74', (38, 38), (34, 42), (37, 46)); s.p('#6fa04a', (28, 47), (29, 47), (29, 48), (15, 38), (16, 38))

def glitzberta(s):
    for pts, c in (([(12, 58), (5, 42), (9, 33), (17, 40), (20, 58)], '#5fc0d8'), ([(42, 58), (49, 40), (45, 30), (37, 38), (34, 58)], '#5fc0d8'), ([(18, 58), (14, 28), (20, 17), (27, 28), (27, 58)], '#b98ae0'), ([(30, 58), (33, 24), (39, 13), (45, 26), (41, 58)], '#b98ae0'), ([(15, 59), (18, 34), (29, 10), (39, 34), (43, 59)], '#ee8fc0')):
        s.form(c, ('p', pts), sh=2, light=.6)
        a, b = max(pts, key=lambda p: -p[1]), pts[-1]; s.line(mix(c, '#ffffff', .55) if False else '#fbe0f0', (a[0]+1, a[1]+3), (a[0]+2, a[1]+12))
    s.line('#c05c98', (29, 12), (25, 30)); s.line('#c05c98', (25, 30), (18, 35)); s.line('#c05c98', (25, 30), (33, 31)); s.line('#c05c98', (33, 31), (39, 35)); s.line('#c05c98', (29, 12), (33, 31))
    s.eye(24, 40, 4, (0, -1), iris='#5fc0d8'); s.eye(35, 40, 4, (-1, -1), iris='#5fc0d8');
    for x, d in ((19, -1), (40, 1)): s.p(INK, (x, 37), (x+d, 36), (x, 35))
    s.grin(25, 48, 34, 53, teeth=(28,)); s.cheeks(18, 41, 46, '#fb6f9a')
    s.form('#8a7aa0', ('e', 9, 55, 49, 64), ('-r', 0, 0, 52, 57), sh=1)
    for x, y in ((46, 10), (20, 9), (49, 24), (8, 27)): s.p(WHITE, (x, y), (x-1, y), (x+1, y), (x, y-1), (x, y+1), (x, y-2), (x, y+2), (x-2, y), (x+2, y))

def lavinia(s):
    c = '#5c4458'
    for a in ([(24, 14), (18, 9), (20, 3)], [(29, 13), (28, 6), (32, 1)], [(33, 14), (39, 10), (38, 4)]): s.curve(a, '#ff8a3c', 4, out='#b8322a')
    s.form(c, ('p', [(22, 17), (36, 17), (41, 32), (49, 52), (49, 61), (8, 61), (8, 52), (17, 32)]), sh=3)
    s.form('#ff8a3c', ('e', 20, 12, 38, 21), ('p', [(22, 18), (21, 27), (24, 30), (26, 21)]), ('p', [(31, 18), (32, 24), (34, 25), (35, 18)]), ('p', [(35, 18), (38, 34), (41, 35), (38, 18)]), out='#b8322a', sh=2, light=.6)
    s.eye(22, 36, 4, (1, 0), white='#ffe08a', iris='#ff8a3c'); s.eye(35, 36, 4, (0, 0), white='#ffe08a', iris='#ff8a3c')
    m = s.form('#ffb23c', ('e', 18, 36, 39, 52), ('-r', 0, 0, 52, 44), sh=0, out='#8a2424'); s.flat('#fff0a8', ('e', 23, 48, 34, 54), inside=m); s.r(22, 44, 24, 46, c); s.r(33, 44, 35, 46, c)
    for pts in ([(12, 60), (15, 55), (13, 51)], [(43, 60), (41, 55), (45, 50)], [(28, 60), (29, 56), (26, 54)]): s.line('#ff8a3c', *pts); s.p('#ffe08a', pts[1])
    s.curve([(12, 48), (6, 44), (5, 38)], c, 4); s.curve([(45, 48), (49, 43), (48, 38)], c, 4)
    for x, y in ((10, 28), (46, 27), (44, 8), (14, 33)): s.p('#ffb23c', (x, y), (x+1, y), (x, y+1))

def kieselinde(s):
    s.form('#8a7f9a', ('e', 8, 50, 48, 63), sh=2); s.form('#c9b8a0', ('e', 13, 39, 45, 53), sh=2); s.form('#7fa0a8', ('e', 17, 30, 40, 42), sh=2)
    s.form('#e0b0a0', ('e', 13, 11, 45, 33), sh=3)
    for x, y in ((14, 57), (30, 59), (41, 55)): s.r(x, y, x+2, y, '#a79cb8')
    for x, y in ((18, 47), (36, 45), (28, 49)): s.p('#8f7d64', (x, y), (x+1, y), (x+3, y+1))
    s.r(20, 36, 24, 36, '#b5d0d4'); s.r(31, 38, 35, 38, '#5c7a82')
    s.line('#7a4a2a', (18, 38), (8, 33), (4, 27), w=2); s.line('#7a4a2a', (8, 33), (4, 35), w=1); s.line('#7a4a2a', (39, 38), (47, 41), (51, 38), w=2); s.line('#7a4a2a', (47, 41), (50, 45), w=1); s.p('#6fb04a', (3, 26), (4, 25), (5, 26), (51, 37), (50, 36))
    s.eye(23, 21, 4, (0, -1)); s.eye(35, 21, 4, (0, -1)); s.r(28, 26, 30, 28, '#7a1f33'); s.p(INK, (27, 26), (27, 27), (31, 26), (31, 27), (28, 29), (29, 29), (30, 29), (28, 25), (29, 25), (30, 25)); s.cheeks(15, 43, 26, '#d2788a')
    s.curve([(29, 11), (31, 6)], '#6fb04a', 2)
    for x, y in ((31, 1), (28, 3), (34, 3), (29, 6), (33, 6)): s.form(WHITE, ('e', x-1, y-1, x+2, y+1), sh=0, out='#8d86b0')
    s.r(31, 3, 32, 4, GOLD)

# ---------------------------------------------------------------- G Sternenwichte
def mondolin(s):
    c = '#ffe08a'
    s.form(c, ('e', 9, 13, 47, 57), ('-e', 26, 8, 60, 47), ('p', [(24, 31), (32, 35), (25, 38)]), sh=3)
    s.r(25, 34, 28, 35, c); s.r(15, 30, 20, 30, INK); s.p(INK, (14, 29), (21, 29), (15, 31), (18, 31), (20, 31), (15, 32), (20, 32)); s.r(14, 26, 19, 26, '#c4933a'); s.smile(19, 25, 41, 2); s.p(INK, (26, 40)); s.r(14, 36, 17, 38, '#f2a878')
    s.form('#8a4ab0', ('p', [(12, 24), (14, 13), (23, 6), (35, 5), (43, 12), (34, 13), (29, 19)]), sh=2); s.form(WHITE, ('p', [(9, 23), (11, 27), (30, 21), (29, 16)]), sh=1); s.form(GOLD, ('e', 41, 10, 47, 16), sh=1)
    s.p('#d9a0ee', (18, 14), (24, 12), (30, 9), (17, 18), (24, 16))
    s.curve([(37, 46), (47, 37)], '#8a4a26', 2); s.form('#8a4a26', ('p', [(45, 36), (49, 32), (51, 35), (48, 39)]), sh=0)
    s.form('#d8803f', ('e', 24, 43, 39, 58), sh=2); s.flat('#5b2f2a', ('e', 29, 48, 34, 53)); s.line('#fff0c0', (28, 54), (47, 37)); s.r(26, 55, 29, 56, '#5b2f2a')
    s.curve([(18, 46), (22, 52), (28, 51)], c, 3); s.curve([(43, 50), (43, 42)], c, 3)
    s.curve([(23, 56), (22, 61)], c, 3); s.curve([(35, 58), (36, 62)], c, 3)
    for x, y in ((45, 21), (38, 26)): s.r(x, y, x, y+5, WHITE); s.r(x-2, y+4, x-1, y+5, WHITE); s.r(x+1, y, x+2, y+1, WHITE)

def ringolf(s):
    c = '#ee8a4a'
    s.curve([(23, 50), (21, 57), (18, 60)], '#c8603a', 3); s.curve([(35, 50), (37, 57), (40, 60)], '#c8603a', 3)
    m = s.form(c, ('e', 13, 15, 46, 50), sh=3)
    for y0, y1, k in ((19, 21, '#f8c07a'), (34, 36, '#c8603a'), (43, 44, '#f8c07a')): s.r(0, y0, 52, y1, k, inside=m)
    s.form('#5fc0b0', ('e', 3, 35, 51, 50), ('-e', 9, 37, 45, 45), sh=1);
    hide = s.mask([('e', 14, 16, 45, 41)]); part = Image.new('RGBA', (PW, PH), (0, 0, 0, 0)); q = Stage(); q.form(c, ('e', 13, 15, 46, 50), sh=3); q.r(0, 19, 52, 21, '#f8c07a', inside=m); q.r(0, 34, 52, 36, '#c8603a', inside=m)
    s.im.paste(q.im, (0, 0), hide)
    s.eye(23, 27, 4, (0, 1)); s.eye(36, 27, 4, (0, 1)); s.grin(23, 34, 36, 39, teeth=(26, 31)); s.r(18, 21, 25, 21, '#8a3a1c'); s.r(33, 21, 40, 21, '#8a3a1c')
    s.curve([(14, 30), (8, 27), (6, 21)], c, 3); s.curve([(45, 30), (50, 26), (49, 19)], c, 3)
    for x, y in ((6, 46), (15, 49), (28, 48), (40, 48)): s.p('#c5f0e6', (x, y), (x+1, y), (x+2, y))
    s.form('#d9d2ee', ('e', 30, 5, 37, 12), sh=1); s.p('#8d86b0', (32, 8), (34, 9))

def kometa(s):
    for pts, c in (([(13, 32), (26, 17), (27, 8), (34, 13), (44, 0), (44, 9), (51, 5), (47, 20), (51, 27), (44, 32), (47, 41), (37, 50)], '#3f7fd0'), ([(18, 34), (30, 16), (42, 5), (42, 16), (47, 13), (43, 27), (44, 36), (38, 46)], '#5fc0ee'), ([(24, 32), (33, 20), (40, 12), (39, 22), (41, 24), (39, 40)], '#d5f5ff')): s.form(c, ('p', pts), sh=0, out=INK if c == '#3f7fd0' else None)
    s.form('#a8d8f0', ('e', 8, 26, 41, 59), sh=3, light=.6)
    for x, y, n in ((13, 47, 2), (35, 50, 2), (31, 31, 2), (24, 55, 1)): s.flat('#7ab0d4', ('e', x-n, y-n, x+n, y+n))
    s.eye(18, 41, 5, (-1, 1), iris='#8a4ab0'); s.eye(31, 41, 5, (-1, 1), iris='#8a4ab0'); s.line(INK, (12, 33), (21, 36), w=2); s.line(INK, (37, 33), (28, 36), w=2)
    s.grin(16, 49, 32, 55, teeth=(19, 23, 27), tongue=False)
    for x, y in ((45, 48), (49, 38), (13, 22), (46, 55)): s.p('#ffe08a', (x, y), (x+1, y), (x, y+1), (x+1, y+1))

def antenno(s):
    c = '#b07ad0'
    for pts in ([(21, 50), (15, 54), (13, 61), (8, 62)], [(27, 52), (26, 59), (23, 63)], [(33, 52), (35, 59), (39, 63)], [(38, 50), (44, 54), (45, 60), (50, 61)]): s.curve(pts, c, 3)
    s.form('#8f98b8', ('r', 17, 24, 42, 52), ('e', 17, 46, 42, 56), sh=3);
    s.form('#1f2a4a', ('e', 14, 27, 45, 42), sh=0); s.flat('#35507a', ('e', 17, 29, 30, 34)); s.eye(24, 35, 3, (0, 0), white='#8ff0c0', out=None); s.eye(35, 35, 3, (0, 0), white='#8ff0c0', out=None)
    for x in range(23, 37, 3): s.r(x, 45, x+1, 50, '#4a5170')
    s.r(20, 45, 20, 46, '#e2503f'); s.r(39, 45, 39, 46, '#8ff0c0'); s.r(20, 49, 20, 50, GOLD)
    s.form('#dfe4f0', ('p', [(12, 13), (46, 13), (42, 20), (35, 24), (24, 24), (16, 20)]), sh=2); s.form('#9aa3c0', ('e', 12, 10, 46, 16), sh=0); s.line('#dfe4f0', (17, 13), (41, 13)); s.r(28, 5, 29, 13, INK); s.form('#e2503f', ('e', 26, 1, 31, 6), sh=1)
    for pts in ([(20, 7), (18, 4), (19, 1)], [(37, 7), (39, 4), (38, 1)], [(43, 8), (46, 4), (44, 0)]): s.line('#ffe08a', *pts)
    s.curve([(17, 40), (9, 38), (6, 32)], c, 3); s.curve([(42, 40), (48, 43), (50, 49)], c, 3); s.form(c, ('e', 3, 28, 8, 33), sh=1)

# ---------------------------------------------------------------- H Flauschmonster
def zotteline(s):
    c = '#c9a0e8'
    s.form('#e8788e', ('e', 14, 56, 28, 63), sh=1); s.form('#e8788e', ('e', 31, 56, 45, 63), sh=1)
    s.form(c, ('e', 13, 12, 46, 42), ('p', [(13, 27), (10, 57), (14, 54), (16, 60), (20, 55), (23, 61), (27, 55), (30, 61), (34, 55), (37, 61), (40, 55), (44, 59), (45, 53), (49, 56), (46, 27)]), sh=3)
    for x0, y0, x1, y1 in ((22, 18, 15, 50), (26, 16, 22, 54), (30, 15, 30, 56), (34, 16, 38, 54), (38, 18, 44, 50), (18, 24, 13, 40), (42, 24, 46, 42)): s.line('#9a70c0', (x0, y0), ((x0+x1)//2-(1 if x0 < 30 else -1), (y0+y1)//2), (x1, y1))
    s.line('#e8d0fa', (24, 18), (18, 44)); s.line('#e8d0fa', (28, 17), (26, 48))
    s.form('#f2904c', ('e', 24, 32, 36, 41), sh=2); s.p(INK, (28, 38), (32, 38)); s.p(WHITE, (18, 30), (19, 30), (40, 30), (41, 30))       # nur Nase und zwei Lichtpunkte
    s.smile(25, 35, 45, 2); s.r(27, 47, 28, 48, WHITE)
    s.form('#e2503f', ('p', [(29, 12), (17, 5), (17, 17)]), ('p', [(30, 12), (42, 5), (42, 17)]), sh=2); s.form('#f2b542', ('e', 26, 8, 33, 15), sh=1)

def wuschka(s):
    c = '#f2904c'
    s.form('#8a4a2a', ('e', 16, 56, 26, 62)); s.form('#8a4a2a', ('e', 33, 56, 43, 62))
    s.curve([(43, 50), (49, 49), (50, 43)], c, 4); s.form('#b85a24', ('p', [(46, 42), (47, 35), (51, 30), (51, 42)]), sh=1)       # Schwanz mit Pinsel
    s.form(c, fur(29, 38, 18, 18, 17, 4), sh=3)
    for x, y in ((15, 46), (18, 51), (41, 50), (43, 45), (25, 55), (34, 55), (14, 33), (44, 32)): s.p('#b85a24', (x, y), (x+1, y+1), (x+2, y))
    s.form(c, ('p', [(17, 23), (17, 12), (25, 19)]), sh=1); s.form(c, ('p', [(41, 23), (44, 11), (34, 18)]), sh=1); s.p('#ffd0a0', (19, 16), (19, 17), (20, 18), (41, 15), (41, 16), (40, 17))
    s.eye(29, 34, 10, (0, 0)); s.flat('#5fc0b0', ('e', 23, 28, 35, 40)); s.flat(INK, ('e', 26, 31, 32, 37)); s.r(26, 30, 28, 32, WHITE); s.p(WHITE, (32, 37)); s.p('#f0b0a0', (20, 34), (21, 35), (38, 33), (37, 34))
    s.smile(23, 35, 48, 3); s.r(25, 49, 26, 51, WHITE); s.r(33, 49, 34, 51, WHITE)

def sockrates(s):
    c = '#4fa8a0'
    s.form('#2f7a74', ('e', 13, 55, 26, 62)); s.form('#2f7a74', ('e', 32, 55, 45, 62))
    s.form(c, fur(29, 37, 19, 21, 18, 3), sh=3)
    s.form(WHITE, ('p', [(14, 38), (15, 50), (20, 57), (25, 55), (29, 61), (33, 55), (38, 57), (43, 50), (44, 38), (36, 42), (22, 42)]), sh=2)       # Philosophenbart
    m = s.form('#6b1f3a', ('e', 18, 36, 40, 48), sh=0); s.r(20, 37, 22, 39, WHITE, inside=m); s.r(36, 37, 38, 39, WHITE, inside=m)
    s.form('#e2503f', ('p', [(24, 42), (32, 42), (33, 53), (42, 55), (43, 60), (34, 61), (26, 57)]), sh=1)            # die Socke
    for y in (45, 49, 53): s.r(25, y, 32, y+1, '#fbe3b8')
    s.p('#fbe3b8', (38, 56), (38, 57), (38, 58), (38, 59));
    s.eye(22, 28, 4, (1, 1)); s.eye(36, 28, 4, (-1, 1)); s.form(WHITE, ('p', [(16, 23), (26, 21), (26, 23), (17, 26)]), sh=0, out=None); s.form(WHITE, ('p', [(42, 23), (32, 21), (32, 23), (41, 26)]), sh=0, out=None)
    for x, y in ((15, 20), (18, 16), (22, 13), (26, 12), (43, 20), (40, 16), (36, 13), (32, 12)): s.form('#8fbf3f', ('e', x-2, y-2, x+2, y+1), sh=0, out='#3f6a20')       # Lorbeer
    s.p('#e2503f', (20, 18), (38, 18), (29, 13))

def knuddolf(s):
    c = '#e8c04a'
    for a in ([(16, 33), (8, 28), (3, 20)], [(43, 33), (49, 28), (51, 20)], [(15, 43), (7, 45), (2, 40)], [(44, 43), (49, 46), (51, 41)]): s.curve(a, c, 6, sh=2)
    s.form('#c08a2a', ('e', 14, 55, 27, 62)); s.form('#c08a2a', ('e', 32, 55, 45, 62))
    s.form(c, fur(29, 41, 17, 18, 16, 2), ('e', 15, 14, 44, 42), sh=3)
    for k in (-1, 1): s.form('#f3e6c8', ('p', [(29+k*5, 15), (29+k*9, 12), (29+k*10, 7), (29+k*7, 2), (29+k*12, 5), (29+k*13, 11), (29+k*11, 18)]), sh=1); s.p('#c9b48a', (29+k*9, 13), (29+k*10, 14), (29+k*11, 9), (29+k*12, 10))
    s.flat('#f8e29a', ('e', 18, 38, 40, 57)); s.form('#e2503f', ('e', 22, 43, 29, 50), ('e', 29, 43, 36, 50), ('p', [(22, 48), (36, 48), (29, 55)]), sh=2)
    s.eye(23, 25, 4, (0, 0)); s.eye(35, 25, 4, (0, 0)); s.form('#8a5a2a', ('e', 27, 28, 31, 31), sh=0); s.grin(20, 33, 38, 39, teeth=()); s.r(22, 33, 23, 35, WHITE); s.r(35, 33, 36, 35, WHITE); s.cheeks(16, 42, 30)
    for x in (27, 29, 31): s.r(x, 12, x, 15, '#b8862a')

GROUPS = [   # Kürzel, Farbe, Schriftfarbe, deutscher und englischer Name, Zeichen
 ('A', '#6b4a9c', CREAM, 'Kellergeister', 'Cellar ghosts', "..####..\n.######.\n.#.##.#.\n.#.##.#.\n.######.\n.######.\n.######.\n.#.##.#."),
 ('B', '#35783f', CREAM, 'Sumpfwesen', 'Swamp folk', "...##...\n...##...\n..####..\n..####..\n.######.\n.######.\n.######.\n..####.."),
 ('C', '#b8571c', CREAM, 'Bücherwürmer', 'Bookworms', ".##..##.\n########\n#..##..#\n#..##..#\n#..##..#\n#..##..#\n########\n...##..."),
 ('D', '#2468a8', CREAM, 'Wetterkobolde', 'Weather imps', "....###.\n...###..\n..###...\n.######.\n...###..\n..###...\n.##.....\n.#......"),
 ('E', '#b82f35', CREAM, 'Küchenmonster', 'Kitchen monsters', "...##...\n.######.\n........\n########\n########\n########\n.######.\n.######."),
 ('F', '#565f76', CREAM, 'Felsbrummer', 'Rock grumblers', "........\n...##...\n..####..\n..####..\n.######.\n.#######\n########\n########"),
 ('G', '#e0a52c', INK, 'Sternenwichte', 'Star sprites', "...##...\n...##...\n########\n.######.\n..####..\n.######.\n.##..##.\n.#....#."),
 ('H', '#c04a82', CREAM, 'Flauschmonster', 'Fluffy monsters', ".##..##.\n.##..##.\n#......#\n##.##.##\n..####..\n.######.\n.######.\n..#..#.."),
]
MONSTERS = {
 'A': [('Mottrich', mottrich), ('Gurkuline', gurkuline), ('Klimper', klimper), ('Knollbert', knollbert)],
 'B': [('Modderik', modderik), ('Blubbine', blubbine), ('Quabbo', quabbo), ('Lulatsch', lulatsch)],
 'C': [('Schmökrat', schmoekrat), ('Tintula', tintula), ('Leselotte', leselotte), ('Foliantus', foliantus)],
 'D': [('Pladder', pladder), ('Blitzine', blitzine), ('Bibberich', bibberich), ('Pustolin', pustolin)],
 'E': [('Brodulf', brodulf), ('Toastav', toastav), ('Zwiebella', zwiebella), ('Teekla', teekla)],
 'F': [('Gerölf', geroelf), ('Glitzberta', glitzberta), ('Lavinia', lavinia), ('Kieselinde', kieselinde)],
 'G': [('Mondolin', mondolin), ('Ringolf', ringolf), ('Kometa', kometa), ('Antenno', antenno)],
 'H': [('Zotteline', zotteline), ('Wuschka', wuschka), ('Sockrates', sockrates), ('Knuddolf', knuddolf)],
}
FLOAT = {'Mottrich', 'Klimper', 'Blubbine', 'Modderik', 'Lulatsch', 'Kometa', 'Brodulf'}      # ohne Schatten auf dem Boden
MIRROR = {'Lulatsch': 9}                                   # sieht von der Ecke mit dem Kürzel weg und rückt so weit nach rechts

def card(g, k):
    key, col, ink, _, _, sign = GROUPS[g]; name, draw = MONSTERS[key][k]
    im = base(); d = ImageDraw.Draw(im); dark = mix(col, '#1a0f28', .3); light = mix(col, '#ffffff', .22)
    d.rectangle([2, 2, W-3, H-3], fill=hexc(col)); d.rectangle([2, 2, W-3, 2], fill=light); d.rectangle([2, 2, 2, H-3], fill=light); d.rectangle([2, H-3, W-3, H-3], fill=dark); d.rectangle([W-3, 2, W-3, H-3], fill=dark)
    stage = Stage(); draw(stage)
    if name not in FLOAT: shadow(stage, 9, 49, 61)
    scene = backdrop(key, k); figure = stage.im
    if name in MIRROR: figure = Image.new('RGBA', (PW, PH), (0, 0, 0, 0)); figure.paste(stage.im.transpose(Image.FLIP_LEFT_RIGHT), (MIRROR[name], 0))
    scene.alpha_composite(figure)
    d.rectangle([3, 3, W-4, 70], fill=hexc(INK)); im.alpha_composite(scene, (4, 4))
    # Schild mit Kürzel und Zeichen
    d.polygon([(2, 2), (19, 2), (19, 24), (15, 29), (2, 29)], fill=hexc(INK)); d.polygon([(2, 2), (18, 2), (18, 23), (14, 28), (2, 28)], fill=hexc(col)); d.rectangle([2, 2, 18, 2], fill=light); d.rectangle([2, 2, 2, 28], fill=light)
    a, b = BIG[key], BIG[str(k+1)]; x = 3 if k else 4; put(im, a, x, 5, hexc(ink)); put(im, b, x+7, 5, hexc(ink)); put(im, bitmap(sign), 5, 18, hexc(ink))
    # Name
    glyphs = [SMALL[c] for c in name.upper()]; w = sum(len(q[0]) + 1 for q in glyphs) - 1; x = (W - w) // 2 + (W - w) % 2
    for q in glyphs: put(im, q, x, 79 - len(q), hexc(ink)); x += len(q[0]) + 1
    return im

def back():
    """Rückseite: Schloss mit neugierigen Augen im Schlüsselloch."""
    im = base(); d = ImageDraw.Draw(im); px = im.load(); d.rectangle([3, 3, W-4, H-4], fill=hexc('#2f2143'))
    for y in range(4, H-4):
        for x in range(4, W-4):
            u, v = abs(x - 29.5), abs(y - 41.5); k = int(u + v) % 14
            px[x, y] = hexc('#4a3568' if k < 8 else '#392752')
            if k == 4 and int(abs(u - v)) % 14 == 4: px[x, y] = hexc(GOLD)
    d.rectangle([4, 4, W-5, H-5], outline=hexc(GOLD))
    d.ellipse([12, 21, 47, 62], fill=hexc(INK)); d.ellipse([13, 22, 46, 61], fill=hexc(GOLD)); d.ellipse([13, 23, 46, 61], fill=hexc(GOLD2)); d.ellipse([14, 23, 45, 60], fill=hexc(GOLD)); d.ellipse([17, 26, 42, 57], outline=hexc(GOLD2))
    d.ellipse([20, 28, 39, 46], fill=hexc(INK)); d.polygon([(25, 42), (34, 42), (38, 55), (21, 55)], fill=hexc(INK))
    for x in (24, 32): d.ellipse([x-1, 34, x+4, 40], fill=hexc('#ffe08a')); d.rectangle([x+1, 36, x+2, 39], fill=hexc(INK)); px[x+1, 36] = hexc(WHITE)
    for x, y in ((29, 50), (27, 49), (31, 49)): px[x, y] = hexc('#e2503f')
    return im

if __name__ == '__main__':
    out = os.path.join(ROOT, 'packs/cards/quartett-monster'); os.makedirs(out, exist_ok=True)
    order = [s + r for r in RANKS for s in SUITS]; cols = 8; rows = math.ceil(len(order) / cols); sheet = Image.new('RGBA', (cols * W, rows * H), (0, 0, 0, 0)); titles = {}
    for i, key in enumerate(order):
        g, k = divmod(i, 4); letter, _, _, de, en, _ = GROUPS[g]; name = MONSTERS[letter][k][0]
        sheet.paste(card(g, k), (i % cols * W, i // cols * H)); titles[key] = {'de': f'{letter}{k+1} {name}', 'en': f'{letter}{k+1} {name}'}
    sheet.save(os.path.join(out, 'karten.png'), optimize=True); back().save(os.path.join(out, 'back.png'))
    m = {'format': 'kartenkammer/paket@1', 'kind': 'cards', 'id': 'quartett-monster', 'version': '1.0.0', 'name': {'de': 'Kammermonster', 'en': 'Chamber monsters'}, 'author': 'semock001', 'license': 'CC0-1.0',
         'for': 'quartett', 'size': {'w': W, 'h': H}, 'pixelated': True, 'large': True, 'back': 'back.png', 'sheet': {'image': 'karten.png', 'columns': cols, 'order': order}, 'titles': titles}
    json.dump(m, open(os.path.join(out, 'paket.json'), 'w'), ensure_ascii=False, indent=2)
