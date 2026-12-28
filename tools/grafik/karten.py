#!/usr/bin/env python3
"""Zeichnet die mitgelieferten Kartensets als Pixelgrafik.
Aufruf: python3 tools/grafik/karten.py   (schreibt nach packs/cards/*)"""
import json, math, os
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
W, H = 60, 84
RANKS = ['2','3','4','5','6','7','8','9','T','J','Q','K','A']
SUITS = ['C','S','H','D']

def hexc(s, a=255):
    s = s.lstrip('#'); return (int(s[0:2],16), int(s[2:4],16), int(s[4:6],16), a)

def bitmap(rows): return [[c != '.' for c in r] for r in rows.strip('\n').split('\n')]

GLYPH = {k: bitmap(v) for k, v in {
'2': ".#####.\n##...##\n.....##\n....##.\n...##..\n..##...\n.##....\n##.....\n#######",
'3': ".#####.\n##...##\n.....##\n.....##\n..####.\n.....##\n.....##\n##...##\n.#####.",
'4': "....##.\n...###.\n..####.\n.##.##.\n##..##.\n#######\n....##.\n....##.\n....##.",
'5': "#######\n##.....\n##.....\n######.\n.....##\n.....##\n.....##\n##...##\n.#####.",
'6': "..####.\n.##....\n##.....\n######.\n##...##\n##...##\n##...##\n##...##\n.#####.",
'7': "#######\n.....##\n.....##\n....##.\n....##.\n...##..\n...##..\n..##...\n..##...",
'8': ".#####.\n##...##\n##...##\n##...##\n.#####.\n##...##\n##...##\n##...##\n.#####.",
'9': ".#####.\n##...##\n##...##\n##...##\n.######\n.....##\n.....##\n....##.\n.####..",
'T': "##..####\n##.##..##\n##.##..##\n##.##..##\n##.##..##\n##.##..##\n##.##..##\n##.##..##\n##..####",
'J': ".....##\n.....##\n.....##\n.....##\n.....##\n.....##\n##...##\n##...##\n.#####.",
'Q': ".#####.\n##...##\n##...##\n##...##\n##...##\n##...##\n##.#.##\n##..##.\n.###.##",
'K': "##...##\n##..##.\n##.##..\n####...\n###....\n####...\n##.##..\n##..##.\n##...##",
'A': "..###..\n.##.##.\n##...##\n##...##\n##...##\n#######\n##...##\n##...##\n##...##",
'B': "######.\n##...##\n##...##\n##...##\n######.\n##...##\n##...##\n##...##\n######.",
'D': "#####..\n##..##.\n##...##\n##...##\n##...##\n##...##\n##...##\n##..##.\n#####..",
'R': "######.\n##...##\n##...##\n##...##\n######.\n#####..\n##.##..\n##..##.\n##...##",
'O': ".#####.\n##...##\n##...##\n##...##\n##...##\n##...##\n##...##\n##...##\n.#####.",
'U': "##...##\n##...##\n##...##\n##...##\n##...##\n##...##\n##...##\n##...##\n.#####.",
}.items()}

PIP7 = {k: bitmap(v) for k, v in {
'H': ".##.##.\n#######\n#######\n#######\n.#####.\n..###..\n...#...",
'S': "...#...\n..###..\n.#####.\n#######\n#######\n.#.#.#.\n..###..",
'C': "..###..\n..###..\n##.#.##\n#######\n##.#.##\n...#...\n..###..",
'D': "...#...\n..###..\n.#####.\n#######\n.#####.\n..###..\n...#...",
}.items()}
PIP9 = {k: bitmap(v) for k, v in {
'H': ".##...##.\n####.####\n#########\n#########\n#########\n.#######.\n..#####..\n...###...\n....#....",
'S': "....#....\n...###...\n..#####..\n.#######.\n#########\n#########\n.##.#.##.\n....#....\n...###...",
'C': "...###...\n..#####..\n...###...\n.##.#.##.\n#########\n#########\n.##.#.##.\n....#....\n...###...",
'D': "....#....\n...###...\n..#####..\n.#######.\n#########\n.#######.\n..#####..\n...###...\n....#....",
}.items()}

