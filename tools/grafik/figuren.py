#!/usr/bin/env python3
"""Zeichnet Gegnerfiguren, Spieler-Avatare, Münzen und App-Symbole als Pixelgrafik."""
import json, os
from PIL import Image, ImageDraw
from karten import hexc, INK, GOLD, GOLD2, WHITE, SKIN, SKIN2, PIP9, PIP7, put, big_shape, shaded, bitmap, back
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')

class P:
    def __init__(s, bg, bg2, n=32):
        s.n = n; s.im = Image.new('RGBA', (n, n), hexc(bg)); s.d = ImageDraw.Draw(s.im)
        for y in range(n):
            for x in range(n):
                if (x + y) % 8 < 4: s.im.putpixel((x, y), hexc(bg2))
    def r(s, x0, y0, x1, y1, c): s.d.rectangle([x0, y0, x1, y1], fill=hexc(c))
    def m(s, x0, y0, x1, y1, c): s.r(x0, y0, x1, y1, c); s.r(31-x1, y0, 31-x0, y1, c)
    def e(s, x0, y0, x1, y1, c): s.d.ellipse([x0, y0, x1, y1], fill=hexc(c))
    def me(s, x0, y0, x1, y1, c): s.e(x0, y0, x1, y1, c); s.e(31-x1, y0, 31-x0, y1, c)
    def poly(s, pts, c): s.d.polygon(pts, fill=hexc(c))
    def mpoly(s, pts, c): s.poly(pts, c); s.poly([(31-x, y) for x, y in pts], c)
    def p(s, x, y, c): s.im.putpixel((x, y), hexc(c))
    def mp(s, x, y, c): s.p(x, y, c); s.p(31-x, y, c)

def body(q, c, c2, col=None):
    q.poly([(2,31),(3,27),(9,23),(22,23),(28,27),(29,31)], INK); q.poly([(3,31),(4,28),(10,24),(21,24),(27,28),(28,31)], c)
    q.mpoly([(3,31),(4,28),(7,26),(7,31)], c2)
    q.r(13,21,18,25,INK); q.r(14,21,17,25,SKIN2)
    if col: q.mpoly([(10,24),(15,30),(14,31),(9,26)], col)

def face(q, skin=SKIN, shade=SKIN2, y=8):
    q.r(8,y,23,21,INK); q.r(9,y-1,22,22,INK); q.r(9,y,22,21,skin); q.r(10,22,21,22,INK); q.r(9,20,22,21,shade)
    q.r(7,13,7,16,INK); q.r(24,13,24,16,INK); q.r(8,13,8,16,shade); q.r(23,13,23,16,shade)

def eyes(q, y=14, c=INK): q.m(12,y,12,y+1,c)
def nose(q, y=16, c=SKIN2): q.r(15,y-1,15,y+1,c); q.r(15,y+1,17,y+1,c)

def erna():
    q = P('#6d4a7a','#643f72'); body(q,'#4f8f86','#3b6e68',WHITE); G='#d8d5e0'; G2='#aaa6ba'
    q.e(10,0,21,8,INK); q.e(11,1,20,7,G); q.e(6,4,25,20,INK); q.e(7,5,24,19,G); face(q,y=10); q.r(9,9,22,10,G); q.m(9,11,10,12,G); q.r(12,2,15,2,G2); q.r(10,7,20,7,G2)
    q.r(9,13,14,17,INK); q.r(17,13,22,17,INK); q.r(10,14,13,16,'#d9f0ff'); q.r(18,14,21,16,'#d9f0ff'); q.r(15,14,16,14,INK); q.r(12,14,12,16,INK); q.r(19,14,19,16,INK)
    q.r(13,19,18,19,'#b5483f'); q.p(12,18,'#b5483f'); q.p(19,18,'#b5483f'); q.mp(10,18,'#eb9a84'); q.r(15,24,16,25,GOLD); return q.im
def fiete():
    q = P('#2f6d8f','#29617f'); body(q,'#27325a','#1b2342',GOLD); face(q,'#e8ad84','#c98660'); B='#f3efe6'; B2='#cbc4b6'
    eyes(q,13); q.m(11,11,13,11,B); nose(q,15,'#c98660'); q.r(8,17,23,24,INK); q.r(9,17,22,23,B); q.r(11,24,20,26,INK); q.r(12,24,19,25,B); q.r(13,18,18,18,'#8d3d33'); q.m(10,20,10,22,B2); q.r(15,21,15,24,B2)
    q.r(6,7,25,10,INK); q.r(7,8,24,9,'#1b2342'); q.r(7,2,24,7,INK); q.r(8,3,23,6,WHITE); q.r(8,6,23,7,'#27325a'); q.r(14,4,17,7,GOLD); q.r(15,5,16,6,GOLD2)
    q.r(23,18,29,19,INK); q.r(24,18,27,18,GOLD2); q.r(27,15,30,19,INK); q.r(28,16,29,18,'#8a4e1c'); return q.im
