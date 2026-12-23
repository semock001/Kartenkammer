#!/usr/bin/env python3
"""Zeichnet das glatte Kartenset aus Kurven statt aus Pixeln, mit großen, klaren Eckzeichen.
Aufruf: python3 tools/grafik/glatt.py   (braucht cairocffi, schreibt nach packs/cards/glatt und glatt-int)
Alle Zeichen, auch Ziffern und Buchstaben, sind eigene Kurven. Es steckt keine Schrift darin."""
import json, math, os, sys
import cairocffi as cairo
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from karten import COURT, RANKS, SUITS, ROOT

W, H, S = 60, 84, 4          # Kartenmaß in Einheiten, Bildpunkte je Einheit
COLS = 9
INK, SKIN, SKIN2, GOLD, GOLD2, WHITE = '#2a1a2e', '#f4cba6', '#e3a987', '#f2b542', '#c47a22', '#fffaf0'
PAPER = '#fffdf8'; COL = {'C': '#1f1b30', 'S': '#1f1b30', 'H': '#cc2630', 'D': '#cc2630'}
PANEL = {'C': '#e4ecf4', 'S': '#ebe4f3', 'H': '#fbe7dc', 'D': '#fbeecb'}

def rgb(s): s = s.lstrip('#'); return tuple(int(s[i:i+2], 16)/255 for i in (0, 2, 4))
def fill(c, col): c.set_source_rgb(*rgb(col)); c.fill()
def line(c, col, w=.55): c.set_source_rgb(*rgb(col)); c.set_line_width(w); c.stroke()
def both(c, col, w=.55, edge=INK): c.set_source_rgb(*rgb(col)); c.fill_preserve(); line(c, edge, w)
def path(c, *cmds):
    for k, *a in cmds:
        if k == 'M': c.move_to(*a)
        elif k == 'L': c.line_to(*a)
        elif k == 'C': c.curve_to(*a)
        elif k == 'Z': c.close_path()
def ell(c, x, y, rx, ry, a0=0, a1=360, cont=False):
    if not cont: c.new_sub_path()
    c.save(); c.translate(x, y); c.scale(rx, ry); c.arc(0, 0, 1, math.radians(a0), math.radians(a1)); c.restore()
def rrect(c, x, y, w, h, r):
    c.new_sub_path(); c.arc(x+w-r, y+r, r, -math.pi/2, 0); c.arc(x+w-r, y+h-r, r, 0, math.pi/2); c.arc(x+r, y+h-r, r, math.pi/2, math.pi); c.arc(x+r, y+r, r, math.pi, 1.5*math.pi); c.close_path()