# Deutsche Farbzeichen mit eigenen Teilfarben
G_PIP = {
'C': ("....s....\n...sss...\n.ddddddd.\nddddddddd\n.lmmmmmm.\n.lmmmmmm.\n..mmmmm..\n...mmm...\n....m....", {'s':'#5b7f2e','d':'#6d4a22','l':'#d9a65a','m':'#b0752f'}),
'S': ("....l....\n...lmm...\n..llmmm..\n.lllmmmm.\n.lldmmmm.\nllldmmmmm\n.ll.d.mm.\n....d....\n....d....", {'l':'#6fb04a','m':'#3f8636','d':'#25592a'}),
'H': (".ll...mm.\nllmm.mmmm\nlmmmmmmmm\nmmmmmmmmm\nmmmmmmmmm\n.mmmmmmm.\n..mmmmm..\n...mmm...\n....m....", {'l':'#f2836f','m':'#cf3a33'}),
'D': ("...ddd...\n..lmmmm..\n.lmmmmmm.\n.lmmmmmm.\nddddddddd\n.mmmmmmm.\n.mmmdmmm.\n..mmdmm..\n...mmm...", {'l':'#ffe08a','m':'#e8ab2f','d':'#8a4e1c'}),
}

def put(img, bm, x, y, col, flip=False):
    px = img.load()
    rows = [r[::-1] for r in bm[::-1]] if flip else bm
    for j, r in enumerate(rows):
        for i, on in enumerate(r):
            if on and 0 <= x+i < img.width and 0 <= y+j < img.height: px[x+i, y+j] = col

def put_multi(img, spec, x, y, flip=False, scale=1):
    rows, pal = spec; rows = rows.split('\n')
    if flip: rows = [r[::-1] for r in rows[::-1]]
    px = img.load()
    for j, r in enumerate(rows):
        for i, c in enumerate(r):
            if c == '.': continue
            for a in range(scale):
                for b in range(scale):
                    X, Y = x+i*scale+a, y+j*scale+b
                    if 0 <= X < img.width and 0 <= Y < img.height: px[X, Y] = hexc(pal[c])

def big_shape(s, n):
    """Großes Farbzeichen als Maske n×n, aus Kurven gerastert."""
    ss = 8; im = Image.new('L', (n*ss, n*ss), 0); d = ImageDraw.Draw(im); u = n*ss
    def P(*pts): return [(x*u, y*u) for x, y in pts]
    def circ(cx, cy, r): d.ellipse([(cx-r)*u, (cy-r)*u, (cx+r)*u, (cy+r)*u], fill=255)
    if s == 'D': d.polygon(P((.5,.0),(.9,.5),(.5,1),(.1,.5)), fill=255)
    elif s in 'HS':
        pts = []
        for k in range(200):
            t = k/200*2*math.pi
            x = 16*math.sin(t)**3; y = 13*math.cos(t)-5*math.cos(2*t)-2*math.cos(3*t)-math.cos(4*t)
            pts.append((.5+x/34, (.5-(y+2.5)/31)))
        if s == 'S':
            pts = [(x, 0.86-y*0.88) for x, y in pts]
            d.polygon(P(*pts), fill=255); d.polygon(P((.5,.5),(.68,1),(.32,1)), fill=255)
        else: d.polygon(P(*pts), fill=255)
    else:
        circ(.5,.24,.23); circ(.24,.6,.23); circ(.76,.6,.23); circ(.5,.5,.14); d.polygon(P((.5,.45),(.68,1),(.32,1)), fill=255)
    im = im.resize((n, n), Image.BOX); p = im.load()
    return [[p[x, y] > 127 for x in range(n)] for y in range(n)]

def shaded(img, mask, x, y, main, light, dark):
    n = len(mask); px = img.load()
    on = lambda i, j: 0 <= j < n and 0 <= i < len(mask[0]) and mask[j][i]
    for j in range(n):
        for i in range(len(mask[0])):
            if not on(i, j): continue
            c = main
            if not on(i+1, j) or not on(i, j+1): c = dark
            elif not on(i-1, j-1) and on(i+1, j+1) or (not on(i-2, j-1) and on(i+2, j+1)): c = light
            px[x+i, y+j] = c