def wilma():
    q = P('#8a4a3a','#7d4234'); body(q,'#e8dfd0','#c9bda8','#c8413a'); H='#c2502a'; H2='#94371b'
    q.e(9,0,22,9,INK); q.e(10,1,21,8,H); q.e(5,5,26,22,INK); q.e(6,6,25,21,H); face(q,y=10); q.poly([(9,9),(22,9),(22,13),(18,10),(9,13)],H); q.r(11,3,15,3,H2)
    eyes(q); q.mp(11,13,INK); nose(q); q.r(13,19,18,19,'#d2362f'); q.r(14,20,17,20,'#d2362f'); q.mp(10,17,'#eb9a84'); q.mp(10,18,'#eb9a84'); q.m(7,18,7,20,GOLD); return q.im
def ben():
    q = P('#3c8a5c','#357d53'); body(q,'#e2503f','#b0342a'); H='#7a4a26'
    q.r(7,8,24,16,INK); q.r(8,8,23,15,H); face(q,y=10); eyes(q); nose(q); q.r(13,19,18,19,'#a4523f'); q.r(14,19,17,19,WHITE); q.mp(10,17,'#e39a78'); q.mp(12,18,'#d98c68')
    q.r(6,3,25,10,INK); q.r(7,4,24,9,'#3e8fd0'); q.r(8,3,23,3,'#3e8fd0'); q.r(20,8,30,11,INK); q.r(20,9,29,10,'#2a6699'); q.r(13,5,18,8,GOLD); q.r(15,6,16,7,'#e2503f'); return q.im
def hilde():
    q = P('#c57a9a','#b96f8f'); body(q,'#7a5aa0','#5d4280',WHITE); H='#e8c66a'
    q.e(5,6,26,22,INK); q.e(6,7,25,21,H); face(q,y=9); q.r(9,9,22,11,H); eyes(q); nose(q); q.r(13,18,18,18,'#c8403c'); q.r(14,19,17,19,'#c8403c'); q.mp(10,17,'#f0a08c')
    q.e(2,5,29,11,INK); q.e(3,6,28,10,'#62b58a'); q.r(8,1,23,7,INK); q.r(9,2,22,7,'#62b58a'); q.r(9,6,22,7,'#e8dfd0'); q.r(18,0,23,5,INK); q.r(19,1,22,4,'#e2503f'); q.r(20,2,21,3,GOLD); return q.im
def null():
    q = P('#4a4a6a','#42425f'); body(q,'#4a3b32','#33281f',WHITE); face(q,'#f0cba8','#d3a47e',y=5); q.m(7,10,9,17,INK); q.m(8,11,8,16,'#b9b2a6'); q.r(11,6,14,6,WHITE)
    eyes(q,13); q.m(11,11,13,11,'#b9b2a6'); q.r(17,11,22,17,INK); q.r(18,12,21,16,'#d9f0ff'); q.r(19,13,19,15,INK); q.r(22,17,22,24,GOLD); nose(q,15,'#d3a47e'); q.r(11,18,20,18,'#b9b2a6'); q.m(10,17,11,17,'#b9b2a6'); q.r(14,20,17,20,'#a4523f')
    q.r(13,25,18,27,INK); q.m(13,25,14,27,'#c8413a'); q.r(15,26,16,26,'#c8413a'); return q.im
def mau():
    q = P('#d98a2b','#cc7f24'); K='#2b2438'; K2='#423856'
    q.poly([(4,31),(6,24),(25,24),(27,31)],INK); q.poly([(5,31),(7,25),(24,25),(26,31)],K); q.mpoly([(5,11),(6,1),(14,7)],INK); q.mpoly([(6,10),(7,3),(12,7)],K2); q.mpoly([(7,8),(8,5),(10,7)],'#d98aa0')
    q.e(4,6,27,25,INK); q.e(5,7,26,24,K); q.me(8,11,14,17,GOLD); q.m(11,12,11,16,INK); q.r(14,18,17,18,'#d98aa0'); q.r(15,19,16,19,'#d98aa0'); q.m(13,20,14,20,WHITE); q.mp(12,19,WHITE); q.m(5,18,9,18,'#8a80a0'); q.m(5,20,9,20,'#8a80a0')
    q.r(9,25,22,26,'#e2503f'); q.r(14,25,17,28,INK); q.r(15,26,16,27,GOLD); return q.im
