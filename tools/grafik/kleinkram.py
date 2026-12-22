#!/usr/bin/env python3
"""Farbsymbole für Knöpfe und kleine Gegenstände fürs Bücherregal."""
import os
from PIL import Image, ImageDraw
from karten import hexc, INK, GOLD, GOLD2, WHITE, PIP9, G_PIP, put, put_multi, bitmap
ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'assets')

def tile(n=15, paper='#fbf3df'):
    im = Image.new('RGBA', (n, n), (0,0,0,0)); d = ImageDraw.Draw(im)
    d.rectangle([1,0,n-2,n-1], fill=hexc(paper)); d.rectangle([0,1,n-1,n-2], fill=hexc(paper)); d.line([(1,n-1),(n-2,n-1)], fill=hexc('#cdb98e')); return im
CROWN = bitmap("#...#...#\n##.###.##\n#########\n#########\n#########\n.........\n#########")
ZERO = bitmap("..#####..\n.##...##.\n##...####\n##..##.##\n##.##..##\n##.##..##\n####...##\n.##...##.\n..#####..")

class S:
    def __init__(s, w, h): s.im = Image.new('RGBA', (w, h), (0,0,0,0)); s.d = ImageDraw.Draw(s.im)
    def r(s, a, b, c, d, col): s.d.rectangle([a,b,c,d], fill=hexc(col))
    def e(s, a, b, c, d, col): s.d.ellipse([a,b,c,d], fill=hexc(col))
    def p(s, pts, col): s.d.polygon(pts, fill=hexc(col))

def kerze():
    q = S(20,40); q.e(1,33,18,39,INK); q.r(2,33,17,37,GOLD2); q.r(2,33,17,34,GOLD); q.r(6,13,13,34,INK); q.r(7,14,12,33,WHITE); q.r(11,14,12,33,'#d9c9a4'); q.r(7,14,8,20,'#ffffff'); q.r(9,10,10,14,INK); q.e(6,1,13,12,'#e2703a'); q.e(7,3,12,12,GOLD); q.e(8,6,11,12,'#fff3b8'); return q.im
def katze():
    q = S(46,26); K='#2b2438'; K2='#43385a'; q.e(8,6,43,25,INK); q.e(9,7,42,25,K); q.r(9,18,42,25,K); q.p([(5,14),(6,3),(12,9)],INK); q.p([(21,14),(20,3),(14,9)],INK); q.p([(7,12),(7,5),(11,9)],K); q.p([(19,12),(19,5),(15,9)],K); q.e(3,7,23,25,INK); q.e(4,8,22,25,K)
    q.r(7,15,10,15,GOLD); q.r(15,15,18,15,GOLD); q.r(12,18,14,18,'#d98aa0'); q.r(13,19,13,19,'#d98aa0'); q.r(2,18,6,18,'#8a80a0'); q.r(20,18,24,18,'#8a80a0'); q.p([(30,25),(45,18),(45,25)],INK); q.r(28,22,44,25,INK); q.r(29,23,43,24,K2); q.r(26,9,34,10,K2); return q.im
def krug():
    q = S(28,34); q.r(19,11,27,26,INK); q.r(20,14,24,23,(('#1f0d12'))); q.r(3,6,20,33,INK); q.r(4,7,19,32,'#d98a2b'); q.r(5,9,7,30,'#f7c869'); q.r(15,9,18,32,'#a9611c'); q.r(4,20,19,21,'#8a4e1c'); q.e(0,0,12,11,INK); q.e(9,0,23,11,INK); q.e(1,1,11,10,WHITE); q.e(10,1,22,10,WHITE); q.r(4,6,19,10,WHITE); q.r(6,10,8,14,WHITE); return q.im
def globus():
    q = S(32,42); q.r(8,37,23,41,INK); q.r(9,38,22,40,GOLD2); q.r(14,30,17,38,INK); q.r(15,31,16,38,GOLD); q.e(1,1,30,30,INK); q.e(3,3,28,28,'#3e8fd0'); q.p([(8,6),(15,5),(17,11),(12,15),(7,12)],'#62b58a'); q.p([(18,14),(25,12),(26,19),(21,25),(17,20)],'#62b58a'); q.p([(9,18),(13,18),(13,25),(10,23)],'#62b58a'); q.r(6,8,7,12,'#8cc7f2'); q.d.arc([0,0,31,31],200,60,fill=hexc(GOLD),width=2); return q.im