# ---------------------------------------------------------------- Zeichen: Mittellinien in einem Feld 10×16
def glyph(c, g):
    """Zieht die Mittellinie. Rückgabe: Breite des Feldes."""
    if g == '2': ell(c, 5, 5.1, 3.5, 3.6, 188, 396); path(c, ('C', 6.4, 9.6, 3, 12, 1.6, 14.5), ('L', 8.6, 14.5))
    elif g == '3': ell(c, 4.9, 4.7, 3.2, 3.2, 205, 450); ell(c, 4.9, 11.1, 3.6, 3.4, 270, 516)
    elif g == '4': path(c, ('M', 6.6, 14.6), ('L', 6.6, 1.5), ('L', 1.3, 10.9), ('L', 9, 10.9))
    elif g == '5': path(c, ('M', 8, 1.5), ('L', 2.6, 1.5), ('L', 2.1, 7.4)); ell(c, 4.8, 10.4, 3.7, 4.1, 226, 512, True)
    elif g in '69':
        c.save()
        if g == '9': c.translate(10, 16); c.rotate(math.pi)
        ell(c, 5, 10.6, 3.5, 3.9); path(c, ('M', 7.3, 1.4), ('C', 3.9, 3, 1.5, 6.6, 1.5, 10.6)); c.restore()
    elif g == '7': path(c, ('M', 1.5, 1.5), ('L', 8.5, 1.5), ('C', 6.2, 5.4, 4.3, 9.6, 4, 14.5))
    elif g == '8': ell(c, 5, 4.7, 2.95, 3.2); ell(c, 5, 11.2, 3.6, 3.3)
    elif g == 'T': path(c, ('M', 1.3, 3.9), ('L', 3.7, 1.6), ('L', 3.7, 14.5)); ell(c, 10.9, 8, 3.1, 6.5); return 15.4
    elif g == 'A': path(c, ('M', 1.1, 14.5), ('L', 5, 1.6), ('L', 8.9, 14.5), ('M', 2.5, 10.6), ('L', 7.5, 10.6))
    elif g == 'K': path(c, ('M', 2, 1.5), ('L', 2, 14.5), ('M', 8.4, 1.5), ('L', 2.2, 9.3), ('M', 4.4, 6.9), ('L', 8.7, 14.5))
    elif g == 'D': path(c, ('M', 2, 1.5), ('L', 2, 14.5), ('L', 4.1, 14.5), ('C', 9.9, 14.5, 9.9, 1.5, 4.1, 1.5), ('Z',))
    elif g == 'B': path(c, ('M', 2, 7.7), ('L', 5, 7.7), ('C', 9.7, 7.7, 9.7, 14.5, 5, 14.5), ('L', 2, 14.5), ('L', 2, 1.5), ('L', 4.8, 1.5), ('C', 8.8, 1.5, 8.8, 7.7, 4.8, 7.7))
    elif g == 'J': path(c, ('M', 7.4, 1.5), ('L', 7.4, 10.4), ('C', 7.4, 16, 1.5, 16, 1.5, 11))
    elif g == 'Q': ell(c, 5, 8, 3.6, 6.5); path(c, ('M', 5.8, 11), ('L', 9, 15))
    return 10

def pip(c, s, x, y, n, col=None, flip=False):
    c.save(); c.translate(x, y); c.scale(n, -n if flip else n); c.new_path()
    if s == 'H':
        path(c, ('M', 0, .5), ('C', -.1, .3, -.5, .1, -.5, -.19), ('C', -.5, -.38, -.38, -.48, -.25, -.48), ('C', -.12, -.48, -.02, -.38, 0, -.25), ('C', .02, -.38, .12, -.48, .25, -.48), ('C', .38, -.48, .5, -.38, .5, -.19), ('C', .5, .1, .1, .3, 0, .5), ('Z',))
    elif s == 'S':
        path(c, ('M', 0, -.5), ('C', .1, -.3, .48, -.09, .48, .15), ('C', .48, .32, .36, .4, .25, .4), ('C', .16, .4, .08, .35, .045, .26), ('C', .05, .39, .1, .46, .19, .5), ('L', -.19, .5), ('C', -.1, .46, -.05, .39, -.045, .26), ('C', -.08, .35, -.16, .4, -.25, .4), ('C', -.36, .4, -.48, .32, -.48, .15), ('C', -.48, -.09, -.1, -.3, 0, -.5), ('Z',))
    elif s == 'C':
        for a, b in ((0, -.265), (-.262, .11), (.262, .11)): ell(c, a, b, .232, .232); c.close_path()
        path(c, ('M', -.12, -.12), ('L', .12, -.12), ('L', .14, .16), ('L', .045, .16), ('C', .05, .36, .1, .45, .19, .5), ('L', -.19, .5), ('C', -.1, .45, -.05, .36, -.045, .16), ('L', -.14, .16), ('Z',)); c.set_fill_rule(cairo.FILL_RULE_WINDING)
    elif s == 'D': path(c, ('M', 0, -.52), ('C', .08, -.34, .24, -.14, .4, 0), ('C', .24, .14, .08, .34, 0, .52), ('C', -.08, .34, -.24, .14, -.4, 0), ('C', -.24, -.14, -.08, -.34, 0, -.52), ('Z',))
    c.set_source_rgb(*rgb(col or COL[s])); c.fill(); c.restore()