# ---------------------------------------------------------------- Hofkarten
class Half:
    """Obere Hälfte einer Hofkarte, 38×33 Pixel. Achse bei x = 19."""
    def __init__(s): s.im = Image.new('RGBA', (38, 33), (0,0,0,0)); s.d = ImageDraw.Draw(s.im)
    def r(s, x0, y0, x1, y1, c): s.d.rectangle([x0, y0, x1, y1], fill=hexc(c))
    def m(s, x0, y0, x1, y1, c): s.r(x0, y0, x1, y1, c); s.r(37-x1, y0, 37-x0, y1, c)   # gespiegelt
    def p(s, x, y, c): s.im.putpixel((x, y), hexc(c))
    def mp(s, x, y, c): s.p(x, y, c); s.p(37-x, y, c)
    def poly(s, pts, c): s.d.polygon(pts, fill=hexc(c))

INK = '#2a1a2e'; SKIN = '#f2c39a'; SKIN2 = '#d99a72'; GOLD = '#f2b542'; GOLD2 = '#c47a22'; WHITE = '#fff6e3'

def robe(h, a, a2, b, pattern):
    h.poly([(0,32),(1,25),(4,20),(12,17),(25,17),(33,20),(36,25),(37,32)], INK)
    h.poly([(1,32),(2,25),(5,21),(12,18),(25,18),(32,21),(35,25),(36,32)], a)
    h.poly([(1,32),(2,25),(5,21),(7,22),(6,32)], a2); h.poly([(36,32),(35,25),(32,21),(30,22),(31,32)], a2)
    for y in range(23, 33, 3): h.mp(9, y, GOLD)
    # Mittelbahn
    h.r(15,18,22,32,b); h.r(14,18,14,32,INK); h.r(23,18,23,32,INK)
    for y in range(20, 33):
        if pattern == 'raute':
            k = abs((y-20) % 6 - 3)
            h.mp(18-k if k < 3 else 16, y, GOLD)
        elif pattern == 'knopf':
            if y % 4 == 1: h.r(18, y, 19, y+1 if y < 32 else y, GOLD)
        elif pattern == 'zick':
            h.mp(15 + (y % 4 if y % 4 < 3 else 1), y, a2)
        elif pattern == 'strich':
            if y % 3 == 0: h.r(15, y, 22, y, GOLD)
    

def head(h, hair, beard=None, female=False, young=False):
    # Haare hinten
    if female: h.r(10,7,27,19,INK); h.r(11,7,26,19,hair)
    else: h.r(12,7,25,15,INK); h.r(13,7,24,14,hair)
    h.r(14,7,23,16,INK); h.r(15,7,22,15,SKIN); h.r(15,14,22,15,SKIN2) if not beard else None
    h.r(16,16,21,18,SKIN2)
    # Augen, Brauen, Nase, Mund
    h.p(16,10,INK); h.p(21,10,INK); h.p(16,11,INK); h.p(21,11,INK)
    if beard or not female: h.r(16,8,17,8,hair); h.r(20,8,21,8,hair)
    h.p(18,11,SKIN2); h.p(18,12,SKIN2); h.p(19,12,SKIN2)
    if female: h.r(18,14,19,14,'#c8403c'); h.p(15,12,'#eb9a84'); h.p(22,12,'#eb9a84')
    elif not beard: h.r(17,14,20,14,'#a4523f')
    if beard:
        h.r(14,13,23,17,beard); h.r(16,18,21,19,beard); h.r(18,20,19,20,beard); h.r(17,14,20,14,'#a4523f')
        h.r(16,13,21,13,beard); h.p(18,12,SKIN2)

def king(c, c2, b, hair, pattern, item):
    h = Half(); robe(h, c, c2, b, pattern)
    # Hermelinkragen
    h.r(9,18,28,21,INK); h.r(10,18,27,20,WHITE)
    for x in (11,14,23,26): h.p(x,19,INK)
    head(h, hair, beard=hair)
    # Krone
    h.r(12,4,25,7,INK); h.r(13,4,24,6,GOLD); h.r(13,6,24,6,GOLD2)
    for x in (13,18,23): h.r(x-1,0,x+2,3,INK); h.r(x,1,x+1,4,GOLD)
    h.p(16,5,'#e2503f'); h.p(21,5,'#3e8fd0'); h.r(18,5,19,5,'#62d59a')
    if item == 'schwert':
        h.r(32,2,35,24,INK); h.r(33,3,34,20,'#cfd8e6'); h.r(33,3,33,20,WHITE); h.r(30,20,37,22,INK); h.r(31,21,36,21,GOLD); h.r(33,22,34,27,GOLD2)
        h.r(31,24,36,28,INK); h.r(32,25,35,27,SKIN)
    elif item == 'zepter':
        h.r(33,8,34,28,GOLD2); h.r(31,2,36,8,INK); h.r(32,3,35,7,GOLD); h.p(33,4,WHITE); h.r(31,22,36,26,INK); h.r(32,23,35,25,SKIN)
    elif item == 'axt':
        h.r(33,2,34,29,GOLD2); h.r(28,3,33,12,INK); h.r(29,4,32,11,'#cfd8e6'); h.r(29,4,29,11,WHITE); h.r(31,22,36,26,INK); h.r(32,23,35,25,SKIN)
    elif item == 'apfel':
        h.r(29,20,36,27,INK); h.r(30,21,35,26,GOLD); h.r(30,23,35,23,GOLD2); h.p(31,22,WHITE); h.r(32,16,33,20,GOLD2); h.r(31,17,34,17,GOLD2)
        h.r(29,27,35,29,SKIN)
    return h.im