def karl():
    q = P('#1f4a57','#1b424e'); M='#a9b8c6'; M2='#75879a'
    q.poly([(3,31),(4,26),(27,26),(28,31)],INK); q.poly([(4,31),(5,27),(26,27),(27,31)],M2); q.r(13,22,18,27,INK); q.r(14,22,17,27,M2); q.r(15,0,16,5,INK); q.r(14,0,17,2,'#e2503f')
    q.r(5,4,26,23,INK); q.r(6,5,25,22,M); q.r(6,20,25,22,M2); q.r(3,10,5,16,INK); q.r(26,10,28,16,INK); q.r(4,11,4,15,GOLD); q.r(27,11,27,15,GOLD)
    q.r(8,8,23,15,INK); q.r(9,9,22,14,'#123a36'); q.m(11,10,13,13,'#62d59a'); q.m(12,11,12,12,WHITE); q.r(10,17,21,19,INK)
    for x in range(11, 21, 2): q.r(x,18,x,18,'#62d59a')
    q.mp(7,6,M2); q.mp(7,21,INK); return q.im

def graefin():
    q = P('#2f3f6a','#2a3960'); body(q,'#7a2342','#571730'); H='#2b2030'; H2='#4a3850'
    q.mpoly([(3,30),(4,20),(9,24),(12,30)],INK); q.mpoly([(4,28),(5,21),(9,25),(11,29)],WHITE); q.e(7,0,24,12,INK); q.e(8,1,23,11,H); q.e(6,5,25,20,INK); q.e(7,6,24,19,H); face(q,'#f3d3ba','#d8a98e',y=9); q.poly([(9,8),(22,8),(22,11),(16,9),(15,9),(9,11)],H); q.r(11,3,14,3,H2)
    q.r(9,5,22,7,INK); q.r(10,6,21,6,GOLD); q.mp(12,4,GOLD); q.mp(12,5,GOLD); q.r(15,2,16,5,GOLD); q.r(15,3,16,4,'#d2362f'); q.m(11,12,13,12,H); eyes(q,14); q.mp(11,13,INK); nose(q,16,'#d8a98e'); q.r(13,19,17,19,'#a02a3a'); q.p(18,18,'#a02a3a'); q.mp(7,18,'#d9f0ff'); q.mp(7,19,'#d9f0ff')
    q.m(11,24,12,25,'#f4eee0'); q.r(13,26,18,27,'#f4eee0'); q.r(15,28,16,29,'#d2362f'); return q.im
def schweiger():
    q = P('#27503f','#234838'); K='#3a3152'; K2='#292240'; D='#120d1e'
    q.poly([(1,31),(3,25),(9,21),(22,21),(28,25),(30,31)],INK); q.poly([(2,31),(4,26),(10,22),(21,22),(27,26),(29,31)],K); q.mpoly([(2,31),(4,26),(7,24),(8,31)],K2)
    q.poly([(4,24),(5,10),(11,2),(16,0),(20,2),(26,10),(27,24),(20,29),(11,29)],INK); q.poly([(5,23),(6,10),(12,3),(16,1),(19,3),(25,10),(26,23),(20,28),(11,28)],K); q.poly([(16,1),(19,3),(25,10),(26,23),(23,25),(22,12)],K2)
    q.e(8,7,23,27,INK); q.e(9,8,22,26,D); q.m(11,14,13,15,GOLD2); q.m(12,14,13,14,'#ffe9a8'); q.m(10,13,10,13,GOLD2)
    q.r(14,27,17,31,INK); q.r(15,27,16,30,GOLD); q.r(20,24,29,31,INK); q.poly([(21,25),(24,24),(28,26),(26,31),(21,31)],WHITE); q.r(23,27,24,29,'#d2362f'); return q.im