def corner(c, g, s):
    """Eckzeichen oben links: Wert 16 Einheiten hoch, darunter die Farbe."""
    c.save(); c.translate(2.6, 4); k = .78 if g == 'T' else 1.08; c.scale(k, 1.06); c.set_line_cap(cairo.LINE_CAP_ROUND); c.set_line_join(cairo.LINE_JOIN_ROUND); c.new_path(); glyph(c, g); c.restore()
    c.set_source_rgb(*rgb(COL[s])); c.set_line_width(2.5 if g == 'T' else 2.75); c.set_line_cap(cairo.LINE_CAP_ROUND); c.set_line_join(cairo.LINE_JOIN_ROUND); c.stroke()
    pip(c, s, 8, 28, 10.4)

def half_turn(c, fn):
    fn(); c.save(); c.translate(W, H); c.rotate(math.pi); fn(); c.restore()

def card():
    im = cairo.ImageSurface(cairo.FORMAT_ARGB32, W*S, H*S); c = cairo.Context(im); c.scale(S, S); c.set_antialias(cairo.ANTIALIAS_BEST)
    rrect(c, .3, .3, W-.6, H-.6, 4.4); c.set_source_rgb(*rgb(PAPER)); c.fill_preserve(); c.set_source_rgb(*rgb('#4a3d52')); c.set_line_width(.6); c.stroke()
    return im, c

# ---------------------------------------------------------------- Bildkarten: halbe Figur, Achse x = 0, y = 0 … 36
def robe(c, a, a2, b, pattern):
    path(c, ('M', -15, 37), ('L', -15, 28.5), ('C', -14, 22.5, -8.5, 21, -4.5, 19.6), ('L', 4.5, 19.6), ('C', 8.5, 21, 14, 22.5, 15, 28.5), ('L', 15, 37), ('Z',)); both(c, a)
    for k in (-1, 1): path(c, ('M', k*15, 37), ('L', k*15, 28.5), ('C', k*14.4, 25, k*12.6, 23.4, k*10.6, 22.4), ('C', k*10.4, 28, k*10.8, 33, k*11.4, 37), ('Z',)); fill(c, a2)
    for k in (-1, 1): path(c, ('M', k*7.4, 21), ('C', k*7, 27, k*7.2, 32, k*7.6, 37)); line(c, GOLD, .7)
    c.save(); c.rectangle(-4.4, 19.6, 8.8, 18); c.set_source_rgb(*rgb(b)); c.fill_preserve(); c.clip_preserve(); line(c, INK, 1.1)
    if pattern == 'raute':
        for y in range(24, 40, 5): path(c, ('M', 0, y-2.3), ('L', 1.9, y), ('L', 0, y+2.3), ('L', -1.9, y), ('Z',)); fill(c, GOLD)
    elif pattern == 'knopf':
        for y in (24.5, 29, 33.5): ell(c, 0, y, 1.15, 1.15); both(c, GOLD, .4)
    elif pattern == 'zick':
        for y in range(23, 40, 3): path(c, ('M', -4.4, y), ('L', -2.2, y+1.8), ('L', 0, y), ('L', 2.2, y+1.8), ('L', 4.4, y)); line(c, a, .9)
    else:
        for y in range(23, 40, 3): path(c, ('M', -4.4, y), ('L', 4.4, y)); line(c, GOLD, .9)
    c.restore()

def face(c, hair, woman=False, beard=False):
    path(c, ('M', -2, 15), ('L', -2.3, 20.4), ('C', -1, 21.6, 1, 21.6, 2.3, 20.4), ('L', 2, 15), ('Z',)); fill(c, SKIN2)
    path(c, ('M', -4.6, 9.8), ('C', -4.8, 15.4, -2.4, 18.4, 0, 18.4), ('C', 2.4, 18.4, 4.8, 15.4, 4.6, 9.8), ('C', 4.4, 5.8, -4.4, 5.8, -4.6, 9.8), ('Z',)); both(c, SKIN)
    if beard:
        path(c, ('M', -4.7, 10.6), ('C', -5.4, 17.6, -3.6, 21.4, 0, 23), ('C', 3.6, 21.4, 5.4, 17.6, 4.7, 10.6), ('C', 4, 13.6, 2.6, 14, 0, 13.9), ('C', -2.6, 14, -4, 13.6, -4.7, 10.6), ('Z',)); both(c, hair)
        path(c, ('M', -1.5, 15.9), ('C', -.6, 16.6, .6, 16.6, 1.5, 15.9)); line(c, '#8c2f2c', .8)
    else: path(c, ('M', -1.3, 15.7), ('C', -.5, 16.5, .5, 16.5, 1.3, 15.7)); line(c, '#b8403c' if woman else '#8c4a3c', .85 if woman else .65)
    for k in (-1, 1):
        ell(c, k*1.95, 11.3, .58, .75); fill(c, INK); path(c, ('M', k*3, 9.7), ('C', k*2.4, 9.1, k*1.5, 9.1, k*1, 9.6)); line(c, hair if not woman else INK, .55 if woman else .8)
        if woman: ell(c, k*2.9, 13.6, .85, .6); c.set_source_rgba(.9, .45, .4, .55); c.fill()
    path(c, ('M', .1, 11.4), ('C', .5, 12.4, .8, 13.1, .2, 13.4)); line(c, '#c08162', .5)

