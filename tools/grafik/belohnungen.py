#!/usr/bin/env python3
"""Zeichnet Siegel für Erfolge und die Belohnungen: Regalgegenstände, Avatare, Kartenrücken."""
import math, os
from PIL import Image, ImageDraw
from karten import hexc, INK, GOLD, GOLD2, WHITE, W, H, base, bitmap, put
from kleinkram import S
from figuren import P
ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'assets')

# --- Siegel ---------------------------------------------------------------
STAR = bitmap("......#......\n......#......\n.....###.....\n.....###.....\n#############\n.###########.\n..#########..\n...#######...\n...#######...\n..#########..\n..####.####..\n.###.....###.\n.#.........#.")
SUN = bitmap("......#......\n..#...#...#..\n...#.....#...\n.....###.....\n....#####....\n...#######...\n##.#######.##\n...#######...\n....#####....\n.....###.....\n...#.....#...\n..#...#...#..\n......#......")
BOOK = bitmap(".####.....####.\n#######.#######\n#######.#######\n#.....#.#.....#\n#######.#######\n#....##.##....#\n#######.#######\n#.....#.#.....#\n#######.#######\n.######.######.\n.....##.##.....\n.......#.......")
PIP3 = bitmap("###\n###\n###")
STAR_S = bitmap("...#...\n..###..\n#######\n.#####.\n.#####.\n.##.##.")
SUN_S = bitmap("#..#..#\n.......\n..###..\n#.###.#\n..###..\n.......\n#..#..#")
WAX = {  # Grund, Licht, Schatten, Vertiefung, Zeichen
    'bronze': ('#c0703a', '#eba36a', '#7f4220', '#8f4c26', '#ffd2a0'),
    'silber': ('#aab4c6', '#eef3fb', '#6a7690', '#76829c', '#ffffff'),
    'gold': ('#f2b542', '#ffeaa6', '#b06a1c', '#bf7a22', '#fff3b8'),
    'rot': ('#c8332f', '#f07a62', '#7d1f27', '#8f2429', '#ffd37a'),
    'blau': ('#3a78c0', '#86bdf0', '#20477f', '#275493', '#ffe08a'),
    'stern': ('#f2b542', '#ffeaa6', '#b06a1c', '#fff3b8', '#a3262a'),   # beide Tagesaufgaben geschafft
    'gruen': ('#2f8a5c', '#79cf9b', '#1a5439', '#206144', '#ffe9a8'),
    'zusatz': ('#7d4fb8', '#c6a2f2', '#472a78', '#56338a', '#ffd95e'),   # Zusatzaufgabe des Tages
}
def blob(n, r, lobes):
    """Unregelmäßiger Wachsrand: Menge der Bildpunkte innerhalb eines gebeulten Kreises."""
    c = (n - 1) / 2; out = set()
    for y in range(n):
        for x in range(n):
            a = math.atan2(y - c, x - c)
            if math.hypot(x - c, y - c) <= r + sum(k * math.sin(m * a + p) for k, m, p in lobes): out.add((x, y))
    return out
def inner(px, k=1): return {(x, y) for x, y in px if all((x + a, y + b) in px for a, b in ((k, 0), (-k, 0), (0, k), (0, -k)))}
def disc(n, r): c = (n - 1) / 2; return {(x, y) for y in range(n) for x in range(n) if math.hypot(x - c, y - c) <= r}

def seal(name, phase):
    n = 32; col, light, dark, deep, sign = WAX[name]; im = Image.new('RGBA', (n, n), (0, 0, 0, 0)); px = im.load()
    out = blob(n, 14.3, [(.75, 5, phase), (.6, 8, phase * 2.1), (.45, 3, phase * .7)]); wax = inner(out); mid = disc(n, 10.4); rim = disc(n, 11.4)
    for p in out: px[p] = hexc(INK)
    for x, y in wax:
        px[x, y] = hexc(col)
        if (x - 1, y - 1) not in wax or (x, y - 1) not in wax: px[x, y] = hexc(light)
        elif (x + 1, y + 1) not in wax or (x, y + 1) not in wax: px[x, y] = hexc(dark)
    for x, y in rim - mid: px[x, y] = hexc(dark if x + y < n - 1 else light)
    for x, y in mid: px[x, y] = hexc(col)
    def stamp(bm, x, y): put(im, bm, x + 1, y + 1, hexc(deep)); put(im, bm, x, y, hexc(sign))
    if name == 'bronze': stamp(GEM3, 11, 11)
    elif name == 'silber': stamp(GEM2, 8, 8); stamp(GEM2, 16, 16)
    elif name == 'gold': stamp(GEM2, 12, 7); stamp(GEM2, 8, 15); stamp(GEM2, 16, 15)
    elif name in ('rot', 'stern'): stamp(STAR, 9, 9)
    elif name == 'zusatz': stamp(PLUS, 9, 9)
    elif name == 'blau': stamp(SUN, 9, 9)
    else: stamp(BOOK, 8, 10)
    return im
PLUS = bitmap(".....###.....\n.....###.....\n.....###.....\n.....###.....\n.....###.....\n#############\n#############\n#############\n.....###.....\n.....###.....\n.....###.....\n.....###.....\n.....###.....")
PLUS_S = bitmap("..##..\n..##..\n######\n######\n..##..\n..##..")
GEM3 = bitmap("....#....\n...###...\n..#####..\n.#######.\n#########\n.#######.\n..#####..\n...###...\n....#....")
GEM2 = bitmap("...#...\n..###..\n.#####.\n#######\n.#####.\n..###..\n...#...")