def queen(c, c2, b, hair, pattern, item):
    h = Half(); robe(h, c, c2, b, pattern); head(h, hair, female=True)
    h.r(12,18,25,19,INK); h.r(13,18,24,18,GOLD)
    h.r(18,20,19,21,'#e2503f')
    # Haarreif und kleine Krone
    h.r(14,6,23,8,hair); h.r(12,3,25,6,INK); h.r(13,4,24,5,GOLD)
    for x in (14,18,22): h.r(x-1,1,x+2,3,INK); h.p(x,2,GOLD); h.p(x+1,2,GOLD); h.p(x,3,GOLD); h.p(x+1,3,GOLD)
    h.p(18,4,WHITE); h.p(19,4,WHITE)
    h.mp(12,14,GOLD); h.mp(12,15,GOLD)   # Ohrringe
    x = 4
    h.r(1,23,6,27,INK); h.r(2,24,5,26,SKIN)
    if item == 'rose':
        h.r(3,12,4,23,'#3f8636'); h.p(2,17,'#3f8636'); h.p(5,15,'#3f8636'); h.r(0,5,7,12,INK); h.r(1,6,6,11,'#e2503f'); h.r(2,7,4,9,'#f58b74'); h.p(3,8,'#b32d2d')
    elif item == 'faecher':
        h.poly([(0,8),(3,5),(7,8),(9,12),(4,24)], INK); h.poly([(1,9),(3,6),(6,8),(8,12),(4,22)], '#3e8fd0'); h.r(3,8,3,20,WHITE); h.p(5,10,WHITE); h.p(5,13,WHITE)
    elif item == 'tulpe':
        h.r(3,12,4,23,'#3f8636'); h.r(0,5,7,12,INK); h.r(1,6,6,11,'#f2b542'); h.p(3,6,INK); h.p(4,6,INK); h.r(2,8,2,10,'#fbdc8e')
    elif item == 'karte':
        h.r(0,11,7,23,INK); h.r(1,12,6,22,WHITE); h.r(3,15,4,18,'#e2503f'); h.r(2,16,5,17,'#e2503f')
    return h.im

def jack(c, c2, b, hair, pattern, item):
    h = Half(); robe(h, c, c2, b, pattern); head(h, hair, young=True)
    h.r(12,18,25,19,INK); h.r(13,18,24,18,WHITE); h.mp(15,19,WHITE); h.mp(17,19,WHITE)
    # Barett mit Feder
    h.r(10,3,27,7,INK); h.r(11,4,26,6,c); h.r(12,2,24,3,INK); h.r(13,3,23,4,c); h.r(11,6,26,6,c2)
    h.poly([(24,5),(30,0),(33,1),(33,5),(27,7)], INK); h.poly([(25,5),(30,1),(32,2),(32,4),(27,6)], GOLD if item != 'laute' else WHITE); h.p(29,3,GOLD2); h.p(27,4,GOLD2)
    if item == 'hellebarde':
        h.r(3,1,4,30,GOLD2); h.r(0,4,7,12,INK); h.r(1,5,6,11,'#cfd8e6'); h.r(1,5,1,11,WHITE); h.r(3,0,4,5,'#cfd8e6'); h.r(1,22,6,26,INK); h.r(2,23,5,25,SKIN)
    elif item == 'blatt':
        h.r(3,14,4,24,'#3f8636'); h.poly([(3,4),(7,9),(4,15),(0,10)], INK); h.poly([(3,6),(6,9),(4,13),(1,10)], '#6fb04a'); h.r(1,22,6,26,INK); h.r(2,23,5,25,SKIN)
    elif item == 'becher':
        h.r(0,13,7,20,INK); h.r(1,14,6,18,GOLD); h.r(2,14,2,17,WHITE); h.r(3,19,4,21,GOLD2); h.r(1,21,6,26,INK); h.r(2,22,5,25,SKIN)
    elif item == 'laute':
        h.r(4,5,5,18,GOLD2); h.r(3,3,6,5,INK); h.r(1,15,8,24,INK); h.r(2,16,7,23,'#c4813f'); h.r(4,18,5,20,INK); h.r(1,24,6,28,INK); h.r(2,25,5,27,SKIN)
    return h.im