def hand(c, x, y): ell(c, x, y, 1.9, 2.1); both(c, SKIN, .5)

def king(c, a, a2, b, hair, pattern, item):
    robe(c, a, a2, b, pattern)
    path(c, ('M', -5.6, 8), ('C', -8, 12, -7.4, 17, -6.2, 19.5), ('L', 6.2, 19.5), ('C', 7.4, 17, 8, 12, 5.6, 8), ('Z',)); both(c, hair)
    path(c, ('M', -9.6, 21), ('C', -5, 19, 5, 19, 9.6, 21), ('C', 7.4, 26.4, -7.4, 26.4, -9.6, 21), ('Z',)); both(c, WHITE)
    for x, y in ((-7, 21.9), (-4.7, 23.4), (4.7, 23.4), (7, 21.9)): ell(c, x, y, .42, .75); fill(c, INK)
    face(c, hair, beard=True)
    path(c, ('M', -5.7, 8.6), ('L', -7.2, 1.6), ('L', -3.5, 4.4), ('L', 0, .4), ('L', 3.5, 4.4), ('L', 7.2, 1.6), ('L', 5.7, 8.6), ('C', 3, 7.6, -3, 7.6, -5.7, 8.6), ('Z',)); both(c, GOLD)
    path(c, ('M', -5.9, 7.2), ('C', -3, 6.1, 3, 6.1, 5.9, 7.2)); line(c, GOLD2, .7)
    for x, y, q in ((-7.2, 1.5, '#cc2630'), (0, .5, '#3e8fd0'), (7.2, 1.5, '#cc2630')): ell(c, x, y, .95, .95); both(c, q, .4)
    x = 11.6
    if item == 'schwert':
        path(c, ('M', x-1.1, 25), ('L', x-1.1, 6), ('L', x, 3.4), ('L', x+1.1, 6), ('L', x+1.1, 25), ('Z',)); both(c, '#b4c3d8', .5); path(c, ('M', x, 6), ('L', x, 24.5)); line(c, '#f3f7fb', .5)
        rrect(c, x-3, 24.4, 6, 1.7, .8); both(c, GOLD, .5); hand(c, x, 28.4); ell(c, x, 31.4, 1.1, 1.1); both(c, GOLD, .5)
    elif item == 'zepter':
        rrect(c, x-.7, 9, 1.4, 24, .6); both(c, GOLD, .5); path(c, ('M', x, 2.6), ('C', x+3.6, 5, x+3.4, 8.6, x, 10.2), ('C', x-3.4, 8.6, x-3.6, 5, x, 2.6), ('Z',)); both(c, GOLD, .5); ell(c, x, 6.6, 1.2, 1.5); both(c, '#cc2630', .4); hand(c, x, 26.5)
    elif item == 'axt':
        rrect(c, x-.6, 5, 1.2, 29, .5); both(c, GOLD2, .5); path(c, ('M', x-.6, 7), ('C', x-3, 7, x-4.6, 5.6, x-5, 4.6), ('C', x-6, 8.6, x-5.6, 12.6, x-4.4, 15), ('C', x-3.6, 13.4, x-2.4, 12.6, x-.6, 12.8), ('Z',)); both(c, '#b4c3d8', .5); hand(c, x, 26.5)
    elif item == 'apfel':
        hand(c, x-.4, 30.4); ell(c, x-.4, 25.4, 3.3, 3.3); both(c, GOLD, .5); path(c, ('M', x-3.6, 25), ('C', x-2, 26.4, x+1.2, 26.4, x+2.8, 25)); line(c, GOLD2, .8); path(c, ('M', x-.4, 22), ('L', x-.4, 17.6), ('M', x-2, 19.3), ('L', x+1.2, 19.3)); line(c, INK, 1.7); path(c, ('M', x-.4, 22), ('L', x-.4, 18), ('M', x-1.7, 19.3), ('L', x+.9, 19.3)); line(c, GOLD, .9)

