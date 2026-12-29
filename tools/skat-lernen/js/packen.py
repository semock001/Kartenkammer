# packen.py <netz.net> <ai.js>: legt das Netz als Text in ai.js ab (Gewichte in 8 Bit, feste Anteile in 16 Bit)
import sys, base64, re, numpy as np
f = open(sys.argv[1], 'rb'); F, H1, H2 = np.frombuffer(f.read(12), np.int32); d = np.frombuffer(f.read(), np.float32); out = bytearray(); scales = []; size = len(d) // 6
def cut(a, bits, clip=None):
    m = np.abs(a).max() if clip is None else min(np.abs(a).max(), np.quantile(np.abs(a), clip) * 1.05); top = 127 if bits == 8 else 32767; s = m / top; q = np.clip(np.round(a / s), -top, top); scales.append(float('%.6g' % s)); out.extend(q.astype(np.int8 if bits == 8 else '<i2').tobytes())
for k in range(6):
    x = d[k * size:(k + 1) * size]; i = 0
    def part(*shape):
        global i
        n = int(np.prod(shape)); r = x[i:i + n].reshape(shape); i += n; return r
    w1 = part(F, H1); b1 = part(H1); w2 = part(H2, H1); b2 = part(H2); w3 = part(32, H2); b3 = part(32)
    cut(w1, 8, 0.9999); cut(b1, 16); cut(w2.T, 8, 0.9999); cut(b2, 16); cut(w3, 8); cut(b3, 16)
js = open(sys.argv[2]).read(); neu = "const NETZ = { h: [%d, %d], s: [%s], w: '%s' };/*NETZ*/" % (H1, H2, ', '.join(map(str, scales)), base64.b64encode(bytes(out)).decode())
js, n = re.subn(r"const NETZ = .*?/\*NETZ\*/", lambda m: neu, js, count=1, flags=re.S); assert n == 1; open(sys.argv[2], 'w').write(js); print(H1, H2, len(neu) // 1024, 'KB')
if len(sys.argv) > 3:   # Wertnetz: alles in 16 Bit
    d = np.frombuffer(open(sys.argv[3], 'rb').read(), np.float32); size = len(d) // 2; out = bytearray(); scales = []; VF = 128; V1, V2 = 128, 32
    for k in range(2):
        x = d[k * size:(k + 1) * size]; i = 0; w1 = part(VF, V1); b1 = part(V1); w2 = part(V2, V1); b2 = part(V2); w3 = part(3, V2); b3 = part(3)
        for m, bits in ((w1, 8), (b1, 16), (w2.T, 8), (b2, 16), (w3, 16), (b3, 16)): cut(m, bits, 0.9998 if bits == 8 else None)
    js = open(sys.argv[2]).read(); neu = "const WERT = { h: [%d, %d], s: [%s], w: '%s' };/*WERT*/" % (V1, V2, ', '.join(map(str, scales)), base64.b64encode(bytes(out)).decode())
    js, n = re.subn(r"const WERT = .*?/\*WERT\*/", lambda m: neu, js, count=1, flags=re.S); assert n == 1; open(sys.argv[2], 'w').write(js); print('Wert', len(neu) // 1024, 'KB')
if len(sys.argv) > 4:   # Glaubwürdigkeit, vier Netze in 16 Bit
    d = np.frombuffer(open(sys.argv[4], 'rb').read(), np.float32); size = len(d) // 4; out = bytearray(); scales = []; V1, V2 = next((a, b) for a, b in ((128, 32), (48, 16)) if 0 <= size - (VF * a + a + a * b + b + 3 * b + 3) < 16)
    for k in range(4):
        x = d[k * size:(k + 1) * size]; i = 0; w1 = part(VF, V1); b1 = part(V1); w2 = part(V2, V1); b2 = part(V2); w3 = part(3, V2); b3 = part(3)
        for m, bits in ((w1, 8), (b1, 16), (w2.T, 8), (b2, 16), (w3, 16), (b3, 16)): cut(m, bits, None)
    js = open(sys.argv[2]).read(); neu = "const GLAUB = { h: [%d, %d], s: [%s], w: '%s' };/*GLAUB*/" % (V1, V2, ', '.join(map(str, scales)), base64.b64encode(bytes(out)).decode())
    js, n = re.subn(r"const GLAUB = .*?/\*GLAUB\*/", lambda m: neu, js, count=1, flags=re.S); assert n == 1; open(sys.argv[2], 'w').write(js); print('Glaub', len(neu) // 1024, 'KB')