COURT = {
 'K': {'C': ('#3b4a7a','#27325a','#e2503f','#5a4636','raute','apfel'), 'S': ('#5d3f78','#432c5a','#3e8fd0','#e8dfd0','zick','schwert'),
       'H': ('#c8413a','#97292b','#f2b542','#d08a3c','strich','zepter'), 'D': ('#d98a2b','#a9611c','#3b4a7a','#8a4a2a','knopf','axt')},
 'Q': {'C': ('#3b4a7a','#27325a','#62b58a','#8a4a2a','knopf','tulpe'), 'S': ('#5d3f78','#432c5a','#e8dfd0','#2f2638','raute','faecher'),
       'H': ('#c8413a','#97292b','#3e8fd0','#f0c45c','zick','rose'), 'D': ('#d98a2b','#a9611c','#c8413a','#b5552c','strich','karte')},
 'J': {'C': ('#3b4a7a','#27325a','#f2b542','#c98a3c','strich','hellebarde'), 'S': ('#5d3f78','#432c5a','#62b58a','#5a3a2a','knopf','laute'),
       'H': ('#c8413a','#97292b','#e8dfd0','#7a4526','raute','blatt'), 'D': ('#d98a2b','#a9611c','#62b58a','#f0c45c','zick','becher')},
}
DRAW = {'K': king, 'Q': queen, 'J': jack}

PIPS = {  # Spalten x-Mitte, Zeilen y-Mitte
 '2': [(1,0),(1,4)], '3': [(1,0),(1,2),(1,4)], '4': [(0,0),(2,0),(0,4),(2,4)], '5': [(0,0),(2,0),(1,2),(0,4),(2,4)],
 '6': [(0,0),(2,0),(0,2),(2,2),(0,4),(2,4)], '7': [(0,0),(2,0),(1,1),(0,2),(2,2),(0,4),(2,4)],
 '8': [(0,0),(2,0),(1,1),(0,2),(2,2),(1,3),(0,4),(2,4)],
 '9': [(0,0),(2,0),(0,1.333),(2,1.333),(1,2),(0,2.667),(2,2.667),(0,4),(2,4)],
 'T': [(0,0),(2,0),(1,.667),(0,1.333),(2,1.333),(0,2.667),(2,2.667),(1,3.333),(0,4),(2,4)],
}

def base(paper='#fbf3df', edge='#2a1a2e', shade='#e6d6b4'):
    im = Image.new('RGBA', (W, H), (0,0,0,0)); d = ImageDraw.Draw(im)
    d.rectangle([2,0,W-3,H-1], fill=hexc(edge)); d.rectangle([0,2,W-1,H-3], fill=hexc(edge)); d.rectangle([1,1,W-2,H-2], fill=hexc(edge))
    d.rectangle([2,1,W-3,H-2], fill=hexc(paper)); d.rectangle([1,2,W-2,H-3], fill=hexc(paper))
    d.line([(2,H-2),(W-3,H-2)], fill=hexc(shade)); d.line([(W-2,2),(W-2,H-3)], fill=hexc(shade))
    return im

def thick(g):
    """Kräftige Eckzeichen: drei Zeilen doppeln, Mitte strecken, Striche um einen Pixel verbreitern."""
    w = max(len(r) for r in g); rows = []
    for j, r in enumerate(g):
        r = list(r) + [False]*(w-len(r))
        if w == 7: r = r[:4] + [r[3]] + r[4:]
        r = r + [False]; r = [r[i] or (i > 0 and r[i-1] and (w == 7 or i > 2)) for i in range(len(r))]
        rows.append(r)
        if j in (2, 4, 6): rows.append(list(r))
    return rows