def queen(c, a, a2, b, hair, pattern, item):
    robe(c, a, a2, b, pattern)
    path(c, ('M', 0, 4.6), ('C', -7.6, 4.6, -7.6, 11, -7.8, 15), ('C', -8, 19, -9.4, 20.4, -8.4, 23), ('C', -6, 23.4, -4.4, 21.6, -3.6, 19.6), ('L', 3.6, 19.6), ('C', 4.4, 21.6, 6, 23.4, 8.4, 23), ('C', 9.4, 20.4, 8, 19, 7.8, 15), ('C', 7.6, 11, 7.6, 4.6, 0, 4.6), ('Z',)); both(c, hair)
    face(c, hair, woman=True)
    path(c, ('M', -4.9, 11.6), ('C', -4.8, 8.6, -2.6, 7.6, 0, 6.9), ('C', 2.6, 7.6, 4.8, 8.6, 4.9, 11.6), ('C', 6.2, 6.4, 3, 4.8, 0, 4.8), ('C', -3, 4.8, -6.2, 6.4, -4.9, 11.6), ('Z',)); fill(c, hair)
    path(c, ('M', -4.9, 6.4), ('L', -5.4, 2.6), ('L', -2.6, 4), ('L', 0, 1), ('L', 2.6, 4), ('L', 5.4, 2.6), ('L', 4.9, 6.4), ('C', 2.4, 5.4, -2.4, 5.4, -4.9, 6.4), ('Z',)); both(c, GOLD); ell(c, 0, 4.2, .8, .9); both(c, '#cc2630', .35)
    path(c, ('M', -3.4, 20.3), ('C', -1.8, 22.6, 1.8, 22.6, 3.4, 20.3)); line(c, GOLD, .9); ell(c, 0, 22.4, 1, 1.2); both(c, '#cc2630', .4)
    for k in (-1, 1): ell(c, k*5, 15.6, .6, .8); both(c, GOLD, .3)
    x = -11.4
    if item in ('rose', 'tulpe'):
        path(c, ('M', x, 12), ('C', x+.8, 18, x-.4, 22, x, 32)); line(c, '#2f7a3c', 1.1); path(c, ('M', x+.2, 19.6), ('C', x+1.4, 16.8, x+3.4, 16.8, x+3.8, 17.2), ('C', x+3.2, 19.6, x+1.6, 20.4, x+.2, 19.6), ('Z',)); both(c, '#4e9a4a', .4)
        if item == 'rose':
            ell(c, x, 9, 3.4, 3.5); both(c, '#d8343c', .5); path(c, ('M', x-2, 8), ('C', x-1.4, 5.8, x+1.8, 6, x+1.8, 8.4), ('C', x+1.6, 10.6, x-1.2, 10.4, x-1, 8.8), ('C', x-.7, 7.8, x+.6, 8, x+.4, 9)); line(c, '#8c1c26', .55)
        else: path(c, ('M', x-3, 5.4), ('C', x-4, 10.6, x-1.8, 12.6, x, 12.6), ('C', x+1.8, 12.6, x+4, 10.6, x+3, 5.4), ('L', x+1.4, 7.6), ('L', x, 4.6), ('L', x-1.4, 7.6), ('Z',)); both(c, GOLD, .5)
    elif item == 'faecher':
        path(c, ('M', x+1, 26), ('L', x-3.2, 10.6), ('C', x-1, 6.6, x+5.4, 7, x+7, 11.6), ('Z',)); both(c, '#5aa3dc', .5)
        for q in (-1.2, 1.4, 4.2): path(c, ('M', x+1, 26), ('L', x+q, 8.6)); line(c, '#255d8c', .45)
        path(c, ('M', x-2.6, 12.6), ('C', x-.6, 9.4, x+4.4, 9.8, x+5.8, 13.4)); line(c, WHITE, .9)
    elif item == 'karte':
        c.save(); c.translate(x+.4, 15); c.rotate(-.12); rrect(c, -3.6, -5.4, 7.2, 11, .9); both(c, WHITE, .5); pip(c, 'H', 0, 0, 4.6, '#cc2630'); c.restore()
    hand(c, x+.2, 28 if item != 'karte' else 22.6)