def empty():
    n = 32; im = Image.new('RGBA', (n, n), (0, 0, 0, 0)); px = im.load(); out = blob(n, 14.3, [(.75, 5, 1.1), (.6, 8, 2.3), (.45, 3, .8)]); wax = inner(out); rim = disc(n, 11.4); mid = disc(n, 10.4)
    for p in out: px[p] = hexc('#756599')
    for p in wax: px[p] = hexc('#2b1f3e')
    for x, y in rim - mid: px[x, y] = hexc('#1a1226' if x + y < n - 1 else '#4a3b66')
    for x, y in mid: px[x, y] = hexc('#241935')
    return im

def small(name, phase):
    n = 16; col, light, dark, deep, sign = WAX[name]; im = Image.new('RGBA', (n, n), (0, 0, 0, 0)); px = im.load(); out = blob(n, 7.6, [(.4, 5, phase), (.25, 3, phase)]); wax = inner(out)
    for p in out: px[p] = hexc(INK)
    for x, y in wax:
        px[x, y] = hexc(col)
        if (x, y - 1) not in wax or ((x - 1, y) not in wax and y < 9): px[x, y] = hexc(light)
        elif (x, y + 1) not in wax or ((x + 1, y) not in wax and y > 6): px[x, y] = hexc(dark)
    ink = INK if name in ('bronze', 'silber', 'gold') else sign
    def stamp(bm, x, y): put(im, bm, x, y, hexc(ink))
    if name == 'bronze': stamp(bitmap(".##.\n####\n####\n.##."), 6, 6)
    elif name == 'silber': stamp(PIP3, 4, 4); stamp(PIP3, 9, 9)
    elif name == 'gold': [stamp(bitmap('##\n##'), x, y) for x, y in ((7, 4), (4, 9), (10, 9))]
    elif name in ('rot', 'stern'): stamp(STAR_S, 4, 5)
    elif name == 'zusatz': stamp(PLUS_S, 5, 5)
    else: stamp(SUN_S, 4, 4)
    return im

# --- Gegenstände fürs Regal ------------------------------------------------
def outline(im, col=INK):
    """Ein Bildpunkt Umriss um alles Gezeichnete, danach auf den Inhalt beschnitten (steht unten auf)."""
    im = im.copy(); px = im.load(); w, h = im.size; full = {(x, y) for y in range(h) for x in range(w) if px[x, y][3]}
    for x, y in full:
        for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            if (x + a, y + b) not in full and 0 <= x + a < w and 0 <= y + b < h: px[x + a, y + b] = hexc(col)
    return im.crop(im.getbbox())

def teekanne():
    q = S(48, 40); T = '#3f8f9a'; L = '#7cc7c9'; D = '#28636f'
    q.p([(12, 24), (4, 14), (2, 14), (2, 16), (10, 32)], T); q.r(1, 13, 5, 14, L); q.p([(5, 17), (12, 26), (12, 22)], L)
    q.d.arc([30, 14, 45, 31], 250, 110, fill=hexc(D), width=3); q.d.arc([31, 15, 44, 30], 260, 350, fill=hexc(T), width=2)
    q.e(9, 13, 36, 37, T); q.e(9, 16, 36, 37, D); q.e(9, 13, 34, 35, T); q.r(14, 36, 31, 38, D); q.r(15, 36, 30, 36, T); q.e(12, 17, 17, 24, L); q.r(13, 17, 15, 18, WHITE)
    q.e(14, 9, 31, 17, D); q.e(14, 8, 31, 15, T); q.r(17, 9, 23, 9, L); q.r(20, 5, 25, 8, GOLD); q.r(24, 5, 25, 8, GOLD2)
    for x in range(11, 35, 6): q.r(x, 27, x + 2, 28, WHITE); q.r(x + 1, 26, x + 1, 29, WHITE)
    return outline(q.im)
def buddelschiff():
    q = S(48, 34); G = '#9fd0dc'; G2 = '#d8f1f5'; G3 = '#6fa6b8'
    q.r(9, 27, 13, 32, GOLD2); q.r(30, 27, 34, 32, GOLD2); q.r(6, 30, 37, 32, '#8a4e1c'); q.r(6, 30, 37, 30, GOLD2)
    q.e(1, 5, 14, 28, G); q.r(7, 5, 32, 28, G); q.e(26, 5, 38, 28, G); q.r(34, 12, 41, 21, G); q.r(41, 11, 42, 22, G3); q.r(43, 13, 46, 20, '#c98d52'); q.r(43, 18, 46, 20, '#94602f')
    q.r(6, 22, 33, 27, '#2b6ea8'); q.r(4, 21, 35, 23, '#3e8fd0'); q.r(8, 27, 30, 28, '#24598a')
    for x in (6, 14, 28): q.r(x, 21, x + 2, 21, WHITE)
    q.p([(11, 18), (28, 18), (25, 23), (14, 23)], '#8a4e1c'); q.r(11, 18, 28, 18, GOLD2); q.r(16, 8, 16, 18, INK); q.r(22, 9, 22, 18, INK); q.p([(15, 9), (15, 16), (10, 16)], WHITE); q.r(17, 9, 20, 16, WHITE); q.r(20, 10, 20, 16, '#d9c9a4'); q.r(23, 10, 25, 16, WHITE); q.r(25, 11, 26, 16, '#d9c9a4'); q.r(17, 7, 19, 8, '#e2503f')
    q.r(7, 7, 13, 7, G2); q.r(24, 7, 31, 7, G2); q.r(4, 11, 4, 18, G2); q.r(35, 13, 40, 13, G2)
    return outline(q.im)