def index(im, glyph, suit_draw, col):
    g = thick(GLYPH[glyph]); w = len(g[0]); x = 3 if w <= 9 else 2
    put(im, g, x, 4, col); suit_draw(im, 3, 18, False)
    put(im, g, W-x-w, H-4-12, col, True); suit_draw(im, W-3-9, H-18-9, True)

def rot(im): return im.transpose(Image.ROTATE_180)

COL = {'C': ('#2f2a4a','#5d5790','#1b1730'), 'S': ('#2f2a4a','#5d5790','#1b1730'), 'H': ('#d33f38','#f47f6b','#9c2329'), 'D': ('#d33f38','#f47f6b','#9c2329')}
COL4 = {'C': ('#1f7a46','#4fae74','#12522d'), 'S': ('#24203c','#5d5790','#120f22'), 'H': ('#d0302f','#f47f6b','#8f1c22'), 'D': ('#1f69c4','#64a3ee','#124686')}

def court(im, half, paper, panel):
    """Bildkarte im Rahmen: halbe Figur oben und gedreht unten, die Ecken bleiben frei."""
    d = ImageDraw.Draw(im); d.rectangle([10,8,49,75], fill=hexc(INK)); d.rectangle([11,9,48,74], fill=hexc(panel))
    im.alpha_composite(half, (11, 9)); im.alpha_composite(rot(half), (11, 42))
    d.rectangle([11,41,48,42], fill=hexc(INK)); d.line([(11,41),(48,41)], fill=hexc(GOLD)); d.line([(11,42),(48,42)], fill=hexc(GOLD2))
    d.rectangle([2,3,13,28], fill=hexc(paper)); d.rectangle([46,55,57,80], fill=hexc(paper))
    d.line([(14,8),(14,29)], fill=hexc(INK)); d.line([(10,29),(14,29)], fill=hexc(INK)); d.line([(45,54),(45,75)], fill=hexc(INK)); d.line([(45,54),(49,54)], fill=hexc(INK))

def french(letters, big=False, colors=COL, paper='#fbf3df', shade='#e6d6b4', panel='#f6e2b6'):
    cards = {}
    for s in SUITS:
        main, light, dark = [hexc(c) for c in colors[s]]
        small = lambda im, x, y, f, s=s, main=main: put(im, PIP9[s], x, y, main, f)
        for r in RANKS:
            im = base('#ffffff' if big else paper, shade='#d8d3c8' if big else shade)
            glyph = letters.get(r, r)
            if big:
                # Hoch und schmal, damit das Zeichen auch im engen Fächer ganz zu sehen ist
                g = GLYPH[glyph]; w = max(len(x) for x in g); px = im.load(); sc = 3; sx = 2
                x0 = 3
                for j, row in enumerate(g):
                    for i, on in enumerate(row):
                        if on:
                            for a in range(sx):
                                for b in range(sc): px[x0+i*sx+a, 5+j*sc+b] = main
                m = big_shape(s, 31); shaded(im, m, 25, 47, main, light, dark)
                put(im, PIP9[s], 5, 35, main)
            else:
                index(im, glyph, small, main)
                if r in PIPS:
                    for cx, cy in PIPS[r]:
                        x = [16, 26, 36][int(cx)]; y = 10 + round(cy*13.75)
                        flip = cy > 2 and s != 'D'
                        put(im, PIP9[s], x, y, dark if False else main, flip)
                        hl = PIP9[s]
                        px = im.load()
                        if not flip:
                            for j in range(2, 5):
                                for i in range(1, 3):
                                    if hl[j][i] and (i + j) == 4: px[x+i, y+j] = light
                elif r == 'A':
                    shaded(im, big_shape(s, 27), 17, 28, main, light, dark)
                else:
                    court(im, DRAW[r](*COURT[r][s]), paper, panel); index(im, glyph, small, main)
            cards[s+r] = im
    for k, c in (('X1', '#d33f38'), ('X2', '#2f2a4a')):
        im = base('#ffffff' if big else paper); h = Half()
        robe(h, c, INK, GOLD, 'raute'); head(h, '#f0c45c', young=True)
        h.poly([(11,8),(3,3),(2,8),(13,3)], INK); h.poly([(26,8),(34,3),(35,8),(24,3)], INK)
        h.poly([(12,7),(4,4),(3,7),(14,3)], c); h.poly([(25,7),(33,4),(34,7),(23,3)], '#62b58a'); h.r(12,4,25,7,INK); h.r(13,4,18,6,c); h.r(19,4,24,6,'#62b58a')
        h.r(1,7,4,10,GOLD); h.r(33,7,36,10,GOLD)
        im.alpha_composite(h.im, (11, 9)); im.alpha_composite(rot(h.im), (11, 42))
        for y, t in enumerate('JOKER'):
            pass
        star = bitmap("...#...\n...#...\n#######\n.#####.\n..###..\n.##.##.\n##...##"); put(im, star, 3, 5, hexc(c)); put(im, star, W-10, H-12, hexc(c), True)
        cards[k] = im
    return cards

