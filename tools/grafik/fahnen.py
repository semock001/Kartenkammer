"""Kleine Fahnen für die Sprachwahl, 24 x 16 Punkte. Aufruf aus dem Hauptordner: python3 tools/grafik/fahnen.py

Je Sprache die Fahne ihres Heimat- oder Hauptlands. Katalanisch hat kein eigenes Land, dort steht die Senyera.
Arabisch ist in über zwanzig Ländern Amtssprache: Ägypten hat die meisten Sprecher.
Eine neue Sprache in app/sprache.js braucht hier eine Fahne, tests/sprachwahl.test.js erinnert daran.
"""
from pathlib import Path
from PIL import Image

ZIEL = Path('assets/flags')
B, H = 24, 16


def quer(*streifen):
    """Querstreifen: (Farbe, Zeilen), zusammen 16"""
    return [[f] * B for f, n in streifen for _ in range(n)]


def hoch(*streifen):
    """Hochstreifen: (Farbe, Spalten), zusammen 24"""
    return [[f for f, n in streifen for _ in range(n)] for _ in range(H)]


def drauf(bild, x, y, zeilen, farben):
    """Setzt ein kleines Muster darüber. Punkt und Leerzeichen bleiben frei."""
    for j, zeile in enumerate(zeilen):
        for i, z in enumerate(zeile):
            if z not in '. ':
                bild[y + j][x + i] = farben[z]
    return bild


W = '#ffffff'


def england():
    """Ein Viertel von Hand, die anderen gespiegelt, dazu das gerade Kreuz."""
    blau, rot = '#1f3a7d', '#c8202f'
    viertel = ['rrwwbbbbb', 'wrrrwwbbb', 'wwwrrwwbb', 'bbwwrrrww', 'bbbbwwrrw']
    bild = quer((W, H))
    for y, zeile in enumerate(viertel):
        for x, z in enumerate(zeile):
            for yy in (y, H - 1 - y):
                for xx in (x, B - 1 - x):
                    bild[yy][xx] = {'r': rot, 'w': W, 'b': blau}[z]
    for y in range(H):
        for x in range(B):
            if 6 <= y <= 9 or 10 <= x <= 13:
                bild[y][x] = rot
    return bild


def spanien():
    rot, gelb = '#c4202c', '#f6c022'
    return drauf(quer((rot, 4), (gelb, 8), (rot, 4)), 5, 5, ['.ggg.', 'wrrgw', 'wrdrw', 'wgrrw', '.rrr.', '..r..'], {'g': '#b87420', 'r': '#a31a2a', 'd': '#3c4f9a', 'w': '#e8e0d0'})


def brasilien():
    return drauf(quer(('#1d9a49', H)), 2, 1, [
        '.........gg.........',
        '.......gggggg.......',
        '.....gggggggggg.....',
        '....ggggbbbbgggg....',
        '..gggggbbbbbbggggg..',
        '.gggggwwwbbbbbggggg.',
        'ggggggbbbwwwbbgggggg',
        '.gggggbbbbbwwwggggg.',
        '..gggggbbbbbbggggg..',
        '....ggggbbbbgggg....',
        '.....gggggggggg.....',
        '.......gggggg.......',
        '.........gg.........'], {'g': '#fbd51f', 'b': '#24408f', 'w': W})


def china():
    return drauf(quer(('#de2c22', H)), 2, 1, [
        '.........s..',
        '...s......s.',
        '...s........',
        'sssssss....s',
        '.sssss......',
        '..sss.....s.',
        '.ss.ss...s..'], {'s': '#ffde00'})


def indien():
    return drauf(quer(('#f79433', 5), (W, 6), ('#178a3c', 5)), 9, 5, ['.nnnn.', 'n....n', 'n.nn.n', 'n.nn.n', 'n....n', '.nnnn.'], {'n': '#3b43a6'})


def bangladesch():
    return drauf(quer(('#0c6b4f', H)), 5, 3, ['...rrrr...', '.rrrrrrrr.', '.rrrrrrrr.', 'rrrrrrrrrr', 'rrrrrrrrrr', 'rrrrrrrrrr', 'rrrrrrrrrr', '.rrrrrrrr.', '.rrrrrrrr.', '...rrrr...'], {'r': '#f0343f'})


def serbien():
    return drauf(quer(('#c9363f', 5), ('#1f4379', 6), (W, 5)), 5, 2, ['..g.g..', '..ggg..', '.rrrrr.', 'rrwrwrr', 'rwwrwwr', 'rrrwrrr', 'rwwrwwr', 'rrwrwrr', '.rrwrr.', '..rrr..', '...r...'], {'g': '#eab42c', 'r': '#c9363f', 'w': W})


def tuerkei():
    return drauf(quer(('#e0222c', H)), 4, 3, [
        '...wwww......',
        '..wwwwww.....',
        '.www.........',
        '.ww......w...',
        'www......www.',
        'www....wwww..',
        '.ww......www.',
        '.www.....w...',
        '..wwwwww.....',
        '...wwww......'], {'w': W})


def aegypten():
    return drauf(quer(('#ce2b37', 5), (W, 6), ('#171717', 5)), 9, 5, ['..gg..', 'gggggg', 'gggggg', 'g.gg.g', '..gg..', '.gggg.'], {'g': '#c39a33'})


FAHNEN = {
    'de': quer(('#1c1a1a', 5), ('#d8232a', 6), ('#f7c61e', 5)),
    'en': england(),
    'es': spanien(),
    'fr': hoch(('#26479b', 8), (W, 8), ('#e2343f', 8)),
    'pt': brasilien(),
    'id': quer(('#dc2231', 8), (W, 8)),
    'zh': china(),
    'hi': indien(),
    'bn': bangladesch(),
    'sr': serbien(),
    'it': hoch(('#1b8f4b', 8), (W, 8), ('#d4303c', 8)),
    'ca': quer(*(('#d8232a' if i % 2 else '#fbd02d', n) for i, n in enumerate((2, 2, 1, 2, 2, 2, 1, 2, 2)))),
    'tr': tuerkei(),
    'ar': aegypten(),
}

if __name__ == '__main__':
    ZIEL.mkdir(parents=True, exist_ok=True)
    for code, bild in FAHNEN.items():
        assert len(bild) == H and all(len(z) == B for z in bild), code
        im = Image.new('RGB', (B, H))
        im.putdata([tuple(int(f[i:i + 2], 16) for i in (1, 3, 5)) for z in bild for f in z])
        im.save(ZIEL / f'{code}.png', optimize=True)
    print(len(FAHNEN), 'Fahnen')