def spieluhr():
    q = S(46, 40); B = '#8a4636'; B2 = '#6a3028'; B3 = '#b46a4c'
    q.p([(6, 21), (33, 21), (36, 6), (9, 6)], B2); q.p([(9, 19), (31, 19), (33, 8), (11, 8)], '#c8486a'); q.p([(9, 19), (12, 19), (14, 8), (11, 8)], '#9c3150')
    q.r(4, 22, 35, 37, B); q.r(4, 22, 35, 23, B3); q.r(4, 34, 35, 37, B2); q.r(6, 38, 9, 38, B2); q.r(30, 38, 33, 38, B2); q.r(9, 26, 30, 32, INK); q.r(10, 27, 29, 31, GOLD); q.r(10, 30, 29, 31, GOLD2)
    for x, y in ((12, 28), (16, 30), (19, 27), (23, 29), (27, 28), (14, 31), (25, 31)): q.r(x, y, x, y, INK)
    q.r(20, 18, 20, 21, GOLD); q.e(15, 10, 24, 18, '#5fa8d8'); q.r(16, 15, 23, 17, '#3e7fb4'); q.e(21, 6, 27, 12, '#5fa8d8'); q.p([(27, 8), (30, 9), (27, 10)], GOLD); q.r(24, 8, 24, 8, INK); q.p([(16, 13), (10, 10), (15, 16)], '#3e7fb4'); q.r(18, 13, 20, 14, WHITE)
    q.r(36, 28, 40, 29, GOLD2); q.r(40, 23, 41, 29, GOLD2); q.r(39, 20, 43, 23, '#c8332f')
    return outline(q.im)
def grammophon():
    q = S(48, 46); q.p([(15, 30), (18, 30), (25, 18), (22, 15)], GOLD2); q.p([(22, 17), (25, 20), (43, 22), (45, 14), (40, 4), (30, 1)], GOLD); q.p([(25, 20), (43, 22), (45, 16), (30, 16)], GOLD2)
    q.p([(29, 1), (36, 2), (45, 11), (46, 18), (42, 23), (35, 18), (30, 10)], '#7a3a1a'); q.p([(31, 3), (36, 4), (43, 12), (44, 18), (41, 20), (36, 16), (32, 9)], '#ffdf8a'); q.p([(33, 6), (37, 8), (41, 14), (40, 17), (36, 14)], '#a55a1c')
    q.r(12, 28, 19, 31, GOLD); q.r(12, 31, 14, 34, '#c3cad8'); q.e(8, 32, 31, 36, INK); q.r(9, 33, 30, 34, '#43385a'); q.r(17, 33, 22, 34, '#e2503f')
    q.r(4, 36, 35, 41, '#9a5530'); q.r(4, 36, 35, 36, '#c98050'); q.r(4, 40, 35, 41, '#6e3820'); q.r(8, 38, 12, 39, GOLD); q.r(27, 38, 31, 39, GOLD); q.r(2, 41, 37, 42, '#8a4a28'); q.r(18, 37, 21, 40, GOLD); q.r(36, 38, 39, 39, GOLD2); q.r(39, 35, 40, 39, GOLD2)
    return outline(q.im)
def fernrohr():
    q = S(50, 46); K = '#8a4e1c'; K2 = '#623312'
    q.p([(22, 24), (25, 24), (13, 42), (10, 42)], K); q.p([(26, 24), (29, 24), (41, 42), (38, 42)], K2); q.r(24, 24, 27, 42, K); q.r(27, 26, 27, 42, K2); q.r(18, 35, 34, 36, GOLD2)
    q.r(23, 20, 28, 25, GOLD2)
    a = math.radians(-23); u = (math.cos(a), math.sin(a)); v = (-u[1], u[0]); c = (25, 17)
    def tube(s, e, r, col, lo, hi):
        pt = lambda t, o: (round(c[0] + u[0] * t + v[0] * o), round(c[1] + u[1] * t + v[1] * o))
        q.p([pt(s, -r), pt(e, -r), pt(e, r), pt(s, r)], col); q.p([pt(s, r * .25), pt(e, r * .25), pt(e, r), pt(s, r)], lo); q.d.line([pt(s, -r + 1), pt(e, -r + 1)], fill=hexc(hi))
    tube(-22, -10, 2.6, GOLD, GOLD2, '#ffe9a8'); tube(-11, 4, 4.2, '#a83a34', '#7a2226', '#dc6a56'); tube(3, 19, 6, GOLD, GOLD2, '#ffe9a8'); tube(18, 21, 7, '#7a4a1e', '#54300f', '#a86a34'); tube(-24, -20, 3.4, '#7a4a1e', '#54300f', '#a86a34'); tube(3, 4.6, 6, '#7a4a1e', '#54300f', '#a86a34')
    return outline(q.im)
def helm():
    q = S(36, 46); M = '#aab4c6'; L = '#e6edf7'; D = '#6a7690'; D2 = '#4b556e'
    q.p([(17, 9), (13, 4), (15, 1), (22, 0), (30, 3), (34, 10), (34, 20), (31, 24), (30, 15), (26, 9)], '#c8332f'); q.p([(17, 9), (22, 3), (28, 5), (32, 12), (33, 20), (31, 23), (30, 15), (26, 9)], '#8f2429'); q.p([(17, 4), (22, 2), (26, 3), (22, 4), (18, 7)], '#ee6a55')
    q.e(5, 7, 28, 30, M); q.r(5, 18, 28, 36, M); q.r(22, 12, 28, 36, D); q.r(20, 9, 23, 36, '#8c97ad'); q.e(8, 10, 14, 18, L); q.r(8, 14, 9, 33, L)
    q.p([(4, 19), (14, 17), (17, 19), (17, 24), (4, 24)], INK); q.r(4, 18, 24, 18, GOLD); q.r(4, 25, 24, 25, GOLD); q.r(6, 21, 15, 22, '#14101c')
    for y in (28, 31): 
        for x in (6, 9, 12): q.r(x, y, x + 1, y + 1, D2)
    q.r(22, 20, 25, 23, GOLD); q.r(23, 21, 24, 22, GOLD2); q.r(3, 36, 30, 38, D); q.r(3, 36, 30, 36, L); q.r(1, 39, 32, 42, '#8a4e1c'); q.r(1, 39, 32, 39, GOLD2)
    return outline(q.im)