def colette():
    q = P('#7a3f8a','#70397f'); body(q,'#f0ebe2','#c9c2b6'); H='#1f2f4a'; H2='#35507a'; q.mpoly([(8,31),(9,25),(13,29),(13,31)],'#1b1b2a')
    q.r(5,6,26,20,INK); q.e(5,2,26,18,INK); q.r(6,7,25,19,H); q.e(6,3,25,17,H); face(q,'#b87a52','#925a38',y=10); q.r(9,9,22,11,H); q.r(10,5,13,5,H2)
    q.r(3,8,28,12,INK); q.r(4,9,27,11,'#2fae74'); q.r(5,9,12,9,'#9be8bf'); q.r(8,7,23,8,INK); q.r(8,8,23,8,'#e8b04a'); eyes(q,15); q.mp(11,14,INK); nose(q,17,'#925a38'); q.r(13,20,18,20,'#d2362f'); q.r(14,20,16,20,WHITE); q.m(7,17,7,19,GOLD)
    q.r(12,24,19,27,INK); q.m(12,24,14,27,'#d2362f'); q.r(15,25,16,26,'#ff8a78'); return q.im
def zoe():
    q = P('#2b4c86','#264478'); body(q,'#2b2438','#1b1628','#f2b542'); H='#3f9a86'; q.r(6,5,25,22,INK); q.r(7,6,24,21,H); q.r(8,2,20,7,INK); q.r(9,3,19,7,H); face(q,'#c98a5e','#a56a44',y=10); q.poly([(9,9),(22,9),(22,12),(12,12),(9,15)],H)
    q.r(8,13,23,17,INK); q.r(10,14,14,16,'#e2503f'); q.r(17,14,21,16,'#e2503f'); q.p(11,14,WHITE); q.p(18,14,WHITE); nose(q,18,'#a56a44'); q.r(14,20,19,20,WHITE); q.p(13,19,INK); return q.im
def murmel(c, light, dark, n=24):
    im = Image.new('RGBA', (n, n), (0,0,0,0)); d = ImageDraw.Draw(im); d.ellipse([1,1,n-2,n-2], fill=hexc(INK)); d.ellipse([2,2,n-3,n-3], fill=hexc(c)); d.pieslice([2,2,n-3,n-3], 20, 110, fill=hexc(dark)); d.ellipse([4,4,n-6,n-6], fill=hexc(c)); d.arc([7,5,n-3,n-6], 100, 250, fill=hexc(light), width=2); d.rectangle([7,6,9,8], fill=hexc(WHITE)); return im

# --- Avatare (Tiere) ------------------------------------------------------
def fuchs():
    q = P('#2c6b52','#275f49'); F='#e07a2f'; F2='#b65818'
    q.mpoly([(4,14),(4,2),(13,8)],INK); q.mpoly([(5,12),(5,4),(11,8)],F); q.mpoly([(6,10),(6,6),(9,8)],'#4a2a2e'); q.poly([(3,14),(9,7),(22,7),(28,14),(24,22),(16,29),(15,29),(7,22)],INK); q.poly([(4,14),(10,8),(21,8),(27,14),(23,21),(16,28),(15,28),(8,21)],F)
    q.mpoly([(4,14),(13,19),(15,28),(8,21)],WHITE); q.m(11,14,12,16,INK); q.r(14,25,17,28,INK); q.m(10,12,12,12,F2); return q.im
def eule():
    q = P('#3b3a6a','#34335f'); B='#8a5a34'; B2='#6a4224'
    q.mpoly([(5,12),(5,2),(13,6)],INK); q.mpoly([(6,10),(6,4),(11,6)],B2); q.e(4,5,27,31,INK); q.e(5,6,26,30,B); q.me(5,9,15,19,INK); q.me(6,10,14,18,'#f3e3bd'); q.me(8,12,12,16,GOLD); q.m(10,13,11,15,INK); q.poly([(14,17),(17,17),(16,22),(15,22)],INK); q.r(15,17,16,20,'#e2853f')
    for y in (23,26): 
        for x in range(11,21,3): q.r(x,y,x+1,y,'#d9b98a')
    return q.im
def baer():
    q = P('#b5553a','#a94d33'); B='#6b4430'; q.me(3,3,12,12,INK); q.me(4,4,11,11,B); q.me(6,6,9,9,'#c08a62'); q.e(4,5,27,28,INK); q.e(5,6,26,27,B); q.e(9,15,22,26,INK); q.e(10,16,21,25,'#c08a62'); q.m(10,12,11,14,INK); q.r(13,17,18,19,INK); q.r(15,20,16,22,INK); q.r(13,23,18,23,INK); q.p(14,17,WHITE); return q.im