def german():
    cards = {}; letters = {'J': 'U', 'Q': 'O'}
    COLG = {'C': '#6d4a22', 'S': '#2f6f30', 'H': '#c8332f', 'D': '#b26a14'}
    for s in SUITS:
        main = hexc(COLG[s]); spec = G_PIP[s]
        small = lambda im, x, y, f, spec=spec: put_multi(im, spec, x, y, f)
        for r in RANKS:
            im = base('#f8ecd0'); glyph = letters.get(r, r)
            if r in PIPS:
                for cx, cy in PIPS[r]: put_multi(im, spec, [16,26,36][int(cx)], 10+round(cy*13.75), cy > 2 and s != 'D')
            elif r == 'A':
                put_multi(im, spec, 21, 24, scale=2); put_multi(im, spec, 21, 43, True, 2)
                d = ImageDraw.Draw(im); d.rectangle([14,41,45,43], fill=hexc(INK)); d.rectangle([15,42,44,42], fill=hexc(GOLD))
            else:
                half = DRAW[r](*COURT[r][s]); d = ImageDraw.Draw(im)
                im.alpha_composite(half, (11, 9)); im.alpha_composite(rot(half), (11, 42))
                d.rectangle([11,41,48,42], fill=hexc(INK)); d.line([(12,41),(47,41)], fill=hexc(GOLD))
                X, Y = {'K': (15,8), 'Q': (37,8), 'J': (38,29)}[r]; put_multi(im, spec, X, Y); put_multi(im, spec, W-X-9, H-Y-9, True)
            index(im, glyph, small, main); cards[s+r] = im
    for k in ('X1','X2'): cards[k] = french({})[k]
    return cards

def back(kind):
    a = {'kammer': ('#b8392f','#8c2428',GOLD), 'deutsch': ('#2c6b52','#1d4a3b',GOLD), 'gross': ('#2b4c86','#1c3563','#e8dfd0')}[kind]
    im = base('#fbf3df'); d = ImageDraw.Draw(im); d.rectangle([3,3,W-4,H-4], fill=hexc(a[1])); px = im.load()
    for y in range(4, H-4):
        for x in range(4, W-4):
            u, v = (x-30) , (y-42)
            k = (abs(u)+abs(v)) % 12
            px[x, y] = hexc(a[0] if k < 7 else a[1])
            if k == 3 and (abs(u)-abs(v)) % 12 == 3: px[x, y] = hexc(a[2])
    d.rectangle([4,4,W-5,H-5], outline=hexc(a[2]))
    # Schlüsselloch im Medaillon
    d.ellipse([18,28,41,55], fill=hexc(INK)); d.ellipse([19,29,40,54], fill=hexc(a[2])); d.ellipse([21,31,38,52], fill=hexc(a[1]))
    d.ellipse([26,35,33,42], fill=hexc(a[2])); d.polygon([(29,40),(30,40),(33,49),(26,49)], fill=hexc(a[2]))
    return im

def palette(sheet):
    """Mit höchstens 256 Farben bleibt jede genau erhalten, sonst wird gerundet."""
    colors = sheet.getcolors(256)
    if not colors: return sheet.quantize(256, method=Image.Quantize.FASTOCTREE)
    pal = sorted((c for _, c in colors), key=lambda c: c[3]); at = {c: i for i, c in enumerate(pal)}
    im = Image.new('P', sheet.size); im.putdata([at[c] for c in sheet.getdata()]); im.putpalette([v for c in pal for v in c[:3]])
    im.info['transparency'] = bytes(c[3] for c in pal); return im