def pokal():
    q = S(40, 44); q.d.arc([1, 5, 14, 20], 70, 290, fill=hexc(GOLD2), width=3); q.d.arc([25, 5, 38, 20], 250, 110, fill=hexc(GOLD2), width=3); q.d.arc([2, 6, 13, 19], 90, 270, fill=hexc(GOLD), width=1)
    q.p([(8, 3), (31, 3), (29, 16), (23, 24), (16, 24), (10, 16)], GOLD); q.p([(24, 3), (31, 3), (29, 16), (23, 24), (20, 24), (23, 16)], GOLD2); q.r(7, 2, 32, 4, '#ffe08a'); q.r(25, 2, 32, 4, GOLD); q.r(11, 7, 12, 15, '#fff3b8'); q.r(12, 16, 13, 18, '#ffe08a')
    q.p([(19, 7), (20, 7), (24, 12), (20, 17), (19, 17), (15, 12)], '#c8332f'); q.p([(19, 8), (17, 11), (19, 11)], '#f07a62')
    q.r(18, 24, 21, 32, GOLD); q.r(20, 24, 21, 32, GOLD2); q.r(16, 27, 23, 28, '#ffe08a'); q.r(13, 32, 26, 34, GOLD); q.r(21, 32, 26, 34, GOLD2); q.r(10, 35, 29, 42, '#5a3024'); q.r(10, 35, 29, 36, '#8a4e3a'); q.r(15, 38, 24, 40, GOLD)
    return outline(q.im)

def schneekugel():
    q = S(42, 46); G = '#8fc3dc'; G2 = '#def3fa'; N = '#2b5f94'
    q.p([(6, 35), (35, 35), (38, 43), (3, 43)], '#7a3a22'); q.p([(8, 35), (15, 35), (12, 43), (3, 43)], '#a55a34'); q.r(3, 42, 38, 43, '#54240f'); q.r(12, 38, 29, 40, GOLD); q.r(12, 40, 29, 40, GOLD2)
    q.e(3, 2, 38, 37, G); q.e(5, 4, 36, 35, N); q.e(8, 5, 33, 26, '#3c78b4'); q.r(9, 33, 32, 35, '#7a3a22')
    q.p([(6, 26), (14, 23), (26, 24), (35, 26), (32, 32), (26, 35), (15, 35), (9, 32)], WHITE); q.p([(9, 31), (32, 31), (27, 35), (14, 35)], '#c9dcec')
    q.r(15, 18, 25, 27, '#a8442e'); q.r(22, 18, 25, 27, '#7d2c20'); q.p([(13, 18), (20, 11), (27, 18)], WHITE); q.p([(14, 19), (20, 13), (26, 19)], '#e9f3fa'); q.r(23, 10, 24, 14, '#5a3024'); q.r(17, 22, 19, 27, '#4a2416'); q.r(21, 21, 23, 23, GOLD)
    q.p([(9, 26), (12, 15), (15, 26)], '#2f8a5c'); q.p([(10, 20), (12, 15), (14, 20)], '#58b983'); q.r(12, 26, 12, 27, '#5a3024'); q.p([(26, 27), (29, 17), (32, 27)], '#2f8a5c'); q.p([(28, 21), (29, 17), (30, 21)], '#58b983')
    for x, y in ((10, 10), (15, 7), (21, 7), (27, 9), (31, 13), (8, 15), (18, 10), (30, 20), (24, 6), (33, 18), (12, 12), (28, 14)): q.r(x, y, x, y, WHITE)
    q.r(8, 9, 9, 14, G2); q.r(10, 7, 12, 8, G2); q.r(33, 24, 33, 27, G)
    return outline(q.im)
def schatztruhe():
    q = S(50, 44); K = '#8a4e2a'; K2 = '#623318'; K3 = '#b8703c'
    q.p([(5, 20), (8, 6), (41, 6), (44, 20)], K2); q.p([(8, 18), (10, 9), (39, 9), (41, 18)], '#3a1a10'); q.p([(6, 8), (9, 3), (40, 3), (43, 8)], K); q.r(9, 3, 40, 4, K3)
    for x in (11, 36): q.p([(x, 3), (x + 3, 3), (x + 3, 9), (x, 9)], GOLD); q.r(x + 2, 3, x + 3, 9, GOLD2)
    q.p([(8, 22), (11, 17), (17, 14), (23, 16), (28, 12), (35, 15), (41, 19), (41, 23), (8, 23)], GOLD)
    for x, y in ((12, 18), (17, 16), (23, 18), (29, 15), (34, 18), (15, 20), (27, 20), (38, 20), (20, 21)): q.e(x - 2, y - 1, x + 2, y + 1, '#ffe08a'); q.r(x - 1, y + 1, x + 2, y + 1, GOLD2)
    q.p([(20, 13), (22, 10), (25, 10), (27, 13), (23, 17)], '#d8402f'); q.r(22, 11, 23, 11, '#ff9a86'); q.p([(31, 14), (33, 11), (35, 14), (33, 17)], '#3aa0d8'); q.r(33, 12, 33, 13, '#a8e2ff')
    q.r(4, 23, 45, 41, K); q.r(4, 23, 45, 24, K3); q.r(4, 29, 45, 29, K2); q.r(4, 35, 45, 35, K2); q.r(4, 39, 45, 41, K2)
    for x in (9, 36): q.r(x, 23, x + 4, 41, GOLD); q.r(x + 3, 23, x + 4, 41, GOLD2); q.r(x + 1, 26, x + 1, 26, '#fff3b8'); q.r(x + 1, 38, x + 1, 38, '#fff3b8')
    q.r(20, 23, 29, 32, GOLD); q.r(28, 23, 29, 32, GOLD2); q.r(20, 31, 29, 32, GOLD2); q.r(24, 26, 25, 27, INK); q.r(24, 28, 25, 30, INK)
    return outline(q.im)