def frosch():
    q = P('#7a4a8a','#70427f'); G='#6fb04a'; G2='#4d8a33'; q.me(3,3,13,13,INK); q.me(4,4,12,12,G); q.me(6,6,10,10,WHITE); q.m(8,7,9,9,INK); q.e(2,9,29,29,INK); q.e(3,10,28,28,G); q.e(7,21,24,28,'#c5e08a'); q.r(7,19,24,19,INK); q.mp(6,18,INK); q.m(14,15,14,15,G2); q.mp(7,16,'#f0a08c'); q.mp(8,16,'#f0a08c'); return q.im
def hase():
    q = P('#3e8fd0','#3783c1'); W='#efe9f2'; W2='#cfc5d8'; q.m(8,0,13,13,INK); q.m(9,1,12,13,W); q.m(10,2,11,10,'#e8a0b0'); q.e(5,9,26,29,INK); q.e(6,10,25,28,W); q.m(10,16,11,18,INK); q.mp(10,16,WHITE); q.r(14,20,17,21,'#e8788e'); q.r(15,22,16,22,INK); q.m(13,23,14,23,INK); q.r(14,24,17,26,WHITE); q.r(15,24,15,26,W2); q.mp(8,20,'#f3b6c0'); q.mp(9,20,'#f3b6c0'); return q.im
def rabe():
    q = P('#d9b34a','#cfa840'); K='#2a2a44'; K2='#45456e'; q.e(5,3,26,27,INK); q.e(6,4,25,26,K); q.poly([(6,31),(8,22),(23,22),(25,31)],K); q.me(8,10,14,16,WHITE); q.m(11,12,12,14,INK); q.poly([(11,16),(20,16),(16,26),(15,26)],INK); q.poly([(12,17),(19,17),(16,24),(15,24)],'#8d97a8'); q.r(14,5,20,6,K2); q.r(13,1,15,4,INK); q.r(17,0,18,4,INK); return q.im
def igel():
    q = P('#8a9a4a','#7f8f42'); S='#6a4a34'; 
    for i in range(0, 32, 4): q.poly([(i-2,14),(i+1,0 if 8<i<24 else 5),(i+4,14)],INK)
    q.e(3,4,28,27,INK); q.e(4,5,27,26,S); 
    for x,y in [(8,9),(12,6),(16,8),(20,6),(24,10),(6,14),(25,15)]: q.r(x,y,x,y+2,'#b58a5c')
    q.e(8,11,23,28,INK); q.e(9,12,22,27,'#f0d2a8'); q.m(12,16,12,18,INK); q.r(14,20,17,22,INK); q.p(15,20,WHITE); q.r(14,24,17,24,'#a4523f'); return q.im
def drache():
    q = P('#8c2f3f','#822939'); G='#3f9a86'; G2='#2a7262'; q.mpoly([(7,9),(3,0),(12,6)],INK); q.mpoly([(8,8),(5,2),(11,6)],GOLD); q.e(5,5,26,24,INK); q.e(6,6,25,23,G); q.e(7,16,24,30,INK); q.e(8,17,23,29,'#5fc0a8'); q.m(10,11,12,14,GOLD); q.m(11,11,11,14,INK); q.m(12,20,13,21,G2); q.r(11,25,20,25,INK); q.m(12,26,12,27,WHITE); q.r(14,7,17,9,G2); return q.im

