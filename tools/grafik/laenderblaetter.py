#!/usr/bin/env python3
"""Zeichnet Tarockblatt, Schweizer Blatt und Italienisches Blatt als Pixelgrafik.
Aufruf: python3 tools/grafik/laenderblaetter.py [ordner]   (braucht numpy, schreibt nach packs/cards/*)
Mit einem Ordner entsteht dort dazu je Set eine Übersicht aller Karten. Alle Figuren, Bilder und Zeichen sind eigene Entwürfe."""
import math, os, random, sys
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(__file__))
from karten import (W, H, RANKS, SUITS, PIPS, PIP7, PIP9, COL, INK, SKIN, SKIN2, GOLD, GOLD2, WHITE, Half, hexc, bitmap, put, put_multi, base, index, rot, robe, head, court, french, write, ROOT)
from kleinkram import tile

SS = 8                                   # so viel größer wird gezeichnet
BAYER = [[0,8,2,10],[12,4,14,6],[3,11,1,9],[15,7,13,5]]

class Feld:
    """Zeichenfläche in Kartenpixeln. Gezeichnet wird achtfach vergrößert, am Ende bekommt jedes Pixel die
    häufigste Farbe. So bleiben Kurven sauber und die Farben klar. Pixel i reicht von i bis i+1."""
    def __init__(s, w, h, k=1, dx=0, dy=0):
        s.w, s.h, s.ax, s.k, s.dx, s.dy = w, h, w/2, k, dx, dy     # k, dx, dy: alles kleiner oder größer zeichnen und verschieben
        s.im = Image.new('L', (w*SS, h*SS), 0); s.d = ImageDraw.Draw(s.im); s.farben = [None]; s.danach = []
    def c(s, col):
        if col is None: return 0
        if col not in s.farben: s.farben.append(col)
        return s.farben.index(col)
    def _m(s, x): return 2*s.ax - x
    def X(s, x): return (x*s.k + s.dx)*SS
    def Y(s, y): return (y*s.k + s.dy)*SS
    def e(s, cx, cy, rx, ry, col, m=False):
        s.d.ellipse([s.X(cx-rx), s.Y(cy-ry), s.X(cx+rx)-1, s.Y(cy+ry)-1], fill=s.c(col))
        if m: s.e(s._m(cx), cy, rx, ry, col)
    def r(s, x0, y0, x1, y1, col, m=False):
        s.d.rectangle([s.X(x0), s.Y(y0), s.X(x1)-1, s.Y(y1)-1], fill=s.c(col))
        if m: s.r(s._m(x1), y0, s._m(x0), y1, col)
    def poly(s, pts, col, m=False):
        s.d.polygon([(s.X(x), s.Y(y)) for x, y in pts], fill=s.c(col))
        if m: s.poly([(s._m(x), y) for x, y in pts], col)
    def kurve(s, pts, w, col, w2=None, m=False):
        """Weicher Strich durch alle Punkte, von Breite w nach w2."""
        w2 = w if w2 is None else w2; p = [pts[0], *pts, pts[-1]]; n = len(pts)-1; k = s.c(col)
        for i in range(n):
            a, b, c, d = p[i:i+4]; st = max(2, int(math.hypot(c[0]-b[0], c[1]-b[1])*SS/2))
            for j in range(st+1):
                t = j/st; f = lambda q: .5*(2*b[q] + (c[q]-a[q])*t + (2*a[q]-5*b[q]+4*c[q]-d[q])*t*t + (3*b[q]-a[q]-3*c[q]+d[q])*t**3)
                x, y = f(0), f(1); q = (w + (w2-w)*(i+t)/n)/2; s.d.ellipse([s.X(x-q), s.Y(y-q), s.X(x+q), s.Y(y+q)], fill=k)
        if m: s.kurve([(s._m(x), y) for x, y in pts], w, col, w2)
    def strich(s, pts, w, col, m=False):
        """Gerade Striche mit runden Enden."""
        for a, b in zip(pts, pts[1:]): s.kurve([a, b], w, col)
        if m: s.strich([(s._m(x), y) for x, y in pts], w, col)
    # Einzelne Pixel, die nach dem Verkleinern gesetzt werden: Augen, Glanzlichter
    def p(s, x, y, col, m=False): s.danach.append((x, y, x, y, col)); m and s.danach.append((int(s._m(x+1)), y, int(s._m(x+1)), y, col))
    def q(s, x0, y0, x1, y1, col, m=False): s.danach.append((x0, y0, x1, y1, col)); m and s.danach.append((int(s._m(x1+1)), y0, int(s._m(x0+1)), y1, col))
    def fertig(s, umriss=INK):
        a = np.asarray(s.im).reshape(s.h, SS, s.w, SS); n = len(s.farben)
        z = np.stack([(a == i).sum(axis=(1, 3)) for i in range(n)]); best = z.argmax(axis=0)
        out = Image.new('RGBA', (s.w, s.h), (0,0,0,0)); px = out.load(); on = best > 0
        for y in range(s.h):
            for x in range(s.w):
                if on[y, x]: px[x, y] = hexc(s.farben[best[y, x]])
                elif umriss and any(0 <= x+i < s.w and 0 <= y+j < s.h and on[y+j, x+i] for i, j in ((1,0),(-1,0),(0,1),(0,-1))): px[x, y] = hexc(umriss)
        d = ImageDraw.Draw(out)
        for x0, y0, x1, y1, col in s.danach:
            a, b = round(x0*s.k+s.dx), round(y0*s.k+s.dy); d.rectangle([a, b, max(a, round((x1+1)*s.k+s.dx)-1), max(b, round((y1+1)*s.k+s.dy)-1)], fill=hexc(col))
        return out

# ---------------------------------------------------------------- Hintergründe für die Tarockbilder
BW, BH = 52, 76                          # Bildfläche eines Tarocks

def verlauf(*cols, w=BW, h=BH, y0=0):
    """Von oben nach unten durch alle Farben, gerastert statt weich."""
    im = Image.new('RGBA', (w, h)); px = im.load(); n = len(cols)-1; c = [hexc(q) for q in cols]
    for y in range(h):
        t = max(0, min(.9999, (y-y0)/(h-y0)))*n; i = int(t); f = (t-i-.25)*2
        for x in range(w): px[x, y] = c[i+1] if n and f > (BAYER[y%4][x%4]+.5)/16 else c[i]
    return im

def sterne(im, n, seed, col='#cfc6ff', gross='#fff6e3', bis=50):
    z = random.Random(seed); px = im.load()
    for i in range(n):
        x, y = z.randrange(2, im.width-2), z.randrange(2, bis)
        if i % 5 == 0:
            for a, b in ((0,0),(1,0),(-1,0),(0,1),(0,-1)): px[x+a, y+b] = hexc(col)
            px[x, y] = hexc(gross)
        else: px[x, y] = hexc(col)
    return im

def schein(im, cx, cy, *ringe):
    """Lichtschein: Ringe (Radius, Farbe) von außen nach innen, die Ränder gerastert."""
    px = im.load()
    for r, col in ringe:
        c = hexc(col)
        for y in range(im.height):
            for x in range(im.width):
                a = math.hypot(x+.5-cx, y+.5-cy)
                if a < r-1.5 or a < r+1.5 and (x+y) % 2: px[x, y] = c
    return im