def jack(c, a, a2, b, hair, pattern, item):
    robe(c, a, a2, b, pattern)
    path(c, ('M', -5.2, 6), ('C', -7.4, 10, -7, 15, -6, 17.4), ('C', -3, 18.6, 3, 18.6, 6, 17.4), ('C', 7, 15, 7.4, 10, 5.2, 6), ('Z',)); both(c, hair)
    face(c, hair)
    path(c, ('M', -4.8, 11.4), ('C', -4.6, 8.8, -1, 9.4, 1.4, 7.4), ('C', 2.4, 8.8, 4.4, 9, 4.8, 11.4), ('C', 5.8, 6.6, 3, 5.4, 0, 5.4), ('C', -3, 5.4, -5.8, 6.6, -4.8, 11.4), ('Z',)); fill(c, hair)
    path(c, ('M', -5.6, 20.6), ('C', -3, 24.6, 3, 24.6, 5.6, 20.6), ('L', 3.2, 19.2), ('C', 1.4, 21, -1.4, 21, -3.2, 19.2), ('Z',)); both(c, WHITE)
    f = GOLD if item != 'laute' else WHITE
    path(c, ('M', 3.6, 5.4), ('C', 6, -.4, 11, -.6, 13.2, 2.4), ('C', 11.4, 2.6, 11.6, 4.4, 9.6, 4.6), ('C', 8.6, 6.2, 6, 6.4, 3.6, 5.4), ('Z',)); both(c, f, .5); path(c, ('M', 4.2, 5), ('C', 7, 2.4, 9.4, 1.8, 11.6, 2)); line(c, GOLD2, .45)
    path(c, ('M', -6.8, 6.8), ('C', -8.4, 2.6, -3, 1, 1, 1.6), ('C', 5.4, 2, 7.6, 4, 6.4, 6.8), ('C', 3, 5.4, -3, 5.4, -6.8, 6.8), ('Z',)); both(c, a); path(c, ('M', -6.9, 6.8), ('C', -3, 5.4, 3, 5.4, 6.5, 6.8)); line(c, a2, 1.3)
    x = -11.6
    if item == 'hellebarde':
        rrect(c, x-.6, 2, 1.2, 32, .5); both(c, GOLD2, .5); path(c, ('M', x-.6, 13), ('L', x, 1), ('L', x+.6, 13), ('Z',)); both(c, '#b4c3d8', .4); path(c, ('M', x+.6, 7), ('C', x+3, 7, x+4, 5.8, x+4.4, 5), ('C', x+5, 8, x+4.8, 11, x+4, 13), ('C', x+3.2, 11.8, x+2.2, 11.6, x+.6, 11.6), ('Z',)); both(c, '#b4c3d8', .5)
    elif item == 'blatt':
        path(c, ('M', x, 14), ('C', x+.6, 20, x-.4, 24, x, 32)); line(c, '#2f7a3c', 1.1); path(c, ('M', x, 4), ('C', x+4, 7.6, x+3.8, 12.6, x, 16), ('C', x-3.8, 12.6, x-4, 7.6, x, 4), ('Z',)); both(c, '#6fb04a', .5); path(c, ('M', x, 5.6), ('L', x, 15), ('M', x, 10), ('L', x+2, 8.2), ('M', x, 10), ('L', x-2, 8.2), ('M', x, 13), ('L', x+1.8, 11.4), ('M', x, 13), ('L', x-1.8, 11.4)); line(c, '#2f7a3c', .45)
    elif item == 'becher':
        path(c, ('M', x-3.2, 15.4), ('C', x-3.4, 21.6, x-1.4, 22.4, x-.7, 23), ('L', x-.7, 27), ('L', x-2.4, 28.4), ('L', x+2.4, 28.4), ('L', x+.7, 27), ('L', x+.7, 23), ('C', x+1.4, 22.4, x+3.4, 21.6, x+3.2, 15.4), ('Z',)); both(c, GOLD, .5); ell(c, x, 15.4, 3.2, .9); both(c, '#8c2436', .5)
    elif item == 'laute':
        c.save(); c.translate(x+1, 20); c.rotate(.12); rrect(c, -.9, -15, 1.8, 14, .5); both(c, GOLD2, .5); rrect(c, -1.8, -16.6, 3.6, 3, .8); both(c, INK, .4); path(c, ('M', 0, -4), ('C', 4.6, -3, 5, 6.6, 0, 7), ('C', -5, 6.6, -4.6, -3, 0, -4), ('Z',)); both(c, '#c98a45', .5); ell(c, 0, 1, 1.4, 1.4); fill(c, INK); c.restore()
    hand(c, x+.2, 29.6 if item != 'becher' else 25)