CHAR = [
 ('ben','Ben',ben,1,{'de':'Hat die Regeln gestern gelernt. Fast alle.','en':'Learned the rules yesterday. Most of them.'},
  {'start':[{'de':'Darf ich mischen?','en':'Can I shuffle?'},{'de':'Ich hab geübt!','en':'I practised!'}],'trick':[{'de':'Wow, meiner!','en':'Wow, mine!'}],'win':[{'de':'Ich hab echt gewonnen?','en':'I actually won?'}],'lose':[{'de':'Nochmal, nochmal!','en':'Again, again!'}]}),
 ('hilde','Tante Hilde',hilde,1,{'de':'Spielt wegen des Kuchens mit.','en':'Mostly here for the cake.'},
  {'start':[{'de':'Noch jemand Käsekuchen?','en':'Anyone for cheesecake?'}],'trick':[{'de':'Ach, wie nett!','en':'Oh, how nice!'}],'win':[{'de':'Huch, war das gut?','en':'Oh my, was that good?'}],'lose':[{'de':'Hauptsache gemütlich.','en':'As long as it is cosy.'}]}),
 ('fiete','Käpt’n Fiete',fiete,2,{'de':'Reizt gern hoch. Meistens zu hoch.','en':'Likes to bid high. Usually too high.'},
  {'start':[{'de':'Moin. Leinen los!','en':'Ahoy. Cast off!'}],'trick':[{'de':'An Bord damit!','en':'Bring it aboard!'}],'win':[{'de':'Volle Fahrt voraus!','en':'Full steam ahead!'}],'lose':[{'de':'Schiet ook.','en':'Well, blow me down.'}]}),
 ('wilma','Wirtin Wilma',wilma,2,{'de':'Hat hinter dem Tresen alles gesehen.','en':'Has seen it all from behind the bar.'},
  {'start':[{'de':'Eine Runde geht aufs Haus.','en':'First round is on the house.'}],'trick':[{'de':'Das schreib ich an.','en':'Putting that on the tab.'}],'win':[{'de':'Letzte Runde, meine Runde!','en':'Last orders, my order!'}],'lose':[{'de':'Dafür zahlst du den Deckel.','en':'You are paying the tab, then.'}]}),
 ('mau','Kater Mau',mau,2,{'de':'Legt die Pfote auf jeden Stich.','en':'Puts a paw on every trick.'},
  {'start':[{'de':'Mrrr.','en':'Purr.'}],'trick':[{'de':'Miau.','en':'Meow.'}],'win':[{'de':'Schnurrrr.','en':'Purrrr.'}],'lose':[{'de':'Fauch!','en':'Hiss!'}]}),
 ('erna','Oma Erna',erna,3,{'de':'Vergisst Geburtstage, aber keine Karte.','en':'Forgets birthdays, never a card.'},
  {'start':[{'de':'Na dann, zeigt mal her.','en':'Go on then, show me.'}],'trick':[{'de':'Der ist meiner, Kindchen.','en':'That one is mine, dear.'}],'win':[{'de':'Gelernt ist gelernt.','en':'Practice pays.'}],'lose':[{'de':'Das üben wir noch mal.','en':'We shall try that again.'}]}),
 ('null','Professor Null',null,3,{'de':'Rechnet mit allem. Auch mit dir.','en':'Counts on everything. Even you.'},
  {'start':[{'de':'Interessante Ausgangslage.','en':'An interesting position.'}],'trick':[{'de':'Wie berechnet.','en':'As calculated.'}],'win':[{'de':'Quod erat demonstrandum.','en':'Quod erat demonstrandum.'}],'lose':[{'de':'Statistisch gesehen Pech.','en':'Statistically, bad luck.'}]}),
 ('karl','KARL-32',karl,3,{'de':'Baujahr 1984, 32 Kilobyte, eins pro Karte.','en':'Built 1984, 32 kilobytes, one per card.'},
  {'start':[{'de':'BEREIT.','en':'READY.'}],'trick':[{'de':'STICH GESPEICHERT.','en':'TRICK SAVED.'}],'win':[{'de':'SIEG = WAHR','en':'WIN = TRUE'}],'lose':[{'de':'FEHLER IN ZEILE 10','en':'ERROR IN LINE 10'}]}),
 ('graefin','Gräfin Viktoria',graefin,4,{'de':'Verliert höchstens beim Krocket.','en':'Loses at croquet, if ever.'},
  {'start':[{'de':'Sie dürfen ausspielen. Falls Sie sich trauen.','en':'You may lead. If you dare.'}],'trick':[{'de':'Wie aufmerksam von dir.','en':'How thoughtful of you.'}],'win':[{'de':'Der Tee ist noch warm.','en':'The tea is still warm.'}],'lose':[{'de':'Bemerkenswert. Noch eine Partie.','en':'Remarkable. Another game.'}]}),
 ('schweiger','Der Schweiger',schweiger,4,{'de':'Sein Gesicht kennt niemand. Seine Siege schon.','en':'Nobody knows the face. Everybody knows the wins.'},
  {'start':[{'de':'…','en':'…'}],'trick':[{'de':'… meiner.','en':'… mine.'}],'win':[{'de':'… wie immer.','en':'… as always.'}],'lose':[{'de':'… oh.','en':'… oh.'}]}),
 ('colette','Croupière Colette',colette,4,{'de':'Hat jede Karte schon tausendmal ausgeteilt.','en':'Has dealt every card a thousand times.'},
  {'start':[{'de':'Nichts geht mehr. Los!','en':'No more bets. Go!'}],'trick':[{'de':'Den hab ich kommen sehen.','en':'Saw that one coming.'}],'win':[{'de':'Das Haus gewinnt.','en':'The house wins.'}],'lose':[{'de':'Chapeau!','en':'Chapeau!'}]})
]
SHORT = {'hilde':'Hilde','fiete':'Fiete','wilma':'Wilma','mau':'Mau','erna':'Erna','null':'Null','graefin':'Viktoria','schweiger':'Schweiger','colette':'Colette'}
ANIMALS = [('fuchs',fuchs),('eule',eule),('baer',baer),('frosch',frosch),('hase',hase),('rabe',rabe),('igel',igel),('drache',drache)]