def krone():
    q = S(46, 46); R = '#a3262a'; R2 = '#6f1720'; R3 = '#d8564a'
    q.e(2, 31, 43, 43, R); q.e(2, 36, 43, 43, R2); q.e(4, 31, 41, 40, R); q.r(8, 32, 26, 32, R3); q.p([(2, 36), (0, 42), (5, 41)], GOLD); q.p([(43, 36), (45, 42), (40, 41)], GOLD)
    q.p([(7, 14), (12, 22), (16, 8), (20, 20), (23, 4), (26, 20), (30, 8), (34, 22), (39, 14), (36, 34), (10, 34)], GOLD); q.p([(23, 4), (26, 20), (30, 8), (34, 22), (39, 14), (36, 34), (27, 34)], '#e0a035'); q.p([(9, 18), (12, 24), (12, 32), (11, 32)], '#fff3b8')
    q.r(9, 28, 37, 34, GOLD2); q.r(9, 28, 37, 29, '#ffe08a'); q.r(10, 34, 36, 35, '#8a4e1c')
    for x, c, l in ((13, '#2f8a5c', '#8fe0b0'), (22, '#c8332f', '#ff9a86'), (31, '#3a78c0', '#a8d8ff')): q.r(x, 30, x + 2, 33, c); q.r(x, 30, x, 31, l)
    for x, y in ((7, 12), (16, 6), (23, 2), (30, 6), (39, 12)): q.e(x - 2, y - 2, x + 2, y + 2, '#ffe9a8'); q.r(x + 1, y, x + 1, y + 1, GOLD2); q.r(x - 1, y - 1, x - 1, y - 1, WHITE)
    return outline(q.im)

# --- Avatare ---------------------------------------------------------------
def otter():
    q = P('#2f8a94', '#2a7d87'); F = '#7a5236'; F2 = '#5a3a26'; L = '#d9b48a'
    q.me(3, 6, 10, 13, INK); q.me(4, 7, 9, 12, F); q.me(6, 9, 8, 11, F2); q.poly([(6, 31), (8, 25), (23, 25), (25, 31)], INK); q.poly([(7, 31), (9, 26), (22, 26), (24, 31)], F2); q.e(4, 4, 27, 27, INK); q.e(5, 5, 26, 26, F); q.e(6, 13, 25, 28, INK); q.e(7, 14, 24, 27, L); q.r(7, 13, 24, 16, F); q.me(9, 14, 15, 18, L)
    q.m(10, 11, 11, 13, INK); q.mp(10, 11, WHITE); q.r(13, 15, 18, 17, INK); q.r(14, 18, 17, 18, INK); q.r(14, 15, 15, 15, '#8a80a0'); q.r(15, 19, 16, 21, INK); q.m(12, 22, 14, 22, INK); q.mp(11, 21, INK); q.r(14, 23, 17, 24, WHITE); q.r(15, 23, 16, 24, '#d9c9a4')
    q.m(1, 18, 6, 18, WHITE); q.m(2, 21, 7, 21, WHITE); q.r(13, 6, 18, 6, '#9a6c48'); return q.im
def dachs():
    q = P('#c98a35', '#bd7f2d'); K = '#2b2438'; G = '#9a9fae'; G2 = '#757b8c'
    q.poly([(4, 31), (7, 26), (24, 26), (27, 31)], INK); q.poly([(5, 31), (8, 27), (23, 27), (26, 31)], G2); q.me(3, 4, 10, 11, INK); q.me(4, 5, 9, 10, K); q.me(5, 5, 8, 7, WHITE)
    q.poly([(3, 15), (9, 6), (22, 6), (28, 15), (26, 21), (19, 30), (12, 30), (5, 21)], INK); q.poly([(4, 15), (10, 7), (21, 7), (27, 15), (25, 21), (18, 29), (13, 29), (6, 21)], G); q.mpoly([(12, 7), (13, 26), (7, 20), (7, 12)], WHITE)
    q.mpoly([(8, 9), (13, 7), (13, 14), (13, 22), (11, 24), (9, 18), (8, 14)], K); q.r(14, 7, 17, 28, WHITE); q.mpoly([(13, 23), (12, 27), (14, 29), (15, 29), (15, 22)], WHITE)
    q.m(10, 14, 11, 15, GOLD); q.mp(11, 15, INK); q.r(13, 21, 18, 23, INK); q.r(14, 24, 17, 24, INK); q.r(14, 21, 15, 21, '#8a80a0'); q.r(15, 25, 16, 26, INK); q.m(13, 27, 14, 27, INK); return q.im
def wolf():
    q = P('#4a3f78', '#42386c'); F = '#8d99ae'; F2 = '#65718a'; L = '#e6e9f2'
    q.mpoly([(3, 14), (5, 0), (14, 8)], INK); q.mpoly([(4, 12), (6, 2), (12, 8)], F2); q.mpoly([(6, 10), (7, 5), (10, 8)], '#3a3350'); q.poly([(1, 18), (4, 11), (9, 6), (22, 6), (27, 11), (30, 18), (26, 23), (19, 30), (12, 30), (5, 23)], INK); q.poly([(2, 18), (5, 11), (10, 7), (21, 7), (26, 11), (29, 18), (25, 22), (18, 29), (13, 29), (6, 22)], F)
    q.mpoly([(2, 18), (6, 15), (12, 19), (13, 29), (6, 22)], L); q.r(13, 17, 18, 28, L); q.r(14, 7, 17, 13, F2); q.r(13, 9, 18, 10, F2); q.mpoly([(8, 13), (13, 15), (13, 17), (9, 16)], INK); q.m(10, 14, 11, 15, GOLD); q.r(13, 21, 18, 23, INK); q.r(14, 24, 17, 24, INK); q.r(14, 21, 15, 21, '#8a80a0'); q.r(15, 25, 16, 26, INK); q.m(12, 27, 14, 27, INK); return q.im