def mauer(im, fuge, hell=None, x0=0, y0=0, x1=BW, y1=BH, bw=10, bh=6):
    d = ImageDraw.Draw(im)
    for j, y in enumerate(range(y0, y1, bh)):
        d.line([(x0, y), (x1-1, y)], fill=hexc(fuge))
        for x in range(x0-(j % 2)*(bw//2), x1, bw):
            if x >= x0: d.line([(x, y), (x, min(y+bh-1, y1-1))], fill=hexc(fuge))
            if hell and (x*7+j*5) % 4 == 0: d.line([(max(x+2, x0), y+1), (min(x+bw-3, x1-1), y+1)], fill=hexc(hell))
    return im

def boden(im, y, col, kante, fuge=None):
    d = ImageDraw.Draw(im); d.rectangle([0, y, im.width-1, im.height-1], fill=hexc(col)); d.line([(0, y), (im.width-1, y)], fill=hexc(kante))
    if fuge:
        for k in range(y+5, im.height, 5): d.line([(0, k), (im.width-1, k)], fill=hexc(fuge))
        for i, k in enumerate(range(y, im.height, 5)): d.line([((i*17+9) % im.width, k), ((i*17+9) % im.width, k+4)], fill=hexc(fuge))
    return im

def huegel(im, y, hoch, col, phase=0., weite=26.):
    px = im.load()
    for x in range(im.width):
        for k in range(int(y - hoch*math.sin((x+phase)/weite*math.pi)), im.height):
            if k >= 0: px[x, k] = hexc(col)
    return im

def flamme(f, x, y, k=1.):
    """Kerzenflamme, die Spitze liegt bei y."""
    f.poly([(x, y), (x+2.6*k, y+5*k), (x-2.6*k, y+5*k)], '#f28c2b'); f.e(x, y+5.4*k, 2.8*k, 3*k, '#f28c2b'); f.e(x, y+6*k, 1.5*k, 2*k, '#ffe08a'); f.poly([(x, y+2.6*k), (x+1.2*k, y+6*k), (x-1.2*k, y+6*k)], '#ffe08a')

def auf(im, *lagen, hoch=0):
    for l in lagen: im.alpha_composite(l.fertig() if isinstance(l, Feld) else l, (0, 0), (0, hoch))
    return im

# ---------------------------------------------------------------- Die 22 Tarocke
def t1():   # Pagat: die Kellermaus, klein und mutig, mit ihrer Kerze
    im = mauer(verlauf('#5a3550','#4a2a45'), '#402440', '#6d4460'); boden(im, 64, '#3b2436', '#7a4a4e')
    schein(im, 40, 25, (21,'#7a4550'), (15,'#a8604a'), (9,'#d98f4c'))
    f = Feld(BW, BH); G, G2, G3, R = '#a9a3b4', '#837c92', '#cbc6d4', '#eb9a9a'
    f.kurve([(30,62),(14,68),(6,62),(9,54)], 2.4, R, 1.2)                     # Schwanz
    f.e(23,56,10,11,G); f.e(23,58,6.4,8,G3); f.poly([(13,58),(15,48),(17,66)], G2)
    f.e(13,25.5,7.5,7.5,G); f.e(33,25.5,7.5,7.5,G); f.e(13,26,4.6,4.8,R); f.e(33,26,4.6,4.8,R)
    f.e(23,35,11,9.6,G); f.e(23,39.5,6.5,5.6,G3); f.e(23,37,1.9,1.5,'#d9606a')
    f.poly([(13,43),(33,43),(34,47),(12,47)], '#c8413a'); f.poly([(16,46),(21,46),(18,55),(14,53)], '#c8413a'); f.r(12.5,46,33.5,47.2,'#97292b')
    f.e(17,67,4.5,2.5,R); f.e(29,67,4.5,2.5,R)
    f.r(38,31,43,48,WHITE); f.r(41.6,31,43,48,'#e0cfae'); f.r(36,48,45,51,GOLD); f.r(36,50,45,51,GOLD2); flamme(f, 40.5, 20, 1.1)
    f.kurve([(31,51),(36,52),(40,51.5)], 4, G, 4); f.e(40.5,52,2.4,2.2,R)
    k = f
    k.q(18,32,19,35,INK); k.q(26,32,27,35,INK); k.p(18,32,WHITE); k.p(26,32,WHITE); k.q(22,40,23,41,INK); k.q(21,42,21,42,INK); k.q(24,42,24,42,INK)
    for y, a in ((37,11),(39,10)): k.q(a,y,a+3,y,INK); k.q(45-a-3,y,45-a,y,INK)
    return auf(im, f)

def kerze(f, x, oben, unten, b=3.6):
    f.r(x-b,oben,x+b,unten,WHITE); f.r(x+b-2,oben,x+b,unten,'#dcc7a2'); f.r(x-b,oben+1,x-b+1.6,oben+7,'#dcc7a2'); f.r(x+.6,oben,x+2.2,oben+5,WHITE)
    f.r(x-b-3,unten,x+b+3,unten+3,GOLD); f.r(x-b-3,unten+2,x+b+3,unten+3,GOLD2)

def t2():   # Zwei Kerzen
    im = verlauf('#33204a','#4d2a55','#5e3358'); schein(im, 35, 14, (22,'#5b3059'), (15,'#854055'), (9,'#c0694c')); schein(im, 15, 34, (15,'#854055'), (8,'#c0694c')); boden(im, 54, '#6d4a22', '#a9763c', '#523618')
    f = Feld(BW, BH)
    for x, o, u in ((35,19,47),(15,39,58)):
        kerze(f, x, o, u); f.r(x-3,u+3,x+3,u+5,GOLD2); f.e(x,u+8,9,3.4,GOLD); f.r(x-9,u+8,x+9,u+9.4,GOLD); f.e(x,u+9.4,9,2.6,GOLD2); f.e(x,u+7.6,6,1.8,'#fbdc8e'); flamme(f, x, o-13, 1.35)
        f.q(int(x),o-3,int(x),o-1,INK)
    return auf(im, f)

def buch(f, x0, y, x1, h, col, hell, tief, baender):
    """Liegendes Buch: Rücken links, Schnitt rechts."""
    f.r(x0,y,x1,y+h,col); f.r(x0,y,x1,y+1.2,hell); f.r(x0,y+h-1.6,x1,y+h,tief); f.r(x1-7,y+2,x1+1,y+h-2,WHITE); f.e(x0+.6,y+h/2,2.4,h/2,col)
    for k in range(int(y)+3, int(y+h)-2, 2): f.r(x1-6,k,x1+1,k+1,'#dcc7a2')
    for b in baender: f.r(b,y,b+2,y+h,GOLD); f.r(b,y+h-1.6,b+2,y+h,GOLD2)

def t3():   # Drei Bücher
    im = verlauf('#1f5a5a','#1f5a5a'); d = ImageDraw.Draw(im)
    for x in range(0, BW, 8): d.rectangle([x, 0, x+3, BH], fill=hexc('#235f5e'))
    boden(im, 62, '#5a3a22', '#8a5a30', '#472c19')
    f = Feld(BW, BH); buch(f, 7,52,45,12,'#b8392f','#e2503f','#8c2428',(12,30)); buch(f, 10,40,41,12,'#3b6ea8','#5e95cf','#28507f',(15,28)); buch(f, 6,28,39,12,'#d98a2b','#f2b542','#a9611c',())
    f.r(12,32,27,36,'#a9611c'); f.r(32,20,38,28,'#c8413a')                                             # Lesezeichen
    f = f.fertig(); g = Feld(BW, BH); g.poly([(33,38),(37,38),(37,49),(35,47),(33,49)], '#62b58a')
    b = Feld(BW, BH); b.e(16,23,5.4,5,GOLD2); b.e(29,23,5.4,5,GOLD2); b.e(16,23,3.6,3.3,'#d9f0ff'); b.e(29,23,3.6,3.3,'#d9f0ff'); b.strich([(20.8,22),(24.2,22)], 1.4, GOLD2); b.p(14,21,WHITE); b.p(27,21,WHITE)
    return auf(im, f, g, b)

def t4():   # Vier Karten, von jeder Farbe eine
    im = verlauf('#1d5c45','#174b3a'); px = im.load()
    for y in range(BH):
        for x in range(BW):
            if (x+y) % 8 == 0 or (x-y) % 8 == 0: px[x, y] = hexc('#24694f')
    m = (26*SS, 74*SS)
    for a, s, c in ((36,'C','#2f2a4a'),(12,'H','#d33f38'),(-12,'S','#2f2a4a'),(-36,'D','#d33f38')):
        g = Image.new('RGBA', (BW*SS, BH*SS), (0,0,0,0)); q = ImageDraw.Draw(g); x0, y0 = 19*SS, 31*SS
        q.rectangle([x0, y0, x0+14*SS-1, y0+24*SS], fill=hexc(INK)); q.rectangle([x0+SS, y0+SS, x0+13*SS-1, y0+23*SS], fill=hexc('#fbf3df')); q.rectangle([x0+12*SS, y0+SS, x0+13*SS-1, y0+23*SS], fill=hexc('#dcc7a2'))
        im.alpha_composite(g.rotate(a, Image.NEAREST, center=m).resize((BW, BH), Image.NEAREST))
        r = math.radians(a); put(im, PIP7[s], round(26 - 35*math.sin(r) - 3.5), round(74 - 35*math.cos(r) - 3.5), hexc(c))
    f = Feld(BW, BH); f.poly([(17,76),(20,66),(32,66),(35,76)], '#3b4a7a'); f.r(18.4,65,33.6,69,WHITE); f.e(26,60,7.6,5.6,SKIN); f.r(20,60,32,65.4,SKIN)
    for x in (20.6,24.2,27.8): f.r(x,55,x+.9,60,SKIN2)
    f.kurve([(33,63),(32,58),(29,55.6)], 3.4, SKIN); f.kurve([(20,64.6),(32,64.6)], 1.2, SKIN2)
    return auf(im, f)

def t5():   # Tintenfass und Feder
    im = verlauf('#ecd3a0','#e2c288','#d3ab6c'); boden(im, 61, '#7a4a2a', '#a96a3c', '#5f371e')
    d = ImageDraw.Draw(im); d.polygon([(5,68),(40,64),(46,72),(9,77)], fill=hexc('#fff6e3'))
    for i in range(3): d.line([(12+i*2,69+i*2),(34+i*2,66+i*2)], fill=hexc('#5d5790'))
    f = Feld(BW, BH)
    f.kurve([(20,44),(26,32),(35,19),(45,8)], 1.6, WHITE); f.poly([(23,40),(23,28),(29,16),(39,7),(48,4),(47,14),(41,24),(33,33)], '#3e8fd0'); f.poly([(23,40),(33,24),(48,4),(47,14),(41,24),(33,33)], '#2a6699')
    for a, b in (((29,30),(23.5,30)),((33,24),(26,20.5)),((38,17),(32,12)),((31,29),(36,30.5)),((36,22),(43,21))): f.strich([a, b], .9, INK)
    f.kurve([(19,47),(26,34),(35,20),(47,5)], 1.5, WHITE)
    f.poly([(8,64),(10,52),(15,48),(27,48),(32,52),(34,64)], '#4a3a86'); f.poly([(24,64),(24,48),(27,48),(32,52),(34,64)], '#33275f'); f.r(8,61,34,64,'#33275f'); f.r(14,43,28,48.5,GOLD); f.r(14,46.4,28,48.5,GOLD2); f.r(12,53,14,60,'#7d6cc0'); f.r(12,51.6,17,53,'#7d6cc0')
    f.poly([(16,53),(26,53),(28,60),(14,60)], WHITE); f.e(21,56.5,2.2,2.2,'#d33f38')
    return auf(im, f)

def t6():   # Igel mit Apfel
    im = verlauf('#f2c98a','#eeb27a','#dd9468'); huegel(im, 52, 8, '#b06a4a', 6, 30); boden(im, 62, '#6f7a3a', '#94a04e'); d = ImageDraw.Draw(im)
    for x, y, c in ((4,70,'#d98a2b'),(20,72,'#c8413a'),(31,67,'#d98a2b'),(12,66,'#e8ab2f'),(27,74,'#e8ab2f')): d.line([(x,y),(x+3,y)], fill=hexc(c)); d.line([(x+1,y-1),(x+2,y-1)], fill=hexc(c))
    f = Feld(BW, BH); S, S2, S3 = '#6a4630', '#4d3122', '#a87a54'
    for k in range(17):
        a = math.radians(188 + k*11.6); r = 19.5 + (k % 2)*2.4
        f.poly([(29+13*math.cos(a-.14),50+13*math.sin(a-.14)), (29+r*math.cos(a),50+r*.98*math.sin(a)), (29+13*math.cos(a+.14),50+13*math.sin(a+.14))], S)
    f.e(29,48,16.4,14.6,S); f.poly([(13,50),(45.4,50),(46,62),(16,62)], S)
    f.poly([(18,43),(20,54),(19,63),(9,62),(3,57.5),(8,50),(13,45)], '#e8c39a'); f.e(14,53,7,8.4,'#e8c39a'); f.poly([(9,49),(2.6,56),(5,60),(12,61)], '#e8c39a'); f.e(3.6,56.6,2,2,INK); f.e(19,46,3,3.4,'#c99a70'); f.e(19,46.4,1.5,1.8,'#a86a52')
    f.r(16,60,42,63,S2); f.e(18,64,3.4,1.7,'#c99a70'); f.e(36,64,3.4,1.7,'#c99a70')
    for x, y in ((25,41),(32,38),(39,43),(27,48),(34,46),(41,50),(24,55),(31,54),(38,57)): f.strich([(x-1.2,y+3),(x+.6,y)], 1.2, S3)
    a = Feld(BW, BH); a.e(27,29,5,5,'#c8413a'); a.e(32,29,5,5,'#c8413a'); a.e(29.5,31,6.4,5,'#c8413a'); a.kurve([(29.5,26),(30,23),(31.5,21)], 1.3, '#6d4a22'); a.poly([(31,24),(35,20),(38,21),(35,25)], '#62b58a'); a.p(25,27,'#f58b74'); a.p(25,28,'#f58b74'); a.p(26,26,'#f58b74')
    f.q(11,51,12,53,INK); f.p(11,51,WHITE); f.q(7,59,10,59,'#a4523f')
    return auf(im, a, f)

def t7():   # Sieben Sterne über der Buchhandlung
    im = sterne(verlauf('#141a3e','#1c2552','#2c3a74','#4a5494'), 34, 7, '#6f78b8', '#aab2e6'); d = ImageDraw.Draw(im)
    S = [(43,8),(34,14),(27,22),(19,28),(20,41),(35,42),(37,29)]
    for a, b in zip(S, S[1:]+[S[3]]): d.line([a, b], fill=hexc('#8f97d6'))
    huegel(im, 66, 5, '#1a1c3a', 10, 34)
    f = Feld(BW, BH)
    for x, y in S: f.poly([(x+.5+(4.2 if k % 2 == 0 else 1.9)*math.sin(k*math.pi/4), y+.5-(4.2 if k % 2 == 0 else 1.9)*math.cos(k*math.pi/4)) for k in range(8)], '#ffe08a')
    for x, y in S: f.p(x, y, '#ffffff')
    h = Feld(BW, BH); h.poly([(4,60),(12,52),(22,60)], '#8c2428'); h.r(6,60,20,76,'#5a4636'); h.r(17,52,19.4,58,'#5a4636'); h.r(9,63,12,68,GOLD); h.r(14,63,17,68,GOLD); h.q(9,65,16,65,'#5a4636')
    return auf(im, f.fertig('#1c2552'), h)

def t8():   # Spinne mit acht Beinen
    im = verlauf('#3a3358','#443b66','#2f2948'); d = ImageDraw.Draw(im); cx, cy = 26, 40; N = '#8d84b8'
    ecken = [math.radians(22.5+k*45) for k in range(8)]
    for a in ecken: d.line([(cx, cy), (cx+60*math.cos(a), cy+60*math.sin(a))], fill=hexc(N))
    for r in (13, 21, 29, 38, 47):
        for a, b in zip(ecken, ecken[1:]+ecken[:1]):
            m = (a+b)/2 if b > a else (a+b+2*math.pi)/2; P = [(cx+r*math.cos(a), cy+r*math.sin(a)), (cx+r*.84*math.cos(m), cy+r*.84*math.sin(m)), (cx+r*math.cos(b), cy+r*math.sin(b))]; d.line(P, fill=hexc(N))
    f = Feld(BW, BH); K, K2 = '#c8413a', '#97292b'
    b = Feld(BW, BH)
    for p in ([(26,38),(17,29),(10,31),(6,40)], [(26,40),(16,36),(9,40),(6,50)], [(26,43),(17,44),(12,50),(12,59)], [(26,37),(20,25),(14,20),(9,22)]): b.kurve(p, 2, K2, 1.6, m=True)
    f.e(26,45,9.4,9.6,K); f.poly([(17,48),(35,48),(32,53.5),(20,53.5)], K); f.e(26,33,7,6,K); f.e(26,47,3,4.6,GOLD); f.e(26,41,1.8,1.8,GOLD); f.kurve([(18.6,48),(21,52.4),(26,54)], 1.4, K2, m=True)
    f.q(21,30,24,33,WHITE); f.q(27,30,30,33,WHITE); f.q(23,31,24,32,INK); f.q(27,31,28,32,INK); f.q(24,36,27,36,INK); f.p(19,42,'#f58b74'); f.p(20,41,'#f58b74')
    return auf(im, b, f)

def t9():   # Katze mit neun Leben
    im = verlauf('#e8a94a','#e09a3c','#cf8530'); d = ImageDraw.Draw(im)
    for x in range(3, BW, 9):
        for y in range(4+(x % 2)*4, 60, 9): d.point([(x,y),(x+1,y),(x,y+1),(x+1,y+1)], fill=hexc('#f0bb62'))
    boden(im, 62, '#7a3a34', '#a5524a'); d.rectangle([0,66,BW,67], fill=hexc('#d9a24a'))
    f = Feld(BW, BH); K, K2 = '#2b2438', '#4a3f63'
    f.kurve([(34,62),(44,60),(46,50),(42,42),(45,36)], 4.4, K, 3.4)
    f.poly([(13,66),(15,48),(20,40),(30,40),(36,50),(38,66)], K); f.e(26,58,12.6,9,K); f.e(20,66,4.4,2.4,K); f.e(28,66,4.4,2.4,K); f.poly([(21,44),(28,44),(26,54),(23,54)], '#e8dfd0')
    f.poly([(11.6,30),(11,15.6),(21,22)], K); f.poly([(37.4,30),(38,15.6),(28,22)], K); f.poly([(13.6,24),(13,19),(17,22.4)], '#d98aa0'); f.poly([(35.4,24),(36,19),(32,22.4)], '#d98aa0')
    f.e(24.5,31,13,10.6,K); f.r(17,40,32,42.6,'#c8413a'); f.e(24.5,43.6,2.2,2.2,GOLD)
    f.q(16,28,20,32,GOLD); f.q(29,28,33,32,GOLD); f.p(16,28,K); f.p(20,28,K); f.p(16,32,K); f.p(20,32,K); f.p(29,28,K); f.p(33,28,K); f.p(29,32,K); f.p(33,32,K); f.q(18,28,18,32,INK); f.q(31,28,31,32,INK)
    f.q(23,34,26,34,'#d98aa0'); f.q(24,35,25,35,'#d98aa0'); f.q(22,37,23,37,'#8a80a0'); f.q(26,37,27,37,'#8a80a0'); f.q(12,35,15,35,'#8a80a0'); f.q(34,35,37,35,'#8a80a0'); f.q(12,37,15,37,'#8a80a0'); f.q(34,37,37,37,'#8a80a0')
    f.q(24,57,24,65,K2); f.q(16,50,16,56,K2); f.q(33,52,33,58,K2)
    return auf(im, f)

def t10():   # Der große Schlüssel
    im = verlauf('#2f5a3a','#264b31'); px = im.load()
    for j, y in enumerate(range(2, BH, 12)):
        for x in range(4+(j % 2)*7, BW, 14):
            for a, b in ((0,0),(1,0),(0,1),(1,1),(0,2),(1,2),(-1,3),(0,3),(1,3),(2,3)):
                if 0 <= x+a < BW and 0 <= y+b < BH: px[x+a, y+b] = hexc('#3b6c48')
    f = Feld(BW, BH)
    for a, b in ((19,24),(33,24),(26,14)): f.e(a,b,7.4,7.4,GOLD)
    f.e(26,22,5,5,GOLD); f.r(23.5,26,28.5,66,GOLD); f.r(26.6,30,28.5,66,GOLD2)
    for a, b in ((19,24),(33,24),(26,14)): f.e(a,b,3.6,3.6,None)
    f.r(21,31,31,34,GOLD); f.r(21,33,31,34,GOLD2); f.r(22,37,30,39,GOLD)
    f.r(28.5,51,38,55,GOLD); f.r(35,51,38,58,GOLD); f.r(28.5,60,36,64,GOLD); f.r(33,58,36,64,GOLD); f.r(28.5,54,35,55,GOLD2); f.r(28.5,63,33,64,GOLD2); f.r(21.5,66,30.5,68,GOLD)
    f.q(24,28,24,64,'#fbdc8e'); f.q(14,19,15,20,'#fbdc8e'); f.q(22,9,23,10,'#fbdc8e'); f.q(29,19,30,19,'#fbdc8e'); f.q(25,21,26,22,'#c8413a'); f.p(25,21,'#f58b74')
    b = Feld(BW, BH); b.kurve([(24,37),(17,40),(13,46)], 1.2, WHITE); b.poly([(13,43),(18,48),(18,63),(5,63),(5,48),(10,43)], '#fbf3df'); b.r(16,48,18,63,'#dcc7a2'); b.e(11.6,47,1.4,1.4,'#c8413a')
    for y in (52, 55, 58): b.r(7,y,14 if y < 58 else 11,y+1,'#8a80a0')
    return auf(im, b, f)

def t11():   # Fernrohr
    im = sterne(verlauf('#2a1f52','#3a2b6a','#5a3f86','#87589a'), 30, 11, '#8a7cc4', '#d8ccff'); huegel(im, 66, 4, '#2c1f45', 0, 26)
    f = Feld(BW, BH); st = '#a5672c'
    f.strich([(24,48),(12,70)], 3, st); f.strich([(26,48),(38,70)], 3, st); f.strich([(25,48),(25,70)], 2.4, '#7a4a22'); f.r(16,60,34,62,'#7a4a22')
    f = f.fertig(); g = Feld(BW, BH)
    u = (math.cos(math.radians(-38)), math.sin(math.radians(-38))); v = (-u[1], u[0]); P = lambda a, b: (25+u[0]*a+v[0]*b, 44+u[1]*a+v[1]*b)
    def rohr(a0, a1, b, c, h, t): g.poly([P(a0,-b),P(a1,-b),P(a1,b),P(a0,b)], c); g.poly([P(a0,-b+.6),P(a1,-b+.6),P(a1,-b+2),P(a0,-b+2)], h); g.poly([P(a0,b-1.8),P(a1,b-1.8),P(a1,b),P(a0,b)], t)
    rohr(-23,-9,3,'#e8ab2f','#fbdc8e','#a9611c'); rohr(-9,6,4.4,'#b8392f','#e2503f','#8c2428'); rohr(6,22,6,'#e8ab2f','#fbdc8e','#a9611c'); rohr(-10,-7,5,GOLD,'#fbdc8e',GOLD2); rohr(4,7,6.4,GOLD2,GOLD,'#8a4e1c'); rohr(20,24,7.4,GOLD,'#fbdc8e',GOLD2); rohr(-25,-22,4,GOLD2,GOLD,'#8a4e1c')
    g.e(25,47,3.2,3.2,'#5a4636')
    s = Feld(BW, BH); s.poly([(40.5+(6.4 if k % 2 == 0 else 2.6)*math.sin(k*math.pi/5), 11.5-(6.4 if k % 2 == 0 else 2.6)*math.cos(k*math.pi/5)) for k in range(10)], '#ffe08a'); s.q(39,10,40,11,'#ffffff')
    return auf(im, s, f, g)

def t12():   # Standuhr, es ist zwölf
    im = verlauf('#7a2f3a','#6d2833'); d = ImageDraw.Draw(im)
    for x in range(0, BW, 8): d.rectangle([x,0,x+3,BH], fill=hexc('#833642'))
    boden(im, 66, '#4a2c22', '#8a5a30', '#3a2018')
    f = Feld(BW, BH); B, B2, B3 = '#a5672c', '#7a4a22', '#c98a45'
    f.poly([(26,3),(35,9),(37,13),(15,13),(17,9)], B); f.e(26,4,2.2,2.2,GOLD); f.r(15,12,37,34,B); f.r(17,34,35,60,B2); f.r(14,59,38,69,B); f.r(14,32,38,35,B3); f.r(14,58,38,60.5,B3); f.r(35,14,37,32,B2); f.r(36,62,38,69,B2)
    f.r(19,37,33,57,'#3a2018'); f.e(26,22.6,9,9,GOLD); f.e(26,22.6,7.4,7.4,WHITE)
    f.r(25.4,37,26.6,50,GOLD); f.e(26,50,3.6,3.6,GOLD); f.e(26.6,50.6,2.4,2.4,GOLD2); f.r(17.6,62,34.4,67,B2)
    f.q(25,16,26,22,INK); f.q(25,24,26,24,GOLD2); f.q(24,23,27,23,INK); f.p(20,22,INK); f.p(31,22,INK); f.q(25,28,26,28,INK); f.p(22,18,GOLD2); f.p(29,18,GOLD2); f.p(22,26,GOLD2); f.p(29,26,GOLD2)
    f.q(20,38,20,55,'#6a4a5a'); f.q(25,49,26,49,'#fbdc8e')
    return auf(im, f)

def t13():   # Rabe mit Taler
    im = verlauf('#d8cfe6','#c6b8da','#b3a0c8'); huegel(im, 62, 6, '#9a86b4', 4, 22); boden(im, 68, '#6c5a8a', '#8a76a8')
    f = Feld(BW, BH); K, K2, K3 = '#2a2544', '#45407a', '#6f6ab0'
    f.poly([(33,48),(50,66),(46,70),(30,60)], K); f.poly([(34,52),(47,66),(45,68),(32,58)], K2)
    f.e(27,46,12.4,15,K); f.e(20,27,10,9.4,K); f.poly([(12,30),(30,26),(38,40),(16,44)], K)
    f.poly([(26,34),(37,42),(41,58),(33,59),(26,50)], K2); f.kurve([(29,42),(33,47),(37,56)], 1.3, K3); f.kurve([(28,47),(31,52),(34,57)], 1.3, K3)
    f.poly([(12.6,24),(1.6,30),(12.6,34)], '#d98a2b'); f.poly([(12.6,30),(1.6,30),(12.6,34)], '#a9611c')
    f.strich([(24,60),(24,68)], 1.8, '#a9611c'); f.strich([(31,60),(31,68)], 1.8, '#a9611c'); f.strich([(20,68),(27,68)], 1.6, '#a9611c'); f.strich([(29,68),(35,68)], 1.6, '#a9611c')
    f.poly([(20,18),(25,12),(27,20)], K); f.poly([(24,19),(30,15),(29,24)], K)
    f.q(16,24,18,26,'#fff6e3'); f.q(16,25,17,26,INK); f.kurve([(18,41),(20,44),(18,47)], 1.2, K2); f.kurve([(23,45),(25,48),(23,51)], 1.2, K2)
    m = Feld(BW, BH); m.e(6,37,4.8,4.8,GOLD); m.e(6,37,3,3,'#fbdc8e'); m.q(5,35,6,38,GOLD2)
    return auf(im, m, f)

def t14():   # Fledermaus im Abendrot
    im = verlauf('#5a2f6a','#a5486a','#e07a50','#f6b65a', y0=2); huegel(im, 68, 4, '#4a2648', 14, 18); d = ImageDraw.Draw(im)
    for x in (5, 12, 33): d.polygon([(x,66),(x+2,58),(x+4,66)], fill=hexc('#4a2648')); d.rectangle([x,65,x+4,75], fill=hexc('#4a2648'))
    f = Feld(BW, BH); K, K2, K3 = '#3a2a4e', '#2a1c3a', '#7a5a9a'
    f.poly([(26,36),(17,27),(7,22),(1.4,31),(2,45),(6,41),(10,48),(14,43),(19,50),(23,46),(26,50)], K3, m=True)
    f.strich([(24,36),(16,27.5),(7,22)], 1.8, K, m=True); f.strich([(14,29),(14,42)], 1, K, m=True); f.strich([(8,24),(6,40)], 1, K, m=True)
    f.poly([(19.6,34),(18.6,22),(25,28)], K, m=True); f.poly([(21,29),(20.6,25),(23.4,28)], '#d98aa0', m=True); f.e(26,45,6,9,K); f.e(26,47,3.6,5.6,'#6a4f86'); f.e(26,34,8,7,K); f.strich([(23.6,54),(23,57)], 1.4, K2, m=True)
    f.q(21,31,23,34,GOLD,m=True); f.q(22,32,23,33,INK,m=True); f.q(25,36,26,36,'#d98aa0'); f.q(23,38,28,38,INK); f.p(24,39,WHITE); f.p(27,39,WHITE)
    return auf(im, f)

def t15():   # Laterne
    im = verlauf('#16203f','#1b2850','#22325e'); schein(im, 26, 41, (30,'#2f3a5e'), (24,'#5a4a5a'), (18,'#a8683f'), (13,'#e8a94a')); d = ImageDraw.Draw(im)
    for y in range(-1, 14, 4): d.rectangle([25,y,26,y+1], fill=hexc('#0e1530')); d.rectangle([24,y+2,24,y+3], fill=hexc('#8a93b8')); d.rectangle([27,y+2,27,y+3], fill=hexc('#8a93b8')); d.rectangle([25,y+1,26,y+1], fill=hexc('#8a93b8'))
    f = Feld(BW, BH); E, E2 = '#5d6a86', '#3c4660'
    f.e(26,18,4.6,4.6,E); f.e(26,18,2.6,2.6,None); f.poly([(26,18),(37,29),(15,29)], E); f.poly([(26,18),(37,29),(30,29)], E2); f.r(13,28,39,31,E); f.r(13,30,39,31,E2)
    f.r(15,31,37,56,'#ffd873'); f.e(26,45,8,10,'#fff0b8'); f.r(15,31,17,56,E); f.r(35,31,37,56,E2); f.r(13,55,39,59,E); f.r(13,57.4,39,59,E2); f.r(17,59,35,61.4,E2)
    f.r(23,48,29,55,WHITE); f.r(27.4,48,29,55,'#dcc7a2'); flamme(f, 26, 36.4, 1.15); f.q(25,46,26,47,INK)
    f.q(20,31,20,54,'#8a6a3a'); f.q(31,31,31,54,'#8a6a3a'); f.q(17,34,17,42,WHITE); f.q(14,28,37,28,'#8a93b8')
    return auf(im, f)

def t16():   # Die Kellertür steht einen Spalt offen
    im = mauer(verlauf('#8a5a44','#7a4c3a'), '#5f382c', '#a06c50', bw=12, bh=7); d = ImageDraw.Draw(im)
    f = Feld(BW, BH); T = '#c9b79c'; T2 = '#a08c74'
    f.e(26,30,19,19,T); f.r(7,30,45,64,T); f.e(26,30,15,15,'#ffd873'); f.r(11,30,41,64,'#ffd873')
    for a in range(198, 360, 24): f.strich([(26+15.4*math.cos(math.radians(a)),30+15.4*math.sin(math.radians(a))),(26+18.6*math.cos(math.radians(a)),30+18.6*math.sin(math.radians(a)))], 1, T2)
    for y in (36,43,50,57): f.r(7,y,11,y+1,T2); f.r(41,y,45,y+1,T2)
    f.r(4,64,48,68,T); f.r(4,67,48,68,T2); f.r(1,68,51,73,T); f.r(1,72,51,73,T2); f.r(0,73,52,76,T2)
    g = Feld(BW, BH); H1, H2 = '#7a4a22', '#5f371b'
    g.e(26,30.5,14.4,14.8,H1); g.r(11.6,30,40.4,64,H1); g.poly([(33,10),(48,10),(48,66),(33,64)], None); g.poly([(28,14),(33,17),(33,64),(28,64)], H2)
    for x in (16,20.6,25.2): g.r(x,14,x+1,64,H2)
    g.r(11.6,28,30,31,'#4a5068'); g.r(11.6,52,30,55,'#4a5068'); g.e(28,42.5,3,3.2,GOLD); g.e(28,43,1.4,1.6,H1)
    f.r(33,58,41,64,'#f2b542')
    l = f.fertig(); im.alpha_composite(l); q = ImageDraw.Draw(im)
    for i in range(3): q.rectangle([33,24+i*11,40-(i==0)*2,24+i*11], fill=hexc('#a9611c')); 
    for i, c in enumerate(('#c8413a','#3b6ea8','#62b58a','#c8413a','#5d3f78','#3b6ea8')):
        y = 28 if i < 3 else 39; x = 34+(i % 3)*2; q.rectangle([x,y,x+1,y+6], fill=hexc(c))
    return auf(im, g)

def t17():   # Schnecke mit Haus
    im = verlauf('#cfe0a8','#b5d08c','#94b86c'); huegel(im, 58, 7, '#7da055', 20, 24); boden(im, 63, '#4f7a3a', '#6fa04e'); d = ImageDraw.Draw(im)
    for x in (3, 15, 24, 39, 47): d.line([(x,62),(x-1,58)], fill=hexc('#4f7a3a')); d.line([(x+1,62),(x+3,59)], fill=hexc('#4f7a3a'))
    f = Feld(BW, BH); K, K2 = '#e8c39a', '#c99a70'
    f.kurve([(9,40),(10,50),(14,60),(28,63),(44,64),(50,65)], 8, K, 2); f.e(9,39,6,6,K); f.kurve([(12,64),(30,66),(48,66)], 3, K2, 1.4); f.strich([(6,35),(3,25)], 1.7, K); f.strich([(11,34),(14,24)], 1.7, K); f.e(3,24,2.2,2.2,K); f.e(14.4,23,2.2,2.2,K)
    h = Feld(BW, BH); S, S2, S3 = '#c8413a', '#97292b', '#f58b74'
    h.e(31,44,16.4,16.4,S); h.e(33,47,13.4,13.4,S2); h.e(31.4,45,12.6,12.6,S); sp = [(31+r*math.cos(a), 45+r*math.sin(a)) for a, r in ((k*.5, 1.2+k*.5) for k in range(0, 24))]; h.kurve(sp, 1.7, GOLD, 2.3); h.kurve([(18,38),(23,31),(30,29.4)], 1.6, S3)
    f.q(2,23,3,24,INK); f.q(14,22,15,23,INK); f.q(5,42,8,42,'#a4523f'); f.p(4,41,'#a4523f')
    return auf(im, f, h)

def t18():   # Eule auf Büchern
    im = sterne(verlauf('#173f46','#1d4d52','#2a6260'), 18, 5, '#3f8580', '#8fd0c0', 40); boden(im, 72, '#3a2a22', '#5a4636')
    f = Feld(BW, BH); buch(f, 9,64,43,9,'#5d3f78','#7a5a9a','#432c5a',(14,36))
    E, E2, E3 = '#a5672c', '#7a4720', '#e8c08a'
    g = Feld(BW, BH); g.poly([(12,16),(14,30),(24,22)], E, m=True); g.e(26,46,15,17.4,E); g.e(26,32,14.4,13,E); g.e(26,50,9.6,12.6,E3); g.poly([(11.4,40),(16,38),(18.4,58),(13,55)], E2, m=True)
    g.e(19.6,31,6.6,6.6,E3, m=True); g.e(19.6,31,4.6,4.6,WHITE, m=True); g.poly([(24,33.6),(28,33.6),(26,39.4)], GOLD); g.poly([(20,23),(26,28.6),(32,23),(26,25)], E2)
    g.e(20.6,64,3.2,1.8,GOLD, m=True)
    for y, xs in ((44,(21,26,31)),(49,(19,23.5,28.5,33)),(54,(21,26,31)),(58.4,(23.5,28.5))):
        for x in xs: g.strich([(x-1.4,y),(x,y+1.4),(x+1.4,y)], 1, E2)
    g.q(18,29,21,33,INK,m=True); g.q(18,29,19,30,WHITE); g.q(30,29,31,30,WHITE)
    return auf(im, f, g)

def t19():   # Komet
    im = sterne(verlauf('#1a1440','#2a1c58','#432a72','#6a3f86'), 40, 19, '#6f5fb0', '#cfc6ff', 58); f = Feld(BW, BH); x, y = 17, 47
    f.poly([(x-7,y-7),(30,14),(51,-2),(56,10),(44,32),(x+7,y+7)], '#7a5ac8'); f.poly([(x-5,y-6),(34,14),(54,-4),(56,4),(40,32),(x+6,y+5)], '#e8704a'); f.poly([(x-3,y-5),(36,17),(54,0),(39,27),(x+5,y+3)], GOLD); f.poly([(x,y-4),(36,20),(46,10),(36,26),(x+4,y)], '#fff0b8')
    s = Feld(BW, BH); s.poly([(x+(13 if k % 2 == 0 else 6.6)*math.sin(k*math.pi/5-.25), y-(13 if k % 2 == 0 else 6.6)*math.cos(k*math.pi/5-.25)) for k in range(10)], '#ffe08a'); s.e(x,y,6.4,6.4,'#fff6c8'); s.q(14,45,15,47,INK); s.q(19,45,20,47,INK); s.q(16,50,18,50,'#c8413a'); s.p(15,49,'#c8413a'); s.p(19,49,'#c8413a')
    huegel(im, 70, 5, '#241640', 0, 20)
    return auf(im, f.fertig('#1a1440'), s)

def t20():   # Schatztruhe
    im = mauer(verlauf('#4a3a5e','#3e304f'), '#332643', '#5a4870'); boden(im, 60, '#2e2338', '#6a5478'); schein(im, 26, 33, (24,'#6a4f60'), (18,'#a8744f'), (12,'#e8b45a'))
    f = Feld(BW, BH); B, B2, B3 = '#8a4e24', '#653515', '#b06c34'
    f.poly([(7,20),(12,14),(40,14),(45,20),(43,36),(9,36)], B); f.poly([(10,24),(42,24),(41,36),(11,36)], '#3a2018'); f.r(12,14,15.4,24,GOLD, m=True); f.r(24,14,28,24,GOLD); f.poly([(7,20),(45,20),(45,23),(7,23)], GOLD2)
    f = f.fertig(); g = Feld(BW, BH)
    for x, y in ((14,40),(38,40),(20,36),(32,36),(26,33),(17,41),(24,40),(31,41),(35,42)): g.e(x,y,5.4,4.6,GOLD2); g.e(x,y-1,4.6,3.6,GOLD); g.e(x-.6,y-1.6,2.2,1.4,'#fbdc8e')
    e = Feld(BW, BH); e.poly([(18,34),(21,30),(25,30),(28,34),(23,40)], '#e2503f'); e.poly([(23,34),(28,34),(23,40)], '#97292b'); e.poly([(33,38),(35.4,34.6),(38,34.6),(40,38),(36.6,42)], '#62b58a')
    h = Feld(BW, BH); h.r(6,43,46,66,B); h.r(6,43,46,46,GOLD); h.r(6,45.2,46,46,GOLD2); h.r(6,53,46,54,B2); h.r(6,60,46,61,B2); h.r(6,63,46,66,GOLD2); h.r(8,46,12,66,GOLD, m=True); h.r(11,46,12,66,GOLD2); h.r(43,46,44,66,GOLD2)
    h.r(21,43,31,55,GOLD); h.r(21,53.4,31,55,GOLD2); h.e(26,47.6,1.9,1.9,INK); h.r(25.2,48,26.8,52.4,INK); h.q(14,48,19,48,B3); h.q(33,56,38,56,B3)
    return auf(im, f, g, e, h, hoch=5)

def t21():   # Mond mit Schlafmütze
    im = sterne(verlauf('#101840','#182660','#2a3f86','#4a62a8'), 44, 21, '#7f90d0', '#ffffff', 64); schein(im, 26, 44, (27,'#2f468e'), (23,'#4a62a8'))
    f = Feld(BW, BH); M, M2, M3 = '#ffe39a', '#e8b95a', '#fff6d0'
    f.e(26,45,18.4,18.4,M); f.e(23.6,42.6,15.6,15.6,M3); f.e(25,44,15.8,15.8,M); f.poly([(36,60),(42,54),(44,44),(44.4,48),(40,58),(32,63)], M2)
    for x, y, r in ((36.4,38,2.4),(39,53,1.8),(30,58.6,1.6)): f.e(x,y,r,r,M2)
    f.e(15.6,51,2.4,1.6,'#f0a07a'); f.e(33.6,51,2.4,1.6,'#f0a07a')
    c = Feld(BW, BH); R, R2 = '#6d5ac0', '#4a3a86'
    c.poly([(8.6,38),(10,29),(17,20),(28,14),(38,14),(46,22),(48,32),(45.6,33),(43,29),(43,38)], R); c.poly([(28,14),(38,14),(46,22),(48,32),(45.6,33),(41,26),(35,22),(31,18)], R2); c.kurve([(8.6,38),(17,33.6),(26,32),(35,33.6),(43.4,38)], 5, '#e2503f'); c.kurve([(9,39.6),(17,35.2),(26,33.8),(35,35.2),(43,39.6)], 1.3, '#a83232'); c.e(46.6,36,3.6,3.6,GOLD)
    for x, y in ((17,27),(26,22),(35,18),(29,29)): c.p(x,y,'#ffe39a'); c.p(x-1,y,GOLD); c.p(x+1,y,GOLD); c.p(x,y-1,GOLD); c.p(x,y+1,GOLD)
    for x in (16, 30): f.q(x,46,x+5,46,INK); f.p(x,45,INK); f.p(x+5,45,INK); f.q(x+1,47,x+4,47,INK)
    f.q(24,49,25,51,M2); f.q(22,55,28,55,'#a4523f'); f.p(21,54,'#a4523f'); f.p(29,54,'#a4523f')
    return auf(im, f, c)

def rauten(w, h, a, b):
    im = Image.new('RGBA', (w, h)); px = im.load()
    for y in range(h):
        for x in range(w): px[x, y] = hexc(a if (int((x+y*.6)//10)+int((x-y*.6+90)//10)) % 2 else b)
    return im

def fuchsnarr(A, B, C, w=BW, h=BH, **lage):
    """Der Fuchs mit der Narrenkappe: Sküs im Tarockblatt, Joker in den anderen Blättern."""
    f = Feld(w, h, **lage); f.ax = 26; O = '#e8782f'
    f.poly([(8,99),(8,76),(12,64),(22,58),(30,58),(40,64),(44,76),(44,99)], A); f.poly([(26,58),(30,58),(40,64),(44,76),(44,99),(26,99)], GOLD)
    for x in range(8, 48, 6): f.poly([(26,56),(x-1,63),(x+2,69),(x+5,63)], WHITE)
    k = Feld(w, h, **lage); k.ax = 26; k.poly([(8,42),(7,25),(20,32)], O, m=True); k.poly([(10.4,38),(10,30),(16,33.6)], '#5a2a1a', m=True)
    k.poly([(9,44),(14,32),(26,29),(38,32),(43,44),(37,54),(29,62),(23,62),(15,54)], O); k.poly([(9,44),(17,44),(23,50),(25,58),(24,62),(15,54)], WHITE, m=True); k.poly([(22,50),(30,50),(29,62),(23,62)], WHITE); k.poly([(23.4,42),(28.6,42),(30,52),(22,52)], O); k.e(26,57.6,3,2.4,INK)
    k.q(16,42,19,42,INK,m=True); k.q(17,43,19,45,INK,m=True); k.p(17,43,WHITE); k.p(32,43,WHITE); k.q(22,61,24,61,INK,m=True); k.p(21,60,INK,m=True)
    c = Feld(w, h, **lage); c.ax = 26
    c.poly([(26,34),(13,35),(11,28),(6,24),(2.6,30),(1,22),(6,15),(14,14),(22,20),(26,27)], A); c.poly([(26,34),(39,35),(41,28),(46,24),(49.4,30),(51,22),(46,15),(38,14),(30,20),(26,27)], B)
    c.poly([(16,35),(20,18),(26,5),(32,18),(36,35)], GOLD); c.poly([(26,5),(32,18),(36,35),(26,35)], GOLD2); c.kurve([(12,36.4),(26,32.6),(40,36.4)], 4, C); c.e(2.6,31.6,2.6,2.6,GOLD); c.e(49.4,31.6,2.6,2.6,GOLD); c.e(26,4.6,3,3,'#e2503f')
    c.p(2,32,INK); c.p(49,32,INK); c.p(25,3,'#f58b74')
    for x in (17, 25, 33): c.q(x, 34 if x != 25 else 32, x+1, 34 if x != 25 else 32, '#fbdc8e')
    return f, k, c

def t0(): return auf(rauten(BW, BH, '#2f8f86', '#3fa598'), *fuchsnarr('#c8413a', '#3b6ea8', '#5d3f78'))   # Sküs

TAROCKE = [t0,t1,t2,t3,t4,t5,t6,t7,t8,t9,t10,t11,t12,t13,t14,t15,t16,t17,t18,t19,t20,t21]

# ---------------------------------------------------------------- Tarockrahmen mit großer Zahl
ZAHL = {k: bitmap(v) for k, v in {
'0': "..#####..\n.#######.\n###...###\n###...###\n###...###\n###...###\n###...###\n###...###\n###...###\n###...###\n###...###\n###...###\n.#######.\n..#####..",
'1': "..###\n.####\n#####\n#####\n..###\n..###\n..###\n..###\n..###\n..###\n..###\n..###\n..###\n..###",
'2': "..#####..\n.#######.\n###...###\n###...###\n......###\n......###\n.....###.\n....###..\n...###...\n..###....\n.###.....\n###......\n#########\n#########",
'3': "..#####..\n.#######.\n###...###\n......###\n......###\n.....###.\n...####..\n...####..\n.....###.\n......###\n......###\n###...###\n.#######.\n..#####..",
'4': ".....###.\n....####.\n...#####.\n...#####.\n..###.##.\n..##.###.\n.###.###.\n.##..###.\n###..###.\n#########\n#########\n.....###.\n.....###.\n.....###.",
'5': "#########\n#########\n###......\n###......\n###......\n#######..\n########.\n......###\n......###\n......###\n......###\n###...###\n.#######.\n..#####..",
'6': "...####..\n..#####..\n.###.....\n###......\n###......\n###.###..\n########.\n###...###\n###...###\n###...###\n###...###\n###...###\n.#######.\n..#####..",
'7': "#########\n#########\n......###\n......###\n.....###.\n.....###.\n....###..\n....###..\n....###..\n...###...\n...###...\n...###...\n..###....\n..###....",
'8': "..#####..\n.#######.\n###...###\n###...###\n###...###\n.###.###.\n..#####..\n..#####..\n.###.###.\n###...###\n###...###\n###...###\n.#######.\n..#####..",
'9': "..#####..\n.#######.\n###...###\n###...###\n###...###\n###...###\n###...###\n.########\n..###.###\n......###\n......###\n.....###.\n..#####..\n..####...",
}.items()}

def narrenkappe():
    """Das Zeichen des Sküs: Er hat keine Zahl, sondern seine Kappe."""
    f = Feld(21, 16); R, B = '#c8413a', '#3b6ea8'
    f.poly([(10.5,14),(4.6,14),(4,9),(1.6,10.4),(1,6.6),(4,3),(8,5),(10.5,9)], R); f.poly([(10.5,14),(16.4,14),(17,9),(19.4,10.4),(20,6.6),(17,3),(13,5),(10.5,9)], B); f.poly([(7,13),(10.5,1),(14,13)], WHITE); f.r(4,12,17,15,'#5d3f78')
    for x in (1, 18): f.q(x,10,x+1,11,WHITE)
    f.q(6,13,6,13,GOLD); f.q(10,13,10,13,GOLD); f.q(14,13,14,13,GOLD); return f.fertig()

def tarock(nr):
    edel = nr in (0, 1, 21); farbe, tief, linie, zahl = ('#f2b542','#c47a22','#8c2428','#7a1a24') if edel else ('#46367c','#2f2358',GOLD,'#fff6e3')
    im = base(farbe, shade=tief); d = ImageDraw.Draw(im); d.rectangle([3,3,W-4,H-4], fill=hexc(linie)); im.paste(TAROCKE[nr](), (4, 4))
    ecke = Image.new('RGBA', (24, 21), (0,0,0,0)); e = ImageDraw.Draw(ecke); e.rectangle([0,0,22,19], fill=hexc(linie)); e.rectangle([0,0,21,18], fill=hexc(farbe)); ecke.putpixel((22,19), (0,0,0,0))
    if nr == 0: ecke.alpha_composite(narrenkappe(), (0, 1))
    else:
        g = [ZAHL[z] for z in str(nr)]; b = sum(len(q[0]) for q in g) + (len(g)-1); x = 1 + (20-b)//2
        for q in g: put(ecke, q, x, 2, hexc(zahl)); x += len(q[0]) + 1
    im.alpha_composite(ecke, (1, 1)); im.alpha_composite(rot(ecke), (W-25, H-22))
    # Ecken der Bildfläche mit kleinen Nägeln
    for x, y in ((W-6, 5), (5, H-6)): d.rectangle([x-1,y-1,x+1,y+1], fill=hexc(linie)); d.point((x, y), fill=hexc(WHITE))
    return im

def pferd(f, x, y, fell, tief, maehne, zaum='#c8413a'):
    """Pferdekopf mit Hals, schaut nach rechts. (x, y) liegt zwischen den Ohren."""
    P = lambda *q: [(x+a, y+b) for a, b in q]
    f.poly(P((-3.6,4),(-3,-2.6),(.4,2)), tief); f.poly(P((-7,34),(-6,20),(-4,10),(-2,3),(2,2.4),(6,6.6),(10.2,14),(11,18.4),(9,21),(6,20.6),(3,17.6),(1.4,20),(2.4,25),(5,34)), fell)
    f.poly(P((-7,34),(-5,24),(-1,21),(1.4,20),(2.4,25),(5,34)), tief); f.poly(P((3,17.6),(6,20.6),(9,21),(10.4,19.6),(6.4,17),(4,14.4),(1.6,14.6)), tief); f.poly(P((-1.4,4),(.8,-3.4),(3,3.6)), fell)
    f.kurve(P((-2.4,4),(-5,10),(-7,18),(-8.6,26),(-9,34)), 4.4, maehne, 4.8); f.kurve(P((.6,2.6),(3,4),(4.2,6.6)), 2, maehne, 1.4)
    f.strich(P((9.2,12.8),(5,18.6)), 1.2, zaum); f.strich(P((-.8,6),(1.6,11.6),(6,16.6)), 1.1, zaum)

def reiter(kleid, tief, mitte, haar, muster, fell, felltief, maehne):
    """Halbe Figur wie in karten.py, aber zu Pferd: der Reiter links, der Pferdekopf rechts."""
    h = Half(); robe(h, kleid, tief, mitte, muster); head(h, haar, young=True); h.r(12,18,25,19,INK); h.r(13,18,24,18,GOLD)
    h.r(9,5,28,8,INK); h.r(10,6,27,7,kleid); h.r(10,7,27,7,tief); h.r(13,1,24,5,INK); h.r(14,2,23,5,kleid); h.r(14,5,23,5,GOLD)      # Hut mit breiter Krempe
    h.poly([(14,5),(9,0),(5,1),(6,5),(11,7)], INK); h.poly([(13,5),(9,1),(6,2),(7,4),(11,6)], WHITE); h.p(9,3,'#cdbfa6'); h.p(11,4,'#cdbfa6')
    im = Image.new('RGBA', (38, 33), (0,0,0,0)); im.alpha_composite(h.im, (0, 0), (6, 0))
    f = Feld(38, 33); pferd(f, 26, 5, fell, felltief, maehne); f.q(28,12,29,13,INK); f.p(28,12,WHITE); f.p(35,21,INK); f.p(35,20,INK)
    im.alpha_composite(f.fertig()); z = Feld(38, 33); z.kurve([(31,23.4),(25,27.4),(16,28)], 1.2, '#c8413a'); im.alpha_composite(z.fertig(None)); z = Feld(38, 33); z.r(12,26,17,30,SKIN); im.alpha_composite(z.fertig())
    return im

REITER = {'C': ('#3b4a7a','#27325a','#e2503f','#c98a3c','knopf','#8a5530','#65391d','#3a2018'), 'S': ('#5d3f78','#432c5a','#f2b542','#2f2638','strich','#e4e0ea','#b4aec4','#8b84a6'),
          'H': ('#c8413a','#97292b','#3e8fd0','#7a4526','zick','#4a4058','#332b40','#1f1a2b'), 'D': ('#d98a2b','#a9611c','#5d3f78','#8a4a2a','raute','#b5672e','#8a481c','#f0d9a8')}
TARIF = '#e8dcf0'                       # Feld hinter den Bildkarten, passend zu den violetten Tarocken

def tarockblatt():
    cards = {k: v for k, v in french({'J': 'B', 'Q': 'D'}, panel=TARIF).items() if k[0] != 'X'}
    for s in SUITS:
        im = base(); col = hexc(COL[s][0]); court(im, reiter(*REITER[s]), '#fbf3df', TARIF); index(im, 'R', lambda im, x, y, f, s=s, col=col: put(im, PIP9[s], x, y, col, f), col); cards[s+'N'] = im
    for n in range(22): cards[f'T{n}'] = tarock(n)
    return cards

# ---------------------------------------------------------------- Schweizer Blatt
CH_FARBE = {'C': '#3d6a2c', 'S': '#24508f', 'H': '#c22f33', 'D': '#a05a10'}
CH_PIP = {
'C': ("....s....\n..ggggg..\n.gGgGgGg.\ngggggggGg\n.dlmmmmd.\n.dlmmmmd.\n..dlmmd..\n...dmd...\n....d....", {'s':'#5a3a1c','g':'#3d6a2c','G':'#6fa04e','l':'#f7d98c','m':'#dfa33c','d':'#8a5518'}),
'S': ("bbbbbbbbb\nbllwwwmmb\nbllwwwmmb\nbllwwwmmb\nblllwmmmb\nblllwmmmb\n.bllwmmb.\n..blmmb..\n...bbb...", {'b':'#1d3b70','l':'#5a9be0','m':'#2f66ad','w':'#fff6e3'}),
'H': ("..ddddd..\n.dlldrrd.\ndlllrrrrd\ndrrgGgrrd\ndddGGGddd\ndrrgGgrrd\n.drrdrrd.\n.drrdrrd.\n..dd.dd..", {'d':'#8c1f28','l':'#f58b84','r':'#d8393c','g':'#e8ab2f','G':'#fbdc6e'}),
'D': ("...ddd...\n...d.d...\n..ddddd..\n.dlLmmmd.\ndlLmmmmtd\nddddddddd\ndmmmdmmtd\n.dmdddtd.\n..ddddd..", {'d':'#7a3f0c','l':'#fff0b0','L':'#fbd35e','m':'#eeb02e','t':'#c98a1e'}),
}

def g_eichel(f, x, y, k):
    f.strich([(x,y-.6*k),(x+.16*k,y-1.05*k)], .2*k, '#5a3a1c'); f.e(x,y+.2*k,.64*k,.7*k,'#dfa33c'); f.poly([(x-.22*k,y+.8*k),(x+.22*k,y+.8*k),(x,y+1.06*k)], '#dfa33c')
    f.poly([(x+.2*k,y-.2*k),(x+.64*k,y-.1*k),(x+.6*k,y+.4*k),(x+.36*k,y+.74*k),(x+.08*k,y+.98*k),(x+.36*k,y+.3*k)], '#b87a22'); f.kurve([(x-.4*k,y+.05*k),(x-.38*k,y+.34*k),(x-.24*k,y+.58*k)], .13*k, '#f7d98c')
    f.e(x,y-.34*k,.82*k,.4*k,'#4f8238'); f.poly([(x-.82*k,y-.36*k),(x+.82*k,y-.36*k),(x+.74*k,y-.06*k),(x-.74*k,y-.06*k)], '#4f8238'); f.poly([(x-.78*k,y-.2*k),(x+.78*k,y-.2*k),(x+.7*k,y-.02*k),(x-.7*k,y-.02*k)], '#2f5522')
    for i in range(-2, 3): f.strich([(x+i*.3*k,y-.32*k),(x+i*.3*k+.08*k,y-.42*k)], .1*k, '#86b862')
    for i in (-1, 0, 1): f.strich([(x+i*.3*k-.1*k,y-.54*k),(x+i*.3*k,y-.6*k)], .09*k, '#86b862')

def g_schild(f, x, y, k):
    S = lambda q: [(x-.84*q,y-.94*q),(x+.84*q,y-.94*q),(x+.84*q,y+.02*q),(x+.62*q,y+.52*q),(x,y+1.02*q),(x-.62*q,y+.52*q),(x-.84*q,y+.02*q)]
    f.poly(S(k), '#f2b542'); f.poly(S(k*.84), '#2f66ad'); f.poly([(x-.7*k,y-.79*k),(x,y-.79*k),(x,y-.02*k),(x-.7*k,y-.02*k)], '#5a9be0'); f.poly([(x,y-.02*k),(x+.7*k,y-.02*k),(x+.52*k,y+.44*k),(x,y+.85*k)], '#5a9be0')
    f.e(x,y-.18*k,.26*k,.26*k,'#fff6e3'); f.poly([(x-.09*k,y-.06*k),(x+.09*k,y-.06*k),(x+.24*k,y+.42*k),(x-.24*k,y+.42*k)], '#fff6e3')          # Schlüsselloch der Kartenkammer

def g_rose(f, x, y, k):
    for i in range(5): a = math.radians(-54+i*72); f.poly([(x+1.06*k*math.cos(a),y+1.06*k*math.sin(a)),(x+.6*k*math.cos(a+.42),y+.6*k*math.sin(a+.42)),(x+.6*k*math.cos(a-.42),y+.6*k*math.sin(a-.42))], '#4f8238')
    for i in range(5): a = math.radians(-90+i*72); f.e(x+.54*k*math.cos(a),y+.54*k*math.sin(a),.43*k,.43*k,'#8c1f28')
    for i in range(5): a = math.radians(-90+i*72); f.e(x+.54*k*math.cos(a),y+.54*k*math.sin(a),.35*k,.35*k,'#d8393c'); f.e(x+.62*k*math.cos(a)-.06*k,y+.62*k*math.sin(a)-.07*k,.16*k,.15*k,'#f58b84')
    f.e(x,y,.36*k,.36*k,'#8c1f28'); f.e(x,y,.28*k,.28*k,'#e8ab2f'); f.e(x-.05*k,y-.06*k,.15*k,.15*k,'#fff0b0')

def g_schelle(f, x, y, k):
    f.e(x,y-.8*k,.26*k,.24*k,'#c98a1e'); f.e(x,y-.8*k,.12*k,.11*k,None); f.e(x,y+.18*k,.84*k,.82*k,'#eeb02e'); f.poly([(x+.3*k,y+.98*k),(x+.6*k,y+.76*k),(x+.84*k,y+.3*k),(x+.84*k,y),(x+.6*k,y-.36*k),(x+.62*k,y+.2*k)], '#c98a1e')
    f.kurve([(x-.58*k,y+.02*k),(x-.44*k,y-.26*k),(x-.16*k,y-.44*k)], .16*k, '#fff0b0'); f.r(x-.9*k,y+.1*k,x+.9*k,y+.28*k,'#7a3f0c'); f.r(x-.9*k,y+.1*k,x+.9*k,y+.17*k,'#b06c1c')
    f.r(x-.05*k,y+.28*k,x+.05*k,y+.8*k,INK); f.e(x,y+.78*k,.13*k,.13*k,INK); f.e(x-.34*k,y+.56*k,.1*k,.1*k,INK); f.e(x+.34*k,y+.56*k,.1*k,.1*k,INK)

GROSS = {'C': g_eichel, 'S': g_schild, 'H': g_rose, 'D': g_schelle}

def halb(a, b):
    """Kleid aus zwei Farben: links das eine, rechts das andere."""
    out = a.copy(); out.paste(b.crop((19, 0, 38, 33)), (19, 0)); return out

def gewand(kleid, tief, mitte, muster, zweit=None):
    h = Half(); robe(h, kleid, tief, mitte, muster)
    if zweit: g = Half(); robe(g, *zweit, mitte, muster); h.im = halb(h.im, g.im); h.d = ImageDraw.Draw(h.im)
    return h

def hand(f, x, y): f.r(x-2,y-1.5,x+2,y+1.5,SKIN)

def ding(f, was, x):
    """Was die Figuren in der Hand halten. x ist die Mitte, die Hand liegt bei y = 24."""
    H1, H2 = '#a5672c', '#7a4a22'
    if was == 'laterne': f.e(x,8,2.4,2.4,'#5d6a86'); f.e(x,8,1.2,1.2,None); f.poly([(x,8),(x+4,12),(x-4,12)], '#5d6a86'); f.r(x-3.4,12,x+3.4,20,'#ffd873'); f.r(x-1,14,x+1,20,'#f28c2b'); f.r(x-3.4,12,x-2.4,20,'#5d6a86'); f.r(x+2.4,12,x+3.4,20,'#3c4660'); f.r(x-4,20,x+4,22,'#3c4660')
    elif was == 'schluessel': f.e(x,6,3.8,3.8,GOLD); f.e(x,6,1.7,1.7,None); f.r(x-1,9,x+1,30,GOLD); f.r(x,10,x+1,30,GOLD2); f.r(x-2,10,x+2,11.4,GOLD); f.r(x-4,27,x,29,GOLD); f.r(x-4,30,x,32,GOLD)
    elif was == 'feder': f.poly([(x-.6,20),(x-3.6,12),(x-3,5),(x+1.6,1),(x+3.4,7),(x+2,14)], WHITE); f.poly([(x-.2,20),(x+1.6,1),(x+3.4,7),(x+2,14)], '#cdbfa6'); f.kurve([(x+1.2,2),(x,12),(x-.4,30)], 1, H1)
    elif was == 'krug': f.e(x-3.4,16,2.6,3.2,'#6f8fb8'); f.e(x-3.4,16,1.2,1.8,None); f.poly([(x-2.4,11),(x+3.6,11),(x+4,22),(x-3,22)], '#a9c0da'); f.poly([(x+1.4,11),(x+3.6,11),(x+4,22),(x+1.6,22)], '#6f8fb8'); f.e(x+.6,10.6,3.4,1.8,WHITE); f.r(x-2.6,14.4,x+3.8,15.6,'#3b6ea8')
    elif was == 'besen': f.r(x-.7,10,x+.7,33,H1); f.poly([(x-1.4,11),(x+1.4,11),(x+3.8,2),(x+1,4),(x,1),(x-1,4),(x-3.8,2)], '#d9b25e'); f.r(x-1.8,9.4,x+1.8,11.6,'#c8413a'); f.strich([(x-1,9),(x-2,4)], .7, '#a9763c'); f.strich([(x+1,9),(x+2,4)], .7, '#a9763c')
    elif was == 'spiess': f.r(x-.7,6,x+.7,33,H1); f.poly([(x,0),(x+2.2,5),(x,9),(x-2.2,5)], '#cfd8e6'); f.poly([(x,0),(x+2.2,5),(x,9)], '#93a3bd'); f.r(x-2.2,9,x+2.2,10.6,GOLD)
    elif was == 'buch': f.r(x-4,11,x+4,22,'#3b6ea8'); f.r(x+2.6,12,x+4,21,WHITE); f.r(x-4,11,x-2.6,22,'#28507f'); f.r(x-1.4,14,x+1.4,16.6,GOLD)
    elif was == 'wuerfel': f.r(x-3.4,13,x+3.4,20,WHITE); f.r(x+2.4,13,x+3.4,20,'#cdbfa6'); f.q(int(x-3),14,int(x-3),14,INK); f.q(int(x),16,int(x),16,INK); f.q(int(x-3),18,int(x-3),18,INK); f.q(int(x+1),14,int(x+1),14,INK); f.q(int(x+1),18,int(x+1),18,INK)
    elif was == 'schwert': f.poly([(x-1.3,20),(x-1.3,4),(x,1),(x+1.3,4),(x+1.3,20)], '#e6ecf4'); f.poly([(x,1),(x+1.3,4),(x+1.3,20),(x,20)], '#a9b8cf'); f.r(x-4,20,x+4,21.8,GOLD); f.r(x-.8,21.8,x+.8,27,GOLD2); f.e(x,28,1.4,1.4,GOLD)
    elif was == 'zepter': f.r(x-.8,8,x+.8,33,GOLD); f.r(x,8,x+.8,33,GOLD2); f.poly([(x,0),(x+3,4.4),(x,9),(x-3,4.4)], GOLD); f.e(x,4.4,1.3,1.5,'#c8413a')
    elif was == 'rosenstab': f.r(x-.7,8,x+.7,33,'#4f8238'); f.e(x,5,3.8,3.8,'#d8393c'); f.e(x,5,1.6,1.6,GOLD); f.poly([(x+.4,15),(x+4,12),(x+3.6,15.6)], '#6fa04e')
    elif was == 'apfel': f.e(x,18,3.8,3.8,GOLD); f.r(x-3.6,17.2,x+3.6,18.4,GOLD2); f.r(x-.7,10,x+.7,14.6,GOLD); f.r(x-2,11.2,x+2,12.4,GOLD); f.p(int(x-3),15,WHITE)
    hand(f, x, 24.5)

def fertigfigur(h, *felder):
    im = h.im
    for f in felder: im.alpha_composite(f.fertig())
    return im

def ch_under(kleid, tief, zweit, mitte, haar, muster, hut, was, hf, hf2):
    """Under: jung, zweifarbiges Wams, Zackenkragen."""
    h = gewand(kleid, tief, mitte, muster, zweit); head(h, haar, young=True); k = Feld(38, 33); g = Feld(38, 33)
    for x in range(10, 28, 4): k.poly([(19,16.6),(x-.6,18),(x+1.4,22.6),(x+3.4,18)], WHITE)
    k.r(12,17,26,18.6,WHITE)
    if hut == 'zipfel': g.poly([(11,8),(12,3),(18,.6),(26,1),(33,5),(35,12),(32.6,13),(30,8),(27,7),(27,8)], hf); g.poly([(24,1),(26,1),(33,5),(35,12),(32.6,13),(30,8),(27,7)], hf2); g.r(11,5.6,27,8.4,WHITE); g.e(33.8,14,2,2,GOLD)
    elif hut == 'helm': g.poly([(11,8),(12,3),(19,0),(26,3),(27,8)], '#cfd8e6'); g.poly([(19,0),(26,3),(27,8),(20,8)], '#93a3bd'); g.r(8,6,30,8.4,'#cfd8e6'); g.r(8,7.4,30,8.4,'#93a3bd'); g.kurve([(20,1),(26,-1),(31,2),(33,6)], 3.4, hf, 1.6)
    elif hut == 'kranz':
        g.poly([(11.4,8),(12,3),(19,1),(26,3),(26.6,8)], haar)
        for i in range(6): g.e(12+i*2.8,6-.9*math.sin(i/5*math.pi)*2,1.9,1.9,'#4f8238' if i % 2 else hf)
        for i in (0, 2, 4): g.p(int(11.5+i*2.8), round(5.4-.9*math.sin(i/5*math.pi)*2), GOLD)
    elif hut == 'schellen': g.poly([(11,8),(12,4),(17,3),(9,0),(5,5),(5,8),(8,5),(11,6)], hf); g.poly([(27,8),(26,4),(21,3),(29,0),(33,5),(33,8),(30,5),(27,6)], hf2); g.poly([(11,8),(12,3),(19,1),(19,8)], hf); g.poly([(27,8),(26,3),(19,1),(19,8)], hf2); g.r(11,6,27,8.4,GOLD); g.e(5,9,1.7,1.7,GOLD); g.e(33,9,1.7,1.7,GOLD)
    d = Feld(38, 33); ding(d, was, 5); return fertigfigur(h, k, g, d)

def ch_ober(kleid, tief, mitte, haar, muster, was, hf, hf2, feder):
    """Ober: Schnurrbart, breiter Hut mit Federn, Halskrause."""
    h = gewand(kleid, tief, mitte, muster); h.r(10,8,27,17,INK); h.r(11,8,26,16,haar); head(h, haar); h.r(16,13,21,13,haar); h.mp(15,14,haar); h.mp(16,14,haar)
    k = Feld(38, 33); k.r(10,17.6,28,20.6,WHITE)
    for x in range(10, 28, 3): k.p(x+1,19,'#cdbfa6'); k.p(x+2,18,'#cdbfa6')
    b = Feld(38, 33); b.poly([(12,6),(13,1.6),(19,.6),(25,1.6),(26,6)], hf); b.poly([(19,.6),(25,1.6),(26,6),(20,6)], hf2); b.e(19,7,11.4,2.2,hf); b.r(12.4,4.4,25.6,6,GOLD); b.r(9,7,29,8.4,hf2); b.kurve([(25,5),(20,2.6),(14,2.4),(9.6,4.6)], 2.4, feder[0], 1.6); b.kurve([(24,5),(19,3.4),(13,3.4)], .9, feder[1])
    d = Feld(38, 33); ding(d, was, 5); return fertigfigur(h, k, b, d)

def ch_koenig(kleid, tief, mitte, haar, muster, was, stein):
    """König: Bügelkrone, langer Bart, Pelz und Kette."""
    h = gewand(kleid, tief, mitte, muster); p = Feld(38, 33); p.poly([(8,19),(13,17),(25,17),(30,19),(29,24),(23,22),(15,22),(9,24)], WHITE)
    for x, y in ((10,20),(13,19),(24,19),(27,20),(11,22),(26,22)): p.p(x,y,INK)
    h.im.alpha_composite(p.fertig()); head(h, haar, beard=haar); h.r(15,17,22,21,INK); h.r(15,16,22,20,haar); h.r(17,21,20,23,INK); h.r(17,20,20,22,haar); h.r(17,14,20,14,'#a4523f')
    k = Feld(38, 33); k.poly([(11.6,7),(10,1.6),(14,3.6),(16,.4),(19,2.4),(22,.4),(24,3.6),(28,1.6),(26.4,7)], GOLD); k.r(11.4,5,26.6,8,GOLD); k.r(11.4,7,26.6,8,GOLD2); k.e(19,1.4,1.6,1.6,stein)
    k.q(14,6,15,6,stein); k.q(18,6,19,6,WHITE); k.q(22,6,23,6,stein)
    d = Feld(38, 33); ding(d, was, 33); return fertigfigur(h, k, d)

SCHWEIZ = {
 'K': {'C': ('#4f7a3a','#35562a','#c98a45','#b9b2a6','raute','zepter','#c8413a'), 'S': ('#2f66ad','#1d3b70','#f2b542','#4a3426','strich','schwert','#3e8fd0'), 'H': ('#c8413a','#8c2428','#f7e6c8','#c9702c','knopf','rosenstab','#62b58a'), 'D': ('#6d3f78','#4a2a56','#f2b542','#6a4630','zick','apfel','#c8413a')},
 'Q': {'C': ('#7a5a2e','#55401f','#6fa04e','#5a3a22','knopf','laterne','#4f7a3a','#35562a',('#f2b542','#c47a22')), 'S': ('#3b4a7a','#27325a','#5a9be0','#d9b25e','zick','schluessel','#2f66ad','#1d3b70',('#fff6e3','#cdbfa6')), 'H': ('#a8324a','#7a2036','#f2b542','#3a2a2a','raute','feder','#c8413a','#8c2428',('#62b58a','#3f8a68')), 'D': ('#d98a2b','#a9611c','#6d3f78','#b5552c','strich','krug','#6d3f78','#4a2a56',('#e2503f','#a83232'))},
 'J': {'C': ('#4f7a3a','#35562a',('#ecd08a','#c9a45a'),'#7a4a22','#c98a3c','knopf','zipfel','besen','#4f7a3a','#35562a'), 'S': ('#2f66ad','#1d3b70',('#f4e0a8','#d3b56c'),'#27325a','#5a3a2a','strich','helm','spiess','#c8413a',''),
       'H': ('#c8413a','#8c2428',('#f7e6c8','#d9bf96'),'#3f8a68','#7a4526','zick','kranz','buch','#f58b84',''), 'D': ('#6d3f78','#4a2a56',('#f7d98c','#d9aa4e'),'#c8413a','#f0c45c','raute','schellen','wuerfel','#6d3f78','#c8413a')},
}
CH_FIGUR = {'K': ch_koenig, 'Q': ch_ober, 'J': ch_under}

BANNER = {'C': ('#f7e6c0','#dcc48e','#4f7a3a'), 'S': ('#f2c14a','#d09a2a','#1d3b70'), 'H': ('#cfe6dc','#a4c9ba','#8c2428'), 'D': ('#6d3f78','#4a2a56','#f2b542')}

def banner(s):
    """Fahne an der Stange, 38×33, wie die Figuren oben und gedreht unten."""
    tuch, tief, rand = BANNER[s]; f = Feld(38, 33); f.r(4,2,6,33,'#a5672c'); f.r(5,2,6,33,'#7a4a22'); f.poly([(5,-1),(7.6,2.6),(5,5),(2.4,2.6)], GOLD)
    f.poly([(6,5),(14,3.6),(24,6),(37,4),(33,16),(37,28),(24,30),(14,27.6),(6,29)], rand); f.poly([(6,7.4),(14,6),(24,8.4),(34,7),(30.6,16),(34,25.6),(24,27.6),(14,25.2),(6,26.6)], tuch); f.poly([(24,8.4),(27,8),(26,16.4),(28,27),(24,27.6),(23,17)], tief)
    g = Feld(38, 33); GROSS[s](g, 16.4, 16.4, 8.2); im = f.fertig(); im.alpha_composite(g.fertig()); return im

BUCHST = {k: bitmap(v) for k, v in {'J': "..###\n...##\n...##\n...##\n##.##\n.###.", 'O': ".###.\n##.##\n##.##\n##.##\n##.##\n.###.", 'K': "##.##\n##.##\n####.\n####.\n##.##\n##.##", 'E': "#####\n##...\n####.\n##...\n##...\n#####", 'R': "####.\n##.##\n##.##\n####.\n##.##\n##.##"}.items()}

def joker(papier, a, b, c, grund, schrift):
    """Der Fuchs als Joker, das Wort steht senkrecht in den Ecken."""
    im = base(papier); d = ImageDraw.Draw(im); d.rectangle([4,4,55,79], fill=hexc(INK)); bild = rauten(50, 74, *grund)
    im.paste(auf(bild, *fuchsnarr(a, b, c, 50, 74, k=.7, dx=6.8, dy=9)), (5, 5))
    for y0, y1, x0, x1 in ((2,41,2,10),(42,81,49,57)): d.rectangle([x0,y0,x1,y1], fill=hexc(papier))
    d.line([(4,42),(11,42)], fill=hexc(INK)); d.line([(11,4),(11,42)], fill=hexc(INK)); d.line([(48,41),(55,41)], fill=hexc(INK)); d.line([(48,41),(48,79)], fill=hexc(INK))
    for i, z in enumerate('JOKER'): put(im, BUCHST[z], 4, 5+i*7, hexc(schrift)); put(im, BUCHST[z], W-9, H-11-i*7, hexc(schrift), True)
    return im
JOKER = {'X1': ('#c8413a','#3b6ea8','#5d3f78',('#e8b45a','#f0c87a'),'#c22f33'), 'X2': ('#5d3f78','#62a58a','#3b4a7a',('#8a94b8','#9fa8c8'),'#2f2a4a')}

def umrandet(spec):
    """Kleines Farbzeichen mit dunklem Rand, damit es sich vom Kleid abhebt."""
    zeilen = spec[0].split('\n'); b, h = len(zeilen[0])+2, len(zeilen)+2; z = Image.new('RGBA', (b, h), (0,0,0,0)); put_multi(z, spec, 1, 1); out = z.copy(); px = out.load(); q = z.load()
    for y in range(h):
        for x in range(b):
            if not q[x, y][3] and any(0 <= x+i < b and 0 <= y+j < h and q[x+i, y+j][3] for i, j in ((1,0),(-1,0),(0,1),(0,-1))): px[x, y] = hexc(INK)
    return out

def halbkarte(im, half):
    im.alpha_composite(half, (11, 9)); im.alpha_composite(rot(half), (11, 42)); d = ImageDraw.Draw(im); d.rectangle([11,41,48,42], fill=hexc(INK)); d.line([(12,41),(47,41)], fill=hexc(GOLD))

def schweizer_blatt():
    cards = {}; papier = '#fffaf0'
    for s in SUITS:
        klein = lambda im, x, y, f, s=s: put_multi(im, CH_PIP[s], x, y, f)
        for r in RANKS:
            im = base(papier)
            if r in PIPS and r != 'T':
                for cx, cy in PIPS[r]: klein(im, [16,26,36][int(cx)], 10+round(cy*13.75), cy > 2)
            elif r == 'A': f = Feld(W, H); GROSS[s](f, 30, 42, 17); im.alpha_composite(f.fertig())
            else:
                halbkarte(im, banner(s) if r == 'T' else CH_FIGUR[r](*SCHWEIZ[r][s]))
                if r != 'T': x, y = {'K': (13,7), 'Q': (39,6), 'J': (38,28)}[r]; z = umrandet(CH_PIP[s]); im.alpha_composite(z, (x, y)); im.alpha_composite(rot(z), (W-x-11, H-y-11))
            index(im, {'J': 'U', 'Q': 'O'}.get(r, r), klein, hexc(CH_FARBE[s])); cards[s+r] = im
    for k, v in JOKER.items(): cards[k] = joker(papier, *v)
    return cards

# ---------------------------------------------------------------- Italienisches Blatt: ganze Figuren statt gespiegelter
IT_FARBE = {'C': '#3d6a2c', 'S': '#24508f', 'H': '#b8282f', 'D': '#a05a10'}
IT_PIP = {
'C': ("..dddd.gg\n.dlmmmdLg\n.dlmmmdG.\n.dlmmmd..\nggdlmmd..\ngLdlmmd..\n.Gdlmmd..\n..dlmd...\n..dlmd...\n..dlmd...\n..dlmd...\n..dlmd...\n..dddd...", {'d':'#4a2c14','l':'#e0ab63','m':'#a5672c','g':'#4f8f2c','L':'#9bd45a','G':'#3b6a22'}),
'S': ("....b....\n...blb...\n..bllmb..\n..bllmb..\n..bllmb..\n..bllmb..\n..bllmb..\n..bllmb..\ndyyyyyyyd\nddddddddd\n...drd...\n...drd...\n...ddd...", {'b':'#1d3b70','l':'#a9d0f7','m':'#4f8fd8','y':'#f2b542','d':'#7a3f0c','r':'#d8393c'}),
'H': ("ddddddddd\ndyyyyyyYd\ndlrrrrrtd\ndlrrrrrtd\ndrrrrrrtd\n.drrrrtd.\n..ddddd..\n...dyd...\n...dyd...\n..dyyYd..\n.dyyyyYd.\n.ddddddd.", {'d':'#7a1a24','l':'#f58b84','r':'#d8393c','t':'#a82830','y':'#f7cf62','Y':'#d99a2b'}),
'D': ("..ddddd..\n.dlllmmd.\ndlltttmtd\ndltmdmdtd\ndltdddltd\ndmtmdmltd\ndmmdlltmd\n.dmmttmd.\n..ddddd..", {'d':'#7a3f0c','l':'#fff0b0','m':'#f2bb3a','t':'#c98a1e'}),
}

def i_stab(f, x, y, k):
    """Knorriger Holzstab mit zwei Aststümpfen und Blättern, 2k hoch."""
    P = lambda *q: [(x+a*k, y+b*k) for a, b in q]; H, HELL, TIEF, G, G2 = '#a5672c', '#dca45c', '#7a4a22', '#4f8434', '#8cc152'
    for m in (1, -1):
        o = 0 if m > 0 else .42
        f.kurve(P((m*.1,-.34+o),(m*.34,-.46+o)), .1*k, TIEF); f.poly(P((m*.3,-.4+o),(m*.34,-.62+o),(m*.52,-.8+o),(m*.72,-.86+o),(m*.7,-.62+o),(m*.56,-.44+o)), G); f.poly(P((m*.3,-.4+o),(m*.34,-.62+o),(m*.52,-.8+o),(m*.72,-.86+o)), G2)
    f.kurve(P((.05,1),(-.03,.5),(.05,0),(-.02,-.4),(.02,-.74)), .25*k, H, .5*k)
    f.kurve(P((-.02,.96),(-.1,.5),(-.04,0),(-.14,-.4),(-.1,-.8)), .07*k, HELL, .12*k); f.kurve(P((.13,.96),(.06,.5),(.17,0),(.14,-.4),(.2,-.74)), .08*k, TIEF, .1*k)
    f.kurve(P((.1,.2),(.26,.12)), .2*k, H, .18*k); f.e(x+.28*k,y+.11*k,.08*k,.11*k,'#f2d9a8'); f.kurve(P((-.1,-.5),(-.28,-.6)), .2*k, H, .18*k); f.e(x-.3*k,y-.61*k,.08*k,.11*k,'#f2d9a8')
    f.kurve(P((.02,-.12),(.06,-.04),(0,.04)), .06*k, TIEF); f.kurve(P((.02,-.9),(.08,-.84),(0,-.8)), .06*k, TIEF)

def i_schwert(f, x, y, k):
    f.poly([(x-.15*k,y+.42*k),(x-.13*k,y-.76*k),(x,y-1*k),(x+.13*k,y-.76*k),(x+.15*k,y+.42*k)], '#cfe4fa'); f.poly([(x,y+.42*k),(x,y-1*k),(x+.13*k,y-.76*k),(x+.15*k,y+.42*k)], '#5f9bdc')
    f.kurve([(x-.46*k,y+.34*k),(x-.3*k,y+.45*k),(x+.3*k,y+.45*k),(x+.46*k,y+.34*k)], .13*k, '#f2b542'); f.r(x-.08*k,y+.5*k,x+.08*k,y+.84*k,'#c8413a'); f.e(x,y+.9*k,.13*k,.12*k,'#f2b542')

def i_kelch(f, x, y, k):
    f.poly([(x-.7*k,y-.86*k),(x+.7*k,y-.86*k),(x+.64*k,y-.3*k),(x+.4*k,y+.08*k),(x-.4*k,y+.08*k),(x-.64*k,y-.3*k)], '#d8393c'); f.e(x,y-.02*k,.44*k,.2*k,'#d8393c'); f.poly([(x+.3*k,y-.86*k),(x+.7*k,y-.86*k),(x+.64*k,y-.3*k),(x+.4*k,y+.08*k),(x+.1*k,y+.18*k)], '#a82830')
    f.r(x-.12*k,y+.14*k,x+.12*k,y+.66*k,'#f2b542'); f.e(x,y+.36*k,.22*k,.12*k,'#f2b542'); f.poly([(x-.16*k,y+.6*k),(x+.16*k,y+.6*k),(x+.56*k,y+.98*k),(x-.56*k,y+.98*k)], '#f2b542'); f.poly([(x+.04*k,y+.6*k),(x+.16*k,y+.6*k),(x+.56*k,y+.98*k),(x+.2*k,y+.98*k)], '#c47a22')
    f.r(x-.74*k,y-.98*k,x+.74*k,y-.72*k,'#f7cf62'); f.r(x+.3*k,y-.98*k,x+.74*k,y-.72*k,'#d99a2b'); f.kurve([(x-.5*k,y-.58*k),(x-.46*k,y-.3*k),(x-.32*k,y-.08*k)], .1*k, '#f58b84')
    f.poly([(x,y-.6*k),(x+.18*k,y-.36*k),(x,y-.12*k),(x-.18*k,y-.36*k)], '#f7cf62')

def i_muenze(f, x, y, k):
    stern = lambda a, b: [(x+(a if i % 2 == 0 else b)*k*math.sin(i*math.pi/5), y-(a if i % 2 == 0 else b)*k*math.cos(i*math.pi/5)) for i in range(10)]
    f.e(x,y,k,k,'#c98a1e'); f.e(x-.04*k,y-.04*k,.92*k,.92*k,'#f7cf62'); f.e(x,y,.78*k,.78*k,'#c98a1e'); f.e(x+.02*k,y+.02*k,.72*k,.72*k,'#eeb02e'); f.poly(stern(.62, .27), '#8a4a12'); f.poly(stern(.44, .2), '#fff0b0')

IT_GROSS = {'C': i_stab, 'S': i_schwert, 'H': i_kelch, 'D': i_muenze}
IT_HAND = {'C': (46.5,25,13.4), 'S': (47,22,15.4), 'H': (46.5,24,9), 'D': (46.5,23,8)}     # Mitte und halbe Höhe des Zeichens in der Hand

def kopf(im, x, y, haar, **art):
    """Der Kopf der anderen Blätter, Mitte x, Haaransatz y."""
    h = Half(); head(h, haar, **art); im.alpha_composite(h.im, (x-19, y-7))

def boden_it(im): ImageDraw.Draw(im).ellipse([10,72,47,79], fill=hexc('#e6d3a6'))

def zeichen_hand(im, s, x, y):
    """Das Farbzeichen hoch in der Hand, dazu die Hand selbst bei (x, y)."""
    z = Feld(W, H); a, b, k = IT_HAND[s]; IT_GROSS[s](z, a, b + y - 37, k); im.alpha_composite(z.fertig()); f = Feld(W, H); f.r(x-2.4,y-2,x+2.4,y+2,SKIN); im.alpha_composite(f.fertig())

def fante(im, s, kleid, tief, zweit, hose, hose2, haar, hut, hut2):
    """Bube (Fante): steht und trägt sein Zeichen."""
    boden_it(im); f = Feld(W, H); f.r(22,54,28,73,hose); f.r(30,54,36,73,hose2); f.poly([(28,71),(28,76),(18,76),(18,74),(22,71)], '#7a4a22'); f.poly([(30,71),(30,76),(40,76),(40,74),(36,71)], '#7a4a22')
    k = Feld(W, H); k.kurve([(21,38),(15,45),(20,51)], 6, tief); k.poly([(20,35),(38,35),(39,46),(42,59),(38,57),(35,60),(32,57),(29,60),(26,57),(23,60),(20,57),(16,59),(19,46)], kleid); k.poly([(29,35),(38,35),(39,46),(42,59),(38,57),(35,60),(32,57),(29,60)], zweit)
    k.poly([(16,59),(19,46),(22,46),(20,57)], tief); k.r(19,46,39.4,49,GOLD); k.r(19,48,39.4,49,GOLD2); k.r(27.4,45.4,31,49.6,GOLD); k.kurve([(37,38),(42,42),(46,38)], 6, zweit); k.e(20,51,2.6,2.4,SKIN)
    for y in (39, 42): k.q(28,y,29,y,GOLD)
    b = Feld(W, H); b.poly([(18,36),(23,33),(35,33),(40,36),(36,39.6),(29,37.6),(22,39.6)], WHITE)
    auf(im, f, k, b); kopf(im, 29, 20, haar, young=True)
    m = Feld(W, H); m.poly([(19,21),(17,16),(21,11.6),(30,10.6),(38,13),(41,18),(38,21)], hut); m.poly([(30,10.6),(38,13),(41,18),(38,21),(30,21)], hut2); m.r(19,18.6,39,21,GOLD); m.kurve([(22,17),(17,13),(17,8),(21,5)], 3.8, WHITE, 1.6); m.kurve([(21.4,16),(17.4,12),(17.6,8)], .8, '#cdbfa6'); auf(im, m); zeichen_hand(im, s, 46, 37)

def cavallo(im, s, kleid, tief, zweit, hose, fell, felltief, maehne, haar, hut, hut2):
    """Reiter (Cavallo): das ganze Pferd von der Seite, es hebt einen Huf."""
    boden_it(im); HUF = '#3a2a2a'; f = Feld(W, H); f.kurve([(44,49),(49,45),(52,48),(50,51)], 4.4, maehne, 2)
    f.kurve([(36,56),(39,65),(35.6,73)], 5.4, felltief, 3.6); f.r(33,73,38,76,HUF); f.kurve([(20,56),(20.6,65),(21,73)], 5, felltief, 3.6); f.r(18.4,73,23.4,76,HUF)
    f.kurve([(41,55),(44.4,64),(41,73)], 6, fell, 3.8); f.r(38.4,73,43.6,76,HUF); f.kurve([(16,54),(8.6,58),(10.4,66)], 5.4, fell, 3.6); f.r(8.4,65,13.4,68,HUF)
    f.e(29,53,15,7.6,fell); f.e(18,51,7,7.6,fell); f.e(40,51.6,6.6,7.6,fell); f.poly([(11.4,52),(11,43),(14,35),(21,35),(28,48)], fell); f.poly([(18,59),(40,59),(42,57),(29,58.4),(16,57)], felltief)
    f.poly([(20,37),(18,43),(10,47.6),(6,47.4),(4.6,44.4),(6,41.4),(10.4,36),(15,32.4)], fell); f.poly([(4.6,44.4),(6,47.4),(10,47.6),(13.6,45.4),(9,44.4)], felltief); f.poly([(14.6,34),(14.6,28),(18.6,33.6)], fell); f.kurve([(17,33),(21.4,37),(24.4,43),(27,48)], 4.6, maehne, 4); f.kurve([(16,33),(13,35)], 2, maehne)
    f.strich([(8.6,39.6),(11,46.4)], 1.2, '#c8413a'); f.strich([(15.4,35.4),(10.4,42.6)], 1, '#c8413a'); f.q(12,38,13,39,INK); f.p(12,38,WHITE); f.q(6,44,6,44,INK)
    k = Feld(W, H); k.poly([(22.6,46),(38,46),(39,58),(21.6,58)], zweit); k.r(21.6,56.4,39,58.4,GOLD)
    c = Feld(W, H); c.poly([(33,31),(41,35),(46,42),(46.4,48),(41,46.4),(36,48)], tief); c.poly([(22.4,30),(36.6,30),(38,48),(22,48)], kleid); c.poly([(31,30),(36.6,30),(38,48),(32,48)], tief); c.r(22,44,38,46.4,GOLD); c.kurve([(31,47),(27,53),(28,61)], 6.4, hose, 5); c.poly([(25,59),(31,59),(31,66),(21.6,66),(21.6,63.6),(25,62.4)], '#7a4a22')
    a = Feld(W, H); a.kurve([(24,34),(19.6,40),(22.6,44)], 5, kleid); a.kurve([(36,34),(42,38),(46,35)], 5.4, kleid); a.e(23,45,2.2,2.2,SKIN); r = Feld(W, H); r.kurve([(11,46),(16,48),(22,45.6)], 1.1, '#c8413a')
    b = Feld(W, H); b.poly([(20,31),(24,28),(35,28),(39,31),(35,34),(29.5,32.4),(24,34)], WHITE); auf(im, f, k, c, r.fertig(None), a, b); kopf(im, 29, 16, haar, young=True)
    m = Feld(W, H); m.e(29,16,12.4,2.6,hut); m.poly([(21.6,16),(22.4,9.4),(29,7.6),(35.6,9.4),(36.4,16)], hut); m.poly([(29,7.6),(35.6,9.4),(36.4,16),(30,16)], hut2); m.r(21.6,13.4,36.4,15.4,GOLD); m.r(17.6,16.6,40.4,18,hut2); m.kurve([(34,12),(28,8),(21,5),(15.6,8)], 4, WHITE, 1.6); m.kurve([(32,11),(27,8),(20,6)], .8, '#cdbfa6'); auf(im, m); zeichen_hand(im, s, 46, 34)

def re(im, s, kleid, tief, zweit, haar, thron, thron2, stein):
    """König (Re): sitzt auf dem Thron."""
    boden_it(im); f = Feld(W, H); f.r(16,28,43,72,thron); f.r(18,30,41,70,thron2); f.poly([(16,28),(22,22),(36,22),(43,28)], thron); f.e(16.6,27,2.4,2.4,GOLD); f.e(42.4,27,2.4,2.4,GOLD); f.r(9.6,50,15,74,thron); f.r(40,50,45,74,thron); f.r(9,48,16,51.4,GOLD2); f.r(39,48,45.4,51.4,GOLD2)
    k = Feld(W, H); k.poly([(18,38),(40,38),(41,52),(44,75),(12,75),(16,52)], kleid); k.poly([(12,75),(16,52),(18,38),(21,40),(19,56),(18,75)], tief); k.poly([(44,75),(41,52),(40,38),(37,40),(38,56),(39,75)], tief); k.r(25,40,33,75,zweit)
    for y in (53, 59, 65, 71): k.poly([(29,y-2.4),(31.4,y),(29,y+2.4),(26.6,y)], GOLD)
    k.r(17,47.6,41,50,GOLD); k.poly([(12,73),(44.4,73),(44.4,76),(12,76)], WHITE); k.kurve([(19,42),(13.6,48),(19,53)], 6, kleid); k.kurve([(39,42),(44,44),(46,38)], 6, kleid); k.e(19.6,53,2.6,2.4,SKIN)
    for x in (15, 21, 27, 33, 39): k.p(x,74,INK); k.p(x+3,75,INK)
    b = Feld(W, H); b.poly([(15,38),(21,34),(37,34),(43,38),(41,43.6),(34,42),(29,45),(24,42),(17,43.6)], WHITE)
    for x, y in ((18,39),(21,37),(22,41),(36,37),(39,39),(35,41)): b.p(x,y,INK)
    auf(im, f, k, b); kopf(im, 29, 20, haar, beard=haar); d = ImageDraw.Draw(im); d.rectangle([25,31,32,36], fill=hexc(INK)); d.rectangle([25,30,32,35], fill=hexc(haar)); d.rectangle([27,36,30,38], fill=hexc(INK)); d.rectangle([27,35,30,37], fill=hexc(haar)); d.rectangle([27,27,30,27], fill=hexc('#a4523f'))
    m = Feld(W, H); m.poly([(20.4,20),(19,10),(24,14.6),(29,8),(34,14.6),(39,10),(37.6,20)], GOLD); m.r(20.4,18,37.6,21,GOLD); m.r(20.4,20,37.6,21,GOLD2)
    for x, y in ((19,10),(29,8),(39,10)): m.e(x,y,1.7,1.7,stein)
    m.q(23,18,24,19,stein); m.q(28,18,29,19,WHITE); m.q(33,18,34,19,stein); auf(im, m); zeichen_hand(im, s, 46, 37)

ITALIEN = {
 'J': {'C': ('#4f7a3a','#35562a','#f2b542','#c8413a','#f7e6c8','#7a4526','#c8413a','#97292b'), 'S': ('#2f66ad','#1d3b70','#cfd8e6','#f2b542','#2f66ad','#5a3a2a','#2f66ad','#1d3b70'),
       'H': ('#c8413a','#8c2428','#f7e6c8','#62b58a','#c8413a','#d9a24a','#3f8a68','#2c6349'), 'D': ('#d98a2b','#a9611c','#6d5ac0','#6d5ac0','#f2b542','#3a2a2a','#5d3f78','#432c5a')},
 'Q': {'C': ('#4f7a3a','#35562a','#c8413a','#f2b542','#8a5530','#65391d','#3a2018','#d9a24a','#4f7a3a','#35562a'), 'S': ('#2f66ad','#1d3b70','#f2b542','#c8413a','#e9e5ee','#b4aec4','#8b84a6','#5a3a2a','#2f66ad','#1d3b70'),
       'H': ('#c8413a','#8c2428','#62b58a','#f7e6c8','#4a4058','#332b40','#1f1a2b','#7a4526','#c8413a','#8c2428'), 'D': ('#d98a2b','#a9611c','#6d5ac0','#5d3f78','#c07a3c','#8f5424','#f3e2b8','#3a2a2a','#5d3f78','#432c5a')},
 'K': {'C': ('#4f7a3a','#35562a','#c8413a','#8a5a3a','#7a4a22','#5a3418','#c8413a'), 'S': ('#2f66ad','#1d3b70','#cfd8e6','#d8d2c8','#5d6a86','#3c4660','#3e8fd0'),
       'H': ('#c8413a','#8c2428','#3b6ea8','#c9702c','#7a2f3a','#5a1f2a','#62b58a'), 'D': ('#d98a2b','#a9611c','#5d3f78','#4a3426','#5d3f78','#432c5a','#c8413a')},
}
IT_FIGUR = {'J': fante, 'Q': cavallo, 'K': re}

def italienisches_blatt():
    cards = {}; papier = '#fffaf0'
    for s in SUITS:
        h = len(IT_PIP[s][0].split('\n')); klein = lambda im, x, y, f, s=s, h=h: put_multi(im, IT_PIP[s], x, y+9-h if f else y, f)
        for r in RANKS:
            im = base(papier)
            if r in PIPS:
                for cx, cy in PIPS[r]: put_multi(im, IT_PIP[s], [16,26,36][int(cx)], round(14.5+cy*13.75-h/2), cy > 2)
            elif r == 'A': f = Feld(W, H); IT_GROSS[s](f, *{'C': (31,43,29), 'S': (30,42,33), 'H': (30,42,20), 'D': (30,42,18)}[s]); im.alpha_composite(f.fertig())
            else: IT_FIGUR[r](im, s, *ITALIEN[r][s])
            index(im, {'J': 'B', 'Q': 'R'}.get(r, r), klein, hexc(IT_FARBE[s])); cards[s+r] = im
    for k, v in JOKER.items(): cards[k] = joker(papier, *v)
    return cards

# ---------------------------------------------------------------- Rückseiten
def rueckseite(rand, linie, muster, mitte):
    """Muster bis zum Rand, in der Mitte ein Medaillon."""
    im = base('#fbf3df'); d = ImageDraw.Draw(im); d.rectangle([3,3,W-4,H-4], fill=hexc(rand)); px = im.load()
    for y in range(5, H-5):
        for x in range(5, W-5): px[x, y] = hexc(muster(x-30 if x > 29 else 29-x, y-42 if y > 41 else 41-y))     # an beiden Achsen gespiegelt
    d.rectangle([4,4,W-5,H-5], outline=hexc(linie)); f = Feld(W, H); f.e(30,42,13,15,linie); f.e(30,42,11.4,13.4,rand); im.alpha_composite(f.fertig()); f = Feld(W, H); mitte(f); im.alpha_composite(f.fertig()); return im

def rueck_tarock():
    def muster(u, v):
        a, b = u % 12, v % 12; p, q = min(a, 12-a), min(b, 12-b)
        if p + q <= 2 and p*q == 0: return GOLD if p + q < 2 else '#c47a22'
        p, q = abs(a-6), abs(b-6)
        return '#b9a8f0' if p + q <= 1 else '#54429a' if (u + v) % 6 == 0 or (u - v) % 6 == 0 else '#3b2d6e'
    def mond(f): f.e(29,42,8,8,'#ffe39a'); f.e(32.6,39.6,7,7,None); f.poly([(34+(3.4 if k % 2 == 0 else 1.5)*math.sin(k*math.pi/5), 40-(3.4 if k % 2 == 0 else 1.5)*math.cos(k*math.pi/5)) for k in range(10)], '#fff6e3')
    return rueckseite('#2a1f52', GOLD, muster, mond)

def rueck_schweiz():
    bluete = ["..w..", ".www.", "wwgww", ".www.", "..w.."]      # kleine Bergblume
    def muster(u, v):
        j = (v+4) // 9; a, b = (u + (j % 2)*5) % 10, (v+4) % 9
        if a < 5 and b < 5 and bluete[b][a] != '.': return {'w': '#fbe9d8', 'g': GOLD}[bluete[b][a]]
        return '#a8323a' if (u + v) % 4 < 2 else '#982b34'
    return rueckseite('#6f1c26', '#fbe9d8', muster, lambda f: g_schelle(f, 30, 42, 8.4))

def rueck_italien():
    def muster(u, v):
        a, b = u % 14, v % 14; p, q = min(a, 14-a), min(b, 14-b); s, t = 7-p, 7-q
        if p + q <= 2: return '#e8ab2f' if p + q < 2 else '#a9611c'
        if s + t <= 3: return '#c8413a' if s + t < 2 else '#fbf3df' if s + t < 3 else '#1d4f8c'
        return '#2f74b8' if p + q in (6, 7) else '#1d4f8c' if p + q == 4 else '#fbf3df'
    return rueckseite('#1d3b70', '#e8ab2f', muster, lambda f: i_kelch(f, 30, 42.4, 9.6))

# ---------------------------------------------------------------- Schreiben
def T(de, en): return {'de': de, 'en': en}
ECKE = {'rank': [3.3, 3.6, 18.4, 16.6], 'suit': [5, 21.4, 15, 15.5]}      # wo Wert und Zeichen stehen, in Prozent der Karte
SETS = {
 'tarockblatt': (tarockblatt, rueck_tarock, {'name': T('Tarockblatt', 'Tarock deck'), 'for': ['tarock', 'tarot'], 'letters': {'J': 'B', 'N': 'R', 'Q': 'D', 'K': 'K'},
    'titles': {'T0': T('Sküs', 'Fool'), **{f'T{n}': T(f'Tarock {n}', f'Trump {n}') for n in range(1, 22)}}},
    {'order': [s+r for s in SUITS for r in ['2','3','4','5','6','7','8','9','T','J','N','Q','K','A']] + [f'T{n}' for n in range(1, 22)] + ['T0'], 'cols': 14}),
 'schweizer-blatt': (schweizer_blatt, rueck_schweiz, {'name': T('Schweizer Blatt', 'Swiss deck'), 'suits': {s: f'farbe-{s}.png' for s in SUITS}, 'letters': {'J': 'U', 'Q': 'O', 'K': 'K'}, 'corner': ECKE,
    'names': {'C': T('Eichel', 'Acorns'), 'S': T('Schilten', 'Shields'), 'H': T('Rosen', 'Roses'), 'D': T('Schellen', 'Bells'), 'J': T('Under', 'Under'), 'Q': T('Ober', 'Ober'), 'T': T('Banner', 'Banner')}}, {}),
 'italienisches-blatt': (italienisches_blatt, rueck_italien, {'name': T('Italienisches Blatt', 'Italian deck'), 'suits': {s: f'farbe-{s}.png' for s in SUITS}, 'letters': {'J': 'B', 'Q': 'R', 'K': 'K'}, 'corner': ECKE,
    'names': {'C': T('Stäbe', 'Batons'), 'S': T('Schwerter', 'Swords'), 'H': T('Kelche', 'Cups'), 'D': T('Münzen', 'Coins'), 'J': T('Bube', 'Jack'), 'Q': T('Reiter', 'Knight')}}, {}),
}

def farbzeichen(name, pips):
    """Kleine Bilder der Farben für Knöpfe und Hinweise, 15 × 15 Pixel wie assets/suits."""
    for s, spec in pips.items():
        gross = Image.new('RGBA', (40, 40), (0,0,0,0)); put_multi(gross, spec, 10, 10); teil = gross.crop(gross.getbbox()); im = tile(paper='#fffaf0')
        im.alpha_composite(teil, ((15-teil.width+1)//2, max(0, (14-teil.height+1)//2))); im.save(os.path.join(ROOT, 'packs', 'cards', name, f'farbe-{s}.png'))

def uebersicht(blaetter, ziel):
    """Alle Karten eines Sets samt Rückseite in einem Bild."""
    cards, bk, order, cols = blaetter; n = len(order) + 1; im = Image.new('RGBA', (cols*63+3, math.ceil(n/cols)*87+3), hexc('#17564c'))
    for i, c in enumerate([cards[k] for k in order] + [bk]): im.alpha_composite(c, (3+i % cols*63, 3+i//cols*87))
    im.resize((im.width*2, im.height*2), Image.NEAREST).save(ziel)

if __name__ == '__main__':
    for name, (zeichne, ruecken, manifest, art) in SETS.items():
        cards, bk = zeichne(), ruecken(); write(name, manifest, cards, bk, exact=True, **art)
        if 'suits' in manifest: farbzeichen(name, {'schweizer-blatt': CH_PIP, 'italienisches-blatt': IT_PIP}[name])
        if len(sys.argv) > 1: uebersicht((cards, bk, art.get('order') or [s+r for s in SUITS for r in RANKS] + ['X1', 'X2'], art.get('cols', 13)), os.path.join(sys.argv[1], f'{name}.png'))