def write(folder, manifest, cards, bk, where='packs/cards', order=None, cols=13, exact=False):
    """order und cols: andere Blätter als die üblichen 52 und zwei Joker. exact: Farben nicht runden."""
    out = os.path.join(ROOT, where, folder); os.makedirs(out, exist_ok=True)
    order = order or [s+r for s in SUITS for r in RANKS] + ['X1','X2']; rows = math.ceil(len(order)/cols)
    sheet = Image.new('RGBA', (cols*W, rows*H), (0,0,0,0))
    for i, k in enumerate(order): sheet.paste(cards[k], ((i % cols)*W, (i//cols)*H))
    (palette(sheet) if exact else sheet.quantize(128, method=Image.Quantize.FASTOCTREE)).save(os.path.join(out, 'karten.png')); bk.save(os.path.join(out, 'back.png'))
    m = {'format': 'kartenkammer/paket@1', 'kind': 'cards', 'id': folder, 'version': '1.0.0', **manifest, 'author': 'semock001', 'license': 'CC0-1.0',
         'size': {'w': W, 'h': H}, 'pixelated': True, 'back': 'back.png', 'sheet': {'image': 'karten.png', 'columns': cols, 'order': order}}
    json.dump(m, open(os.path.join(out, 'paket.json'), 'w'), ensure_ascii=False, indent=2)
    return sheet

if __name__ == '__main__':
    de = {'J': 'B', 'Q': 'D'}
    s1 = write('kammerblatt', {'name': {'de': 'Kammerblatt (B D K)', 'en': 'Chamber deck (B D K)'}, 'language': 'de', 'letters': {'J': 'B', 'Q': 'D', 'K': 'K'}}, french(de), back('kammer'))
    write('kammerblatt-int', {'name': {'de': 'Kammerblatt international (J Q K)', 'en': 'Chamber deck (J Q K)'}, 'language': 'en', 'letters': {'J': 'J', 'Q': 'Q', 'K': 'K'}}, french({}), back('kammer'))
    s3 = write('deutsches-blatt', {'name': {'de': 'Deutsches Blatt', 'en': 'German deck'}, 'letters': {'J': 'U', 'Q': 'O', 'K': 'K'}, 'names': {'C': {'de':'Eichel','en':'Acorns'}, 'S': {'de':'Grün','en':'Leaves'}, 'H': {'de':'Rot','en':'Hearts'}, 'D': {'de':'Schellen','en':'Bells'}, 'J': {'de':'Unter','en':'Unter'}, 'Q': {'de':'Ober','en':'Ober'}}}, german(), back('deutsch'))
    s4 = write('grossdruck', {'name': {'de': 'Großdruck, vier Farben (B D K)', 'en': 'Large print, four colours (B D K)'}, 'language': 'de', 'large': True, 'colors': {'C': '#1f7a46', 'S': '#24203c', 'H': '#d0302f', 'D': '#1f69c4'}, 'letters': {'J': 'B', 'Q': 'D', 'K': 'K'}}, french(de, True, COL4), back('gross'))
    write('grossdruck-int', {'name': {'de': 'Großdruck international (J Q K)', 'en': 'Large print, four colours (J Q K)'}, 'language': 'en', 'large': True, 'colors': {'C': '#1f7a46', 'S': '#24203c', 'H': '#d0302f', 'D': '#1f69c4'}, 'letters': {'J': 'J', 'Q': 'Q', 'K': 'K'}}, french({}, True, COL4), back('gross'))
    NIGHT = {'C': ('#7fd6b0','#c5f5de','#3f9a78'), 'S': ('#c9c2f0','#ffffff','#8a80c0'), 'H': ('#ff7f6e','#ffc0b0','#c04a44'), 'D': ('#ffc45c','#ffe9b0','#c4852c')}
    write('kartenset-schlicht', {'name': {'de': 'Nachtblatt', 'en': 'Night deck'}}, french(de, colors=NIGHT, paper='#2a2140', shade='#1c1530', panel='#3d3159'), back('gross'), 'examples')
    prev = Image.new('RGBA', (780, 420*2+84), hexc('#17564c')); prev.alpha_composite(s1, (0, 0)); prev.alpha_composite(s3.crop((0,0,780,336)), (0, 420)); prev.alpha_composite(s4.crop((0,0,780,84)), (0, 756)); 
    for i, k in enumerate(('kammer','deutsch','gross')): prev.alpha_composite(back(k), (400+i*70, 336))
    prev.crop((300,0,780,756)).resize((1440, 2268), Image.NEAREST).save('/tmp/karten.png')