def pflanze():
    q = S(32,42); q.p([(7,26),(24,26),(21,41),(10,41)],INK); q.p([(9,28),(22,28),(20,40),(11,40)],'#c8613a'); q.r(7,25,24,29,INK); q.r(8,26,23,28,'#e07a4a'); G='#3f8636'; L='#6fb04a'
    for a,b,c,col in [((15,26),(2,14),(9,8),G),((16,26),(30,15),(23,9),G),((15,26),(9,2),(17,0),L),((16,26),(25,5),(18,2),G),((14,26),(4,22),(6,17),L),((17,26),(28,23),(26,18),L)]: q.p([a,b,c],INK); q.p([(a[0],a[1]-1),(b[0]+(1 if b[0]<15 else -1),b[1]+1),c],col)
    return q.im
def wuerfel():
    q = S(38,24); 
    for x,y,dots in [(0,4,[(4,4),(9,9),(14,14)]),(18,2,[(4,4),(14,4),(4,14),(14,14),(9,9)])]:
        q.r(x,y,x+19,y+19,INK); q.r(x+1,y+1,x+18,y+18,WHITE); q.r(x+1,y+16,x+18,y+18,'#d9c9a4')
        for a,b in dots: q.r(x+a-1,y+b-1,x+a+1,y+b+1,'#c8332f')
    return q.im
def sanduhr():
    q = S(24,38); q.r(1,0,22,5,INK); q.r(2,1,21,4,GOLD); q.r(1,32,22,37,INK); q.r(2,33,21,36,GOLD); q.p([(4,5),(19,5),(13,18),(19,32),(4,32),(10,18)],INK); q.p([(6,6),(17,6),(12,17),(11,17)],'#bfe3f2'); q.p([(7,11),(16,11),(12,17),(11,17)],'#e8ab2f'); q.p([(11,20),(12,20),(17,31),(6,31)],'#bfe3f2'); q.p([(11,25),(12,25),(16,31),(7,31)],'#e8ab2f'); q.r(11,17,12,26,'#e8ab2f'); return q.im

if __name__ == '__main__':
    os.makedirs(os.path.join(ROOT,'suits'), exist_ok=True); os.makedirs(os.path.join(ROOT,'props'), exist_ok=True)
    col = {'C':'#2f2a4a','S':'#2f2a4a','H':'#d33f38','D':'#d33f38'}
    for s, c in col.items():
        im = tile(); put(im, PIP9[s], 3, 3, hexc(c)); im.save(os.path.join(ROOT,'suits',f'{s}.png'))
        im = tile(paper='#f8ecd0'); put_multi(im, G_PIP[s], 3, 3); im.save(os.path.join(ROOT,'suits',f'{s}-de.png'))
    im = tile(paper='#2f2a4a'); put(im, CROWN, 3, 4, hexc(GOLD)); im.save(os.path.join(ROOT,'suits','G.png'))
    im = tile(paper='#24598a'); put(im, ZERO, 3, 3, hexc(WHITE)); im.save(os.path.join(ROOT,'suits','N.png'))
    prev = Image.new('RGBA', (260, 64), hexc('#2b1418')); x = 2
    for n, f in (('kerze',kerze),('katze',katze),('krug',krug),('globus',globus),('pflanze',pflanze),('wuerfel',wuerfel),('sanduhr',sanduhr)):
        im = f(); im.save(os.path.join(ROOT,'props',f'{n}.png')); prev.alpha_composite(im, (x, 44-im.height)); x += im.width + 5
    x = 2
    for n in ('C','S','H','D','G','N','C-de','S-de','H-de','D-de'): prev.alpha_composite(Image.open(os.path.join(ROOT,'suits',f'{n}.png')), (x, 47)); x += 18
    prev.resize((1040, 256), Image.NEAREST).save('/tmp/kram.png')