def jester(c, a):
    robe(c, a, INK, GOLD, 'raute'); face(c, '#f0c45c')
    for k, q in ((-1, a), (1, '#4fae8a')):
        path(c, ('M', 0, 8.4), ('C', k*2, 8.4, k*4, 8.8, k*5.2, 10), ('C', k*8, 9, k*9, 7, k*11.4, 7.4), ('C', k*10.4, 1.6, k*4, .4, 0, 2.6), ('Z',)); both(c, q); ell(c, k*11.8, 8.4, 1.5, 1.5); both(c, GOLD, .5)
    for k in (-3, -1, 1, 3): path(c, ('M', k*2-1.8, 20), ('L', k*2, 24.4), ('L', k*2+1.8, 20), ('Z',)); both(c, a if k in (-3, 1) else '#4fae8a', .45)

PIPS = {'2': [(1,0),(1,4)], '3': [(1,0),(1,2),(1,4)], '4': [(0,0),(2,0),(0,4),(2,4)], '5': [(0,0),(2,0),(1,2),(0,4),(2,4)], '6': [(0,0),(2,0),(0,2),(2,2),(0,4),(2,4)], '7': [(0,0),(2,0),(1,1),(0,2),(2,2),(0,4),(2,4)],
        '8': [(0,0),(2,0),(1,1),(0,2),(2,2),(1,3),(0,4),(2,4)], '9': [(0,0),(2,0),(0,4/3),(2,4/3),(1,2),(0,8/3),(2,8/3),(0,4),(2,4)], 'T': [(0,0),(2,0),(1,2/3),(0,4/3),(2,4/3),(0,8/3),(2,8/3),(1,10/3),(0,4),(2,4)]}
DRAW = {'K': king, 'Q': queen, 'J': jack}

def picture(c, draw, tint):
    """Rahmen mit doppelter Figur, unten auf dem Kopf."""
    def half():
        c.save(); c.rectangle(15, 5, 30, 37); c.clip(); c.translate(30, 6); draw(); c.restore()
    c.save(); rrect(c, 15.3, 5.3, 29.4, 73.4, 2.6); c.set_source_rgb(*rgb(tint)); c.fill_preserve(); c.clip(); half_turn(c, half); path(c, ('M', 15, 42), ('L', 45, 42)); line(c, INK, 1.9); path(c, ('M', 15, 42), ('L', 45, 42)); line(c, GOLD, .9); c.restore()
    rrect(c, 15.3, 5.3, 29.4, 73.4, 2.6); line(c, INK, .7)