def phoenix():
    q = P('#2a2456', '#241f4c'); R = '#d8402f'; O = '#f08a2f'; Y = '#ffd35a'
    q.poly([(9, 9), (8, 3), (12, 5), (14, 0), (18, 4), (22, 0), (23, 5), (28, 3), (27, 9), (30, 10), (26, 16), (20, 10)], INK); q.poly([(10, 9), (10, 5), (13, 7), (15, 2), (18, 6), (21, 3), (22, 7), (26, 5), (25, 10), (28, 11), (25, 14), (20, 10)], O); q.poly([(13, 9), (15, 6), (17, 8), (20, 7), (21, 9), (23, 9), (22, 12)], Y)
    q.poly([(3, 31), (5, 25), (10, 21), (23, 21), (28, 26), (30, 31)], INK); q.poly([(4, 31), (6, 26), (11, 22), (22, 22), (27, 27), (29, 31)], R); q.e(7, 8, 25, 26, INK); q.e(8, 9, 24, 25, R)
    for x, y in ((8, 28), (13, 29), (18, 28), (23, 29)): q.r(x, y, x + 2, y, Y); q.r(x + 1, y + 1, x + 1, y + 1, Y)
    q.poly([(19, 12), (24, 16), (23, 22), (18, 24), (14, 22)], O); q.poly([(10, 14), (4, 16), (1, 20), (2, 23), (5, 21), (10, 21)], INK); q.poly([(10, 15), (5, 17), (2, 20), (2, 21), (6, 19), (10, 18)], Y); q.r(6, 19, 9, 20, GOLD2)
    q.r(11, 13, 15, 17, INK); q.r(12, 14, 14, 16, Y); q.r(12, 15, 13, 16, INK); q.r(10, 12, 15, 12, INK); q.r(17, 19, 20, 20, Y); q.r(16, 22, 18, 22, Y); return q.im

def krake():
    q = P('#1f5f86', '#1b577c'); F = '#d8623f'; F2 = '#a63f2a'; L = '#f39a6c'
    def arm(pts, col, w):   # Fangarm: runde Punkte an einer Linie entlang, erst der Umriss, dann die Farbe
        for grow, c in ((1, INK), (0, col)):
            for x, y in pts: q.me(x - w - grow, y - w - grow, x + w + grow, y + w + grow, c)
    arm([(8, 18), (6, 20), (4, 21), (2, 20), (1, 17)], F2, 1); arm([(10, 20), (8, 23), (6, 26), (4, 28), (1, 28)], F, 1); arm([(13, 21), (12, 24), (12, 27), (10, 30), (9, 32)], F2, 1)
    q.e(5, 1, 26, 22, INK); q.e(6, 2, 25, 21, F); q.r(8, 17, 23, 20, F); q.e(8, 3, 15, 9, L); q.r(9, 4, 11, 5, '#ffd0ac')
    for x, y in ((20, 5), (22, 8), (18, 4)): q.r(x, y, x + 1, y + 1, F2)
    q.me(8, 10, 13, 16, INK); q.me(9, 11, 12, 15, WHITE); q.m(11, 13, 12, 15, INK); q.r(11, 13, 11, 13, '#c9dcec'); q.r(20, 13, 20, 13, '#c9dcec'); q.r(14, 18, 17, 18, INK); q.mp(13, 17, INK); q.mp(8, 17, '#f0a08c')
    for x, y in ((3, 28), (6, 25), (9, 22), (11, 28), (5, 20)): q.mp(x, y, L)
    q.r(28, 4, 29, 5, '#8fc8e8'); q.r(29, 9, 29, 9, '#8fc8e8'); q.r(2, 6, 3, 7, '#8fc8e8'); q.r(4, 11, 4, 11, '#8fc8e8'); return q.im
def loewe():
    q = P('#3a6a4a', '#345f43'); M = '#a8521f'; M2 = '#7a3614'; F = '#eab052'; F2 = '#c98a35'; L = '#f8dda0'
    q.poly([(16, 0), (21, 2), (26, 2), (28, 7), (31, 11), (30, 17), (31, 23), (26, 27), (22, 31), (9, 31), (5, 27), (0, 23), (1, 17), (0, 11), (3, 7), (5, 2), (10, 2)], INK)
    q.poly([(16, 1), (20, 3), (25, 3), (27, 8), (30, 12), (29, 17), (30, 22), (25, 26), (21, 31), (10, 31), (6, 26), (1, 22), (2, 17), (1, 12), (4, 8), (6, 3), (11, 3)], M)
    for x, y in ((4, 12), (3, 18), (5, 23), (8, 27), (7, 6), (12, 4)): q.m(x, y, x + 1, y + 2, M2)
    q.me(5, 6, 11, 12, INK); q.me(6, 7, 10, 11, F); q.me(7, 8, 9, 10, M2); q.e(6, 6, 25, 27, INK); q.e(7, 7, 24, 26, F); q.r(13, 8, 18, 9, L); q.m(9, 12, 12, 12, M2)
    q.m(10, 14, 12, 16, INK); q.m(10, 14, 11, 15, WHITE); q.m(11, 15, 12, 16, INK); q.r(14, 13, 17, 19, L); q.e(10, 18, 21, 27, INK); q.e(11, 19, 20, 26, L); q.r(13, 18, 18, 20, INK); q.r(14, 18, 17, 19, '#8d3d33'); q.r(15, 21, 16, 22, INK); q.m(12, 23, 14, 23, INK); q.mp(11, 22, INK); q.mp(12, 21, F2); q.r(14, 25, 17, 25, '#c8503c'); return q.im

# --- Kartenrücken -----------------------------------------------------------
def framed(ground, line):
    im = base('#fbf3df'); d = ImageDraw.Draw(im); d.rectangle([3, 3, W - 4, H - 4], fill=hexc(ground)); return im, d, lambda: d.rectangle([4, 4, W - 5, H - 5], outline=hexc(line))