# --- Münzen ---------------------------------------------------------------
def coin(c, light, dark, sign, col, n=24):
    im = Image.new('RGBA', (n, n), (0,0,0,0)); d = ImageDraw.Draw(im)
    d.ellipse([1,2,n-2,n-1], fill=hexc(INK)); d.ellipse([1,0,n-2,n-3], fill=hexc(INK)); d.ellipse([2,3,n-3,n-2], fill=hexc(dark)); d.ellipse([2,1,n-3,n-4], fill=hexc(c))
    d.arc([3,2,n-4,n-5], 150, 290, fill=hexc(light)); d.ellipse([5,4,n-6,n-7], outline=hexc(dark)); 
    put(im, sign, (n-len(sign[0]))//2, (n-3-len(sign))//2+1, hexc(col)); return im
def chip(c, c2, dark, n=24):
    im = Image.new('RGBA', (n, n), (0,0,0,0)); d = ImageDraw.Draw(im)
    d.ellipse([1,2,n-2,n-1], fill=hexc(INK)); d.ellipse([1,0,n-2,n-3], fill=hexc(INK)); d.ellipse([2,3,n-3,n-2], fill=hexc(dark)); d.ellipse([2,1,n-3,n-4], fill=hexc(c))
    for x0,y0,x1,y1 in [(10,1,13,3),(10,18,13,20),(2,9,4,12),(19,9,21,12)]: d.rectangle([x0,y0,x1,y1], fill=hexc(c2))
    for x,y in [(5,4),(17,4),(5,16),(17,16)]: d.rectangle([x,y,x+1,y+1], fill=hexc(c2))
    d.ellipse([6,5,17,16], fill=hexc(dark)); d.ellipse([7,6,16,15], fill=hexc(c2)); d.ellipse([8,7,15,14], fill=hexc(c)); return im
def knopf(c, light, dark, holes, n=24):
    im = Image.new('RGBA', (n, n), (0,0,0,0)); d = ImageDraw.Draw(im)
    d.ellipse([1,1,n-2,n-2], fill=hexc(INK)); d.ellipse([2,2,n-3,n-3], fill=hexc(c)); d.arc([3,3,n-4,n-4], 150, 300, fill=hexc(light)); d.arc([2,2,n-3,n-3], 0, 100, fill=hexc(dark)); d.ellipse([5,5,n-6,n-6], outline=hexc(dark))
    for x, y in ([(9,9),(13,9),(9,13),(13,13)] if holes == 4 else [(8,11),(14,11)]): d.rectangle([x,y,x+1,y+1], fill=hexc(INK))
    return im

def pack(path, manifest, images):
    out = os.path.join(ROOT, path); os.makedirs(out, exist_ok=True)
    for f, im in images.items(): im.save(os.path.join(out, f))
    json.dump({'format':'kartenkammer/paket@1', **manifest}, open(os.path.join(out,'paket.json'),'w'), ensure_ascii=False, indent=2)

if __name__ == '__main__':
    pack('packs/ai/stammgaeste', {'kind':'ai','id':'stammgaeste','version':'1.0.0','name':{'de':'Die Stammgäste','en':'The regulars'},'author':'semock001','license':'CC0-1.0','games':['*'],
        'characters':[{'id':i,'name':n,'level':l,'portrait':f'{i}.png',**({'short':SHORT[i]} if i in SHORT else {}),'about':a,'lines':ln} for i,n,_,l,a,ln in CHAR]}, {f'{i}.png':f() for i,_,f,*_ in CHAR})
    av = os.path.join(ROOT,'assets/avatars'); os.makedirs(av, exist_ok=True)
    for i, f in ANIMALS: f().save(os.path.join(av, i+'.png'))
    meta = {'author':'semock001','license':'CC0-1.0','pixelated':True,'version':'1.0.0','kind':'coins'}
    pack('packs/coins/messingtaler', {**meta,'id':'messingtaler','name':{'de':'Messingtaler','en':'Brass talers'},'currency':{'de':'Taler','en':'talers'},'coins':[{'value':v,'image':f'{v}.png'} for v in (1,5,25,100)]},
        {'1.png':coin('#c98247','#efb27a','#8a4e24',PIP7['D'],'#7a421c'),'5.png':coin('#c3cad8','#f4f8ff','#8590a6',PIP7['H'],'#6a7590'),'25.png':coin(GOLD,'#ffe9a8',GOLD2,PIP7['S'],'#9a5a14'),'100.png':coin('#62b58a','#b5f0cf','#33765a',PIP7['C'],'#1f5a42')})
    pack('packs/coins/jetons', {**meta,'id':'jetons','name':{'de':'Jetons','en':'Casino chips'},'currency':{'de':'Jetons','en':'chips'},'coins':[{'value':v,'image':f'{v}.png'} for v in (1,5,25,100)]},
        {'1.png':chip('#e8e2d6','#3e8fd0','#a9a294'),'5.png':chip('#d63f38',WHITE,'#8f2226'),'25.png':chip('#2f8a5c',WHITE,'#1c5a3a'),'100.png':chip('#2f2a4a',GOLD,'#181430')})
    pack('packs/coins/hosenknoepfe', {**meta,'id':'hosenknoepfe','name':{'de':'Hosenknöpfe','en':'Trouser buttons'},'currency':{'de':'Knöpfe','en':'buttons'},'coins':[{'value':v,'image':f'{v}.png'} for v in (1,10,50)]},
        {'1.png':knopf('#efe6d2','#ffffff','#b9ab8c',4),'10.png':knopf('#8a5a34','#b98556','#5c381c',4),'50.png':knopf('#c0483e','#ee8a78','#7d2527',2)})
    pack('examples/muenzen-murmeln', {**meta,'id':'muenzen-murmeln','name':{'de':'Murmeln','en':'Marbles'},'currency':{'de':'Murmeln','en':'marbles'},'coins':[{'value':v,'image':f'{v}.png'} for v in (1,5,20)]},
        {'1.png':murmel('#3e8fd0','#a8d8ff','#24598a'),'5.png':murmel('#5fc795','#d0ffe6','#2d7454'),'20.png':murmel('#e2503f','#ffc0a8','#9c2c27')})
    os.makedirs(os.path.join(ROOT,'examples/ki-zocker'), exist_ok=True); zoe().save(os.path.join(ROOT,'examples/ki-zocker/zoe.png'))
    # App-Symbol
    ic = Image.new('RGBA', (64,64), hexc('#17564c')); d = ImageDraw.Draw(ic); bk = back('kammer').crop((12,22,48,62))
    d.rectangle([0,0,63,63], fill=hexc('#b8392f'))
    px = ic.load()
    for y in range(64):
        for x in range(64):
            k = (abs(x-31.5)+abs(y-31.5)) % 14
            px[x,y] = hexc('#b8392f' if k < 8 else '#8c2428')
    d.ellipse([13,9,50,54], fill=hexc(INK)); d.ellipse([14,10,49,53], fill=hexc(GOLD)); d.ellipse([17,13,46,50], fill=hexc('#8c2428')); d.ellipse([24,19,39,34], fill=hexc(GOLD)); d.polygon([(29,30),(34,30),(39,45),(24,45)], fill=hexc(GOLD))
    ip = os.path.join(ROOT,'assets/icons'); os.makedirs(ip, exist_ok=True)
    for n in (32, 180, 192, 512): ic.convert('RGB').resize((n,n), Image.NEAREST).save(os.path.join(ip, f'icon-{n}.png'))
    prev = Image.new('RGBA', (len(CHAR)*36, 36*2+60), hexc('#1b1326'))
    for k,(i,_,f,*_) in enumerate(CHAR): prev.paste(f(), (k*36+2, 2))
    for k,(i,f) in enumerate(ANIMALS): prev.paste(f(), (k*36+2, 38))
    x = 2
    for p in ('messingtaler','jetons','hosenknoepfe'):
        for f in sorted(os.listdir(os.path.join(ROOT,'packs/coins',p))):
            if f.endswith('.png'): prev.alpha_composite(Image.open(os.path.join(ROOT,'packs/coins',p,f)).convert('RGBA'), (x, 78)); x += 26
    prev.resize((prev.width*5, prev.height*5), Image.NEAREST).save('/tmp/figuren.png')