def face_card(k, letters):
    im, c = card()
    if k[0] == 'X':
        col = '#cc2630' if k == 'X1' else '#5d3f78'; picture(c, lambda: jester(c, col), '#fbeecb')
        def star():
            for i in range(10): r = 4.6 if i % 2 == 0 else 2; a = -math.pi/2+i*math.pi/5; (c.line_to if i else c.move_to)(8+r*math.cos(a), 10+r*math.sin(a))
            c.close_path(); fill(c, col)
        half_turn(c, star); return im
    s, r = k; half_turn(c, lambda: corner(c, letters.get(r, r), s))
    if r in PIPS:
        for a, b in PIPS[r]: pip(c, s, [21.2, 30, 38.8][a], 13+b*14.5, 8.8, flip=b > 2)
    elif r == 'A': pip(c, s, 30, 42, 30)
    else: picture(c, lambda: DRAW[r](c, *COURT[r][s]), PANEL[s])
    return im

def back():
    im, c = card(); c.save(); rrect(c, 3, 3, W-6, H-6, 2.6); c.set_source_rgb(*rgb('#24406f')); c.fill_preserve(); c.clip()
    for i in range(-20, 30):
        for k in (-1, 1): c.move_to(30+i*7-60*k, 42-60); c.line_to(30+i*7+60*k, 42+60); line(c, '#3a5f99', 1.5)
    for y in range(-8, 9):
        for x in range(-6, 7):
            if (x+y) % 2 == 0: ell(c, 30+x*3.5, 42+y*3.5, .8, .8); fill(c, '#e8dfd0')
    c.restore(); rrect(c, 4.6, 4.6, W-9.2, H-9.2, 1.8); line(c, '#e8dfd0', .7)
    ell(c, 30, 42, 11.5, 14); fill(c, '#1b2f55'); ell(c, 30, 42, 10.6, 13.1); line(c, '#e8dfd0', .8); ell(c, 30, 38.6, 3.7, 3.7); fill(c, GOLD); path(c, ('M', 28.4, 40), ('L', 31.6, 40), ('L', 33.6, 49), ('L', 26.4, 49), ('Z',)); fill(c, GOLD)
    return im

def pil(im): return Image.frombuffer('RGBA', (im.get_width(), im.get_height()), bytes(im.get_data()), 'raw', 'BGRa', im.get_stride(), 1).convert('RGBA')

def write(folder, name, lang, letters):
    out = os.path.join(ROOT, 'packs/cards', folder); os.makedirs(out, exist_ok=True); order = [s+r for s in SUITS for r in RANKS]+['X1', 'X2']
    sheet = Image.new('RGBA', (COLS*W*S, math.ceil(len(order)/COLS)*H*S), (0, 0, 0, 0))
    for i, k in enumerate(order): sheet.paste(pil(face_card(k, letters)), ((i % COLS)*W*S, (i//COLS)*H*S))
    sheet.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(os.path.join(out, 'karten.png')); pil(back()).quantize(64, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(os.path.join(out, 'back.png'))
    m = {'format': 'kartenkammer/paket@1', 'kind': 'cards', 'id': folder, 'version': '1.0.0', 'name': name, 'language': lang, 'author': 'semock001', 'license': 'CC0-1.0', 'size': {'w': W*S, 'h': H*S}, 'letters': {k: letters.get(k, k) for k in 'JQK'},
         'corner': {'rank': [2, 3.6, 22.6, 21.6], 'suit': [4.4, 27, 18, 12.8]},   # Eckzeichen in Prozent der Karte: x, y, Breite, Höhe
         'back': 'back.png', 'sheet': {'image': 'karten.png', 'columns': COLS, 'order': order}}
    json.dump(m, open(os.path.join(out, 'paket.json'), 'w'), ensure_ascii=False, indent=2); return sheet

if __name__ == '__main__':
    a = write('glatt', {'de': 'Glattes Blatt (B D K)', 'en': 'Smooth deck (B D K)'}, 'de', {'J': 'B', 'Q': 'D'})
    write('glatt-int', {'de': 'Glattes Blatt international (J Q K)', 'en': 'Smooth deck (J Q K)'}, 'en', {})
    bg = Image.new('RGBA', (a.width+W*S, a.height), (23, 86, 76, 255)); bg.alpha_composite(a); bg.alpha_composite(pil(back()), (a.width, 0)); bg.convert('RGB').save('/tmp/glatt.png')