def sterne():
    im, d, frame = framed('#2a2058', GOLD); px = im.load()
    for y in range(5, H - 5):
        for x in range(5, W - 5):
            u, v = x - 29.5, y - 41.5; r = math.hypot(u, v)
            if int(r / 7) % 2: px[x, y] = hexc('#352a6c')
    def star(x, y, k):
        for i in range(-k, k + 1): px[x + i, y] = px[x, y + i] = hexc(GOLD)
        if k > 1:
            for a in (-1, 1): px[x + a, y + a] = px[x + a, y - a] = hexc(GOLD2)
        px[x, y] = hexc('#fff3b8')
    half = [(11, 12, 2), (29, 9, 1), (48, 11, 1), (20, 18, 1), (38, 17, 2), (50, 23, 1), (10, 27, 1), (50, 34, 1), (9, 38, 2)]
    for x, y, k in half: star(x, y, k); star(W - 1 - x, H - 1 - y, k)
    long = [(29.5 + math.cos(i * math.pi / 8 - math.pi / 2) * r, 41.5 + math.sin(i * math.pi / 8 - math.pi / 2) * r) for i in range(16) for r in [15 if i % 4 == 0 else 10 if i % 4 == 2 else 4.6]]
    ring = lambda r: [29.5 - r, 41.5 - r, 29.5 + r, 41.5 + r]
    d.ellipse(ring(17), fill=hexc(INK)); d.ellipse(ring(16), fill=hexc('#2a2058'), outline=hexc(GOLD)); d.polygon(long, fill=hexc(GOLD))
    for i in range(0, 16, 2): d.polygon([(29.5, 41.5), long[i], long[(i + 1) % 16]], fill=hexc(GOLD2))
    d.ellipse(ring(3), fill=hexc('#fff3b8')); frame(); return im
def rauten():
    im, d, frame = framed('#1f5a48', '#e8dfd0'); px = im.load()
    for y in range(5, H - 5):
        for x in range(5, W - 5):
            u, v = x - 29.5, y - 41.5; a = math.floor((u / 6 + v / 9) / 2 + .5); b = math.floor((u / 6 - v / 9) / 2 + .5)
            px[x, y] = hexc('#2f7d62' if (a + b) % 2 else '#174536')
            if (a + b) % 2 and a % 2: px[x, y] = hexc('#e8dfd0')
    for y in range(5, H - 5):
        for x in range(5, W - 5):
            u, v = x - 29.5, y - 41.5; k = abs(u) / 6 + abs(v) / 9
            if k < 2.05: px[x, y] = hexc(INK if k > 1.85 else GOLD if k > 1.5 else '#174536' if k > 1.0 else GOLD if k > .55 else '#c8332f')
    frame(); return im
def wellen():
    im, d, frame = framed('#24598a', '#e8f4ff'); C = ['#1c4670', '#c4e6f8', '#24598a', '#3a86c4', '#24598a', '#1c4670']
    for row in range(0, 22):
        y = 2 + row * 5; off = 0 if row % 2 else 8
        for x in range(-16 + off, W + 16, 16):
            for i, r in enumerate((9, 8, 6.4, 5, 3.6, 2)): d.ellipse([x + 5.5 - r, y + 4 - r, x + 5.5 + r, y + 4 + r], fill=hexc(C[i]))
    paper = base('#fbf3df'); mask = Image.new('L', (W, H), 0); ImageDraw.Draw(mask).rectangle([4, 4, W - 5, H - 5], fill=255); ImageDraw.Draw(paper).rectangle([3, 3, W - 4, H - 4], fill=hexc('#1c4670')); paper.paste(im, (0, 0), mask); d2 = ImageDraw.Draw(paper); d2.rectangle([4, 4, W - 5, H - 5], outline=hexc('#e8f4ff')); return paper
def labyrinth():
    im, d, frame = framed('#5e1f2a', GOLD); px = im.load(); cols, rows = 12, 18; ox, oy = 6, 6
    # Ein Irrgarten, halb erzeugt und dann um 180 Grad gedreht: von beiden Seiten gleich.
    import random
    rnd = random.Random(7); seen = {(0, 0)}; way = set(); stack = [(0, 0)]; free = [(x, y) for y in range(rows // 2) for x in range(cols)]
    while stack:
        x, y = stack[-1]; opts = [(x + a, y + b) for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1)) if (x + a, y + b) in free and (x + a, y + b) not in seen]
        if not opts: stack.pop(); continue
        n = rnd.choice(opts); seen.add(n); way.add(frozenset(((x, y), n))); stack.append(n)
    way |= {frozenset((cols - 1 - x, rows - 1 - y) for x, y in w) for w in way} | {frozenset(((5, 8), (5, 9))), frozenset(((6, 8), (6, 9)))}
    d.rectangle([5, 5, W - 6, H - 6], fill=hexc(GOLD))
    for y in range(rows):
        for x in range(cols):
            X, Y = ox + x * 4 + x // 6, oy + y * 4 + y // 9; d.rectangle([X, Y, X + 2, Y + 2], fill=hexc('#7a2430'))
            if frozenset(((x, y), (x + 1, y))) in way: d.rectangle([X + 3, Y, X + 4 if x == 5 else X + 3, Y + 2], fill=hexc('#7a2430'))
            if frozenset(((x, y), (x, y + 1))) in way: d.rectangle([X, Y + 3, X + 2, Y + 4 if y == 8 else Y + 3], fill=hexc('#7a2430'))
    frame(); return im

def laub():
    im, d, frame = framed('#5a2a1c', '#f2c25a'); LEAF = bitmap(".....#.....\n....###....\n.#..###..#.\n.##.###.##.\n###########\n.#########.\n..#######..\n###########\n.#########.\n...#####...\n.....#.....\n.....#.....\n.....#....."); OAK = bitmap("...##...\n..####..\n.######.\n..####..\n.######.\n########\n.######.\n..####..\n.######.\n..####..\n...##...\n...#....\n...#....")
    def leaf(bm, x, y, col, vein):
        for f in (0, 1):   # oben und unten gleich: um 180 Grad gedreht noch einmal
            for a, b in [(i, j) for j, row in enumerate(bm) for i, on in enumerate(row) if on]:
                X, Y = x + a, y + b
                if f: X, Y = W - 1 - X, H - 1 - Y
                if 5 <= X < W - 5 and 5 <= Y < H - 5: im.putpixel((X, Y), hexc(vein if a == (5 if bm is LEAF else 3) and b > 2 else col))
    for y in range(5, H - 5):
        for x in range(5, W - 5):
            if (x * 3 + y * 5) % 17 == 0 and (W - 1 - x + H - 1 - y) % 2 == (x + y) % 2: im.putpixel((x, y), hexc('#6e3826'))
    for bm, x, y, c, v in ((OAK, 26, 6, '#a5611c', '#e0a035'), (OAK, 8, 21, '#8a3f1e', '#d07a40'), (OAK, 44, 22, '#8a3f1e', '#d07a40'), (LEAF, 7, 6, '#e0772e', '#8a3a14'), (LEAF, 42, 6, '#d8402f', '#7d1f1a'), (LEAF, 24, 21, '#f2b542', '#a5611c'), (LEAF, 7, 36, '#d8402f', '#7d1f1a')): leaf(bm, x, y, c, v)
    leaf(OAK, 26, 35, '#a5611c', '#e0a035'); frame(); return im
def sonnenrad():
    im, d, frame = framed('#1d3f5e', GOLD); px = im.load(); C = ['#f2b542', '#d8402f', '#2f7fa8', '#e8dfd0']
    for y in range(5, H - 5):
        for x in range(5, W - 5):
            u, v = x - 29.5, y - 41.5; r = math.hypot(u, v); a = math.degrees(math.atan2(v, u)) % 360
            if r < 25.2:   # Kirchenfenster: Ringe aus Glas, dazwischen dunkles Blei
                ring, n = (0, 1) if r < 4 else (1, 8) if r < 11 else (2, 16) if r < 18 else (3, 16); edge = min(abs(r - k) for k in (4, 11, 18, 24.5)); k = (a + (11.25 if ring == 3 else 0)) / 360 * n; near = min(k % 1, 1 - k % 1) * 2 * math.pi * r / n
                px[x, y] = hexc(INK if edge < .55 or (ring and near < .85) else '#fff3b8' if not ring else C[(int(k) + ring) % (4 if ring > 1 else 2)])
            else:
                k = (abs(u) + abs(v)) % 14; px[x, y] = hexc(INK if k < 1 else '#2a5a80' if (int(abs(u) + abs(v)) // 14) % 2 else '#234c6e')
    frame(); return im

SEALS = {'bronze': .4, 'silber': 1.9, 'gold': 1.2, 'rot': 4.4, 'blau': 5.3, 'gruen': 2.6, 'stern': 3.6, 'zusatz': 0.9}
PROPS = [('teekanne', teekanne), ('buddelschiff', buddelschiff), ('spieluhr', spieluhr), ('grammophon', grammophon), ('fernrohr', fernrohr), ('helm', helm), ('pokal', pokal), ('schneekugel', schneekugel), ('schatztruhe', schatztruhe), ('krone', krone)]
AVATARS = [('otter', otter), ('dachs', dachs), ('wolf', wolf), ('phoenix', phoenix), ('krake', krake), ('loewe', loewe)]
BACKS = [('sterne', sterne), ('rauten', rauten), ('wellen', wellen), ('labyrinth', labyrinth), ('laub', laub), ('sonnenrad', sonnenrad)]

if __name__ == '__main__':
    def save(folder, name, im): os.makedirs(os.path.join(ROOT, folder), exist_ok=True); im.save(os.path.join(ROOT, folder, f'{name}.png')); return im
    seals = [save('seals', n, seal(n, p)) for n, p in SEALS.items()] + [save('seals', 'leer', empty())]
    small_ = [save('seals', f'{n}-klein', small(n, SEALS[n])) for n in ('bronze', 'silber', 'gold', 'rot', 'blau', 'stern', 'zusatz')]
    props = [save('props', n, f()) for n, f in PROPS]; avatars = [save('avatars', n, f()) for n, f in AVATARS]; backs = [save('backs', n, f()) for n, f in BACKS]
    old = lambda p: Image.open(os.path.join(ROOT, p)).convert('RGBA')
    prev = Image.new('RGBA', (560, 252), hexc('#261a35')); d = ImageDraw.Draw(prev); x = 4
    for im in seals: prev.alpha_composite(im, (x, 4)); x += 35
    d.rectangle([322, 2, 444, 20], fill=hexc('#fbf3df')); d.rectangle([322, 21, 444, 38], fill=hexc('#8c2a30')); x = 324
    for im in small_: prev.alpha_composite(im, (x, 3)); prev.alpha_composite(im, (x, 21)); x += 17
    d.rectangle([0, 42, 559, 90], fill=hexc('#2b1418')); x = 3
    for im in [old('props/katze.png'), old('props/globus.png'), *props]: prev.alpha_composite(im, (x, 89 - im.height)); x += im.width + 4
    x = 4
    for im in [old('avatars/fuchs.png'), old('avatars/baer.png'), old('avatars/rabe.png'), *avatars]: prev.alpha_composite(im, (x, 98)); x += 36
    d.rectangle([0, 138, 559, 251], fill=hexc('#17574c')); x = 4
    for im in [Image.open(os.path.join(ROOT, '..', 'packs/cards/kammerblatt/back.png')).convert('RGBA'), *backs]: prev.alpha_composite(im, (x, 146)); x += 65
    prev.resize((2240, 1008), Image.NEAREST).save('/tmp/belohnungen.png')
