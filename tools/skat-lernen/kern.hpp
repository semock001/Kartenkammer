// Skat-Kern: Karten, Regeln, Blattbewertung, Reizen. Nachbau der Teile aus packs/games/skat/ai.js, die zum Üben nötig sind.
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
using namespace std; typedef uint32_t u32; typedef uint64_t u64; typedef uint8_t u8;
struct Rng { u64 s; explicit Rng(u64 x = 1) : s(x * 0x9e3779b97f4a7c15ull + 0x1234567) { for (int i = 0; i < 4; i++) next(); } u64 next() { s ^= s << 13; s ^= s >> 7; s ^= s << 17; return s * 0x2545F4914F6CDD1Dull; } u32 below(u32 n) { return (u64(u32(next() >> 32)) * n) >> 32; } double real() { return (next() >> 11) * (1.0 / 9007199254740992.0); } };
static inline int pop(u32 x) { return __builtin_popcount(x); } static inline int top(u32 x) { return 31 - __builtin_clz(x); } static inline int low(u32 x) { return __builtin_ctz(x); }
// Rohe Karte: Farbe * 8 + Rang. Rang 0..6 = 7 8 9 D K 10 A, 7 = Bube. Farben 0 Kreuz, 1 Pik, 2 Herz, 3 Karo.
static const int EYR[8] = {0, 0, 0, 3, 4, 10, 11, 2};
static inline int eyesRaw(u32 m) { int e = 0; for (; m; m &= m - 1) e += EYR[low(m) & 7]; return e; }
enum { GRAND = 4, NULLG = 5 };
static const int BASEV[6] = {12, 11, 10, 9, 24, 23};
/** Karten eines Spiels als Bits: Trumpf unten, danach je Farbe sieben Bits. */
struct Map { int game; int bit[32]; int raw[32]; int groups; int sh[5]; u32 gm[5]; u8 gr[32]; u8 ey[32]; };
static Map MAPS[5];
static void initMaps() {
  for (int g = 0; g < 5; g++) { Map& M = MAPS[g]; M.game = g; M.groups = g == GRAND ? 5 : 4; memset(M.gm, 0, sizeof M.gm); int slot = 1; int at[4];
    if (g == GRAND) { M.sh[0] = 0; for (int s = 0; s < 4; s++) { at[s] = 4 + 7 * s; M.sh[s + 1] = at[s]; } } else { M.sh[0] = 0; for (int s = 0; s < 4; s++) if (s == g) at[s] = 0; else { at[s] = 11 + 7 * (slot - 1); M.sh[slot++] = at[s]; } M.sh[4] = 32; }
    for (int c = 0; c < 32; c++) { int s = c >> 3, r = c & 7; int b = r == 7 ? (g == GRAND ? 3 - s : 10 - s) : at[s] + r; M.bit[c] = b; M.raw[b] = c; M.ey[b] = EYR[r]; int gr = 0; if (r != 7 && s != g) for (int k = 1; k < 5; k++) if (M.sh[k] == at[s]) gr = k; M.gr[b] = gr; M.gm[gr] |= 1u << b; } }
}
static inline u32 toBits(const Map& M, u32 raw) { u32 o = 0; for (; raw; raw &= raw - 1) o |= 1u << M.bit[low(raw)]; return o; }
static inline int eyesOf(const Map& M, u32 m) { int e = 0; for (; m; m &= m - 1) e += M.ey[low(m)]; return e; }

/* ---------- Blattbewertung wie in ai.js ---------- */
static const double SUIT_W[16] = {-16.26, 1.63, 2.29, 1.58, 0.97, 0.65, 1.16, 0.71, 2.42, 0.94, 0.29, 0.0, 1.13, 0.7, 0.49, -0.89};
static const double GRAND_W[21] = {-0.04, 1.85, 0.42, -0.03, -0.12, 0.6, 0.23, -0.98, -1.01, -0.67, -1.32, 0.25, -0.33, 0.58, -0.07, 1.03, 1.21, 2.28, 1.21, -0.18, -0.16};
static const double NULL_W[10] = {2.02, -1.12, -0.59, -0.49, 0.01, -0.21, 1.64, -0.39, -0.66, 0.35};
static inline double sigm(double x) { return 1 / (1 + exp(-x)); }
static int GAPS[256][4];
static const int NR[8] = {0, 1, 2, 5, 6, 3, 7, 4};   // Rang (roh) → Nullrang: 7 8 9 10 B D K A
static void initGaps() { for (int x = 0; x < 256; x++) { int e[4] = {0, 0, 0, 0}, k = 0; for (int r = 0; r < 8; r++) if (x >> r & 1) { e[min(k, 3)] += max(0, r - 2 * k); k++; } memcpy(GAPS[x], e, sizeof e); } }
static inline int jacksOf(u32 h) { return (h >> 7 & 1) * 8 | (h >> 15 & 1) * 4 | (h >> 23 & 1) * 2 | (h >> 31 & 1); }
static double chanceSuit(u32 h, int t, double laid, bool first) {
  int j = jacksOf(h); u32 tr = h >> (8 * t) & 127; int aces = 0, tens = 0, guarded = 0, blank = 0, voids = 0, open = 0;
  for (int s = 0; s < 4; s++) { if (s == t) continue; u32 x = h >> (8 * s) & 127; if (!x) { voids++; continue; } int safe = 0; if (x & 64) { aces++; safe = 1; if (x & 32) { tens++; safe = 2; } } else if (x & 32) { if (pop(x) > 1) guarded++; else blank++; } if (pop(x) > safe) open++; }
  double f[16] = {1, double(pop(j) + pop(tr)), double(j >> 3), double(j >> 2 & 1), double(j >> 1 & 1), double(j & 1), double(tr >> 6), double(tr >> 5 & 1), double(aces), double(tens), double(guarded), double(blank), double(voids), laid / 10, first ? 1. : 0., double(open)};
  double x = 0; for (int i = 0; i < 16; i++) x += SUIT_W[i] * f[i]; return sigm(0.95 + 0.7 * x);
}
static double chanceGrand(u32 h, double laid, bool first) {
  int j = jacksOf(h), nj = pop(j); int aces = 0, tens = 0, tailLong = 0, tail = 0, weakSuits = 0, weak = 0, guarded = 0, blank = 0, pair = 0, voids = 0;
  for (int s = 0; s < 4; s++) { u32 x = h >> (8 * s) & 127; if (!x) { voids++; continue; } int len = pop(x); if (x & 64) { aces++; if (x & 32) { tens++; tailLong += len - 2; } else tail += len - 1; } else { weakSuits++; weak += len; if (x & 32) { if (len > 1) guarded++; else blank++; if (x & 16) pair++; } } }
  double f[21] = {1, double(j >> 3), double(j >> 2 & 1), double(j >> 1 & 1), double(j & 1), double(aces), double(tens), double(tailLong), double(tail), double(weakSuits), double(weak), double(guarded), double(blank), double(pair), double(voids), laid / 10, first ? 1. : 0., nj >= 2 ? 1. : 0., nj >= 3 ? 1. : 0., (j >> 2) == 3 ? 1. : 0., first ? double(nj) : 0.};
  double x = 0; for (int i = 0; i < 21; i++) x += GRAND_W[i] * f[i]; return sigm(0.4 + 0.9 * x);
}
static double chanceNull(u32 h, bool first) {
  double f[10] = {1, 0, 0, 0, 0, 0, 0, 0, 0, first ? 1. : 0.}; for (int s = 0; s < 4; s++) { u32 raw = h >> (8 * s) & 255; if (!raw) { f[5]++; continue; } u32 x = 0; for (int r = 0; r < 8; r++) if (raw >> r & 1) x |= 1u << NR[r]; int worst = 0; for (int i = 0; i < 4; i++) { f[1 + i] += GAPS[x][i]; worst = max(worst, GAPS[x][i]); } if (pop(x) == 1 && x > 2) f[6]++; if (worst) f[7]++; f[8] = max(f[8], double(worst)); }
  double y = 0; for (int i = 0; i < 10; i++) y += NULL_W[i] * f[i]; return sigm(0.5 + 0.4 * y);
}
static double chanceOf(u32 h, int g, double laid, bool first) { return g == NULLG ? chanceNull(h, first) : g == GRAND ? chanceGrand(h, laid, first) : chanceSuit(h, g, laid, first); }
static int runOf(u32 h, int g) {   // Spitzen
  int o[11] = {7, 15, 23, 31}; int n = 4; if (g != GRAND) for (int r = 6; r >= 0; r--) o[n++] = g * 8 + r; bool a = h >> o[0] & 1; int k = 1; while (k < n && bool(h >> o[k] & 1) == a) k++; return k;
}
static double expected(double p, double v) { return p * (v + 50) - (1 - p) * (2 * v + 90); }
static double outlook(int g, double p, int value, int bid) {
  if (g == NULLG) return bid <= 23 ? expected(p, 23) : bid <= 46 ? expected(p * p, 46) : -1e9; if (value >= bid) return expected(p, value);
  return expected(p * (p > 0.95 ? 0.3 : 0.05), BASEV[g] * ((bid + BASEV[g] - 1) / BASEV[g]));
}
struct Plan { int game; u32 laid; double p, ev; int value; };
static const u32 JACKS = 0x80808080u;
static inline u32 trumpRaw(int g) { return JACKS | (g < 4 ? 127u << (8 * g) : 0); }
template <class F> static void eachLaid(u32 twelve, int g, F f) { u32 loose = g == NULLG ? twelve : twelve & ~trumpRaw(g); if (pop(loose) < 2) loose = twelve; for (u32 a = loose; a; a &= a - 1) for (u32 b = a & (a - 1); b; b &= b - 1) f((a & -a) | (b & -b)); }
/** Bestes Spiel je Spielart für zwölf Karten: Chance und Wert. */
static void bestGames(u32 twelve, bool first, double* p, int* value, u32* laid = nullptr) {
  for (int g = 0; g < 6; g++) { p[g] = -1; if (g < 4 && pop(twelve & trumpRaw(g)) < 5) continue; eachLaid(twelve, g, [&](u32 l) { double x = chanceOf(twelve & ~l, g, eyesRaw(l), first); if (x > p[g]) { p[g] = x; if (laid) laid[g] = l; } }); value[g] = g == NULLG ? 23 : BASEV[g] * (runOf(twelve, g) + 1); }
}
static const int BIDS[] = {18, 20, 22, 23, 24, 27, 30, 33, 35, 36, 40, 44, 45, 46, 48, 50, 54, 55, 59, 60, 63, 66, 70, 72, 77, 80, 81, 84, 88, 90, 96, 99, 100, 108, 110, 117, 120, 121, 126, 130, 132, 135, 140, 143, 144, 150, 153, 154, 156, 160, 162, 165, 168, 170, 176, 180, 187, 192, 198, 204, 216, 240, 264}; static const int NBIDS = sizeof BIDS / sizeof *BIDS;
/** Wie viele Gebote geht dieses Blatt mit? Gemittelt über tries zufällige Skats. */
static int limitOf(u32 ten, bool first, double courage, int tries, Rng& r) {
  vector<array<double, 6>> ps(tries); vector<array<int, 6>> vs(tries); u32 rest = ~ten; int list[22], n = 0; for (u32 m = rest; m; m &= m - 1) list[n++] = low(m);
  for (int i = 0; i < tries; i++) { int a = r.below(22), b = r.below(21); if (b >= a) b++; bestGames(ten | 1u << list[a] | 1u << list[b], first, ps[i].data(), vs[i].data()); }
  int k = 0; for (; k < NBIDS; k++) { double sum = 0; for (int i = 0; i < tries; i++) { double best = -1e9; for (int g = 0; g < 6; g++) if (ps[i][g] >= 0) best = max(best, outlook(g, ps[i][g], vs[i][g], BIDS[k])); sum += best; } if (sum / tries <= courage) break; } return k;
}
/** Ein fertiges Spiel: alles, was zum Ausspielen nötig ist. Sitz 0 kommt heraus. */
struct Deal { u32 h[3]; u32 skat; u8 decl, game, hand, bid; u8 shown[3]; u8 value; };   // h, skat roh (nach dem Drücken); bid: Nummer des Gebots, shown: so viele Gebote hat jeder gezeigt (0 = gepasst)
static double VARIETY = 0;
static bool makeDeal(Rng& r, Deal& D, double looseness) {
  int deck[32]; for (int i = 0; i < 32; i++) deck[i] = i; for (int i = 31; i; i--) swap(deck[i], deck[r.below(i + 1)]);
  u32 h[3] = {0, 0, 0}, sk = 0; for (int i = 0; i < 30; i++) h[i / 10] |= 1u << deck[i]; sk = 1u << deck[30] | 1u << deck[31];
  int lim[3]; for (int p = 0; p < 3; p++) lim[p] = limitOf(h[p], p == 0, -30 - looseness * r.real(), 14, r);
  int shown[3] = {0, 0, 0}; int level = 0; auto duel = [&](int caller, int holder) { while (true) { if (level >= lim[caller]) return holder; level++; shown[caller] = level; if (level > lim[holder]) return caller; shown[holder] = level; } };   // Gebot Nummer level (ab 1)
  int w = duel(1, 0); { int c = 2, hld = w; while (true) { if (level >= lim[c]) { w = hld; break; } level++; shown[c] = level; if (level > lim[hld]) { w = c; break; } shown[hld] = level; } }
  if (level == 0) { if (lim[w] < 1) return false; level = 1; shown[w] = 1; }
  int bid = BIDS[level - 1]; bool first = w == 0; D.decl = w; D.bid = level; for (int p = 0; p < 3; p++) D.shown[p] = shown[p];
  // Handspiel ab und zu, wenn es stark ist
  if (r.real() < 0.5) { int bg = -1; double be = 40; for (int g = 0; g < 5; g++) { double p = chanceOf(h[w], g, (120 - eyesRaw(h[w])) / 11.0, first); int v = BASEV[g] * (runOf(h[w], g) + 2); if (v >= bid && p > 0.72) { double e = expected(p, v); if (e > be) { be = e; bg = g; } } } if (bg >= 0) { D.game = bg; D.hand = 1; D.value = min(255, BASEV[bg] * (runOf(h[w] | sk, bg) + 2)); for (int p = 0; p < 3; p++) D.h[p] = h[p]; D.skat = sk; return true; } }
  u32 twelve = h[w] | sk; vector<Plan> L; for (int g = 0; g < 6; g++) { if (g == NULLG && bid > 46) continue; if (g < 4 && pop(twelve & trumpRaw(g)) < 5) continue; int v = g == NULLG ? 23 : BASEV[g] * (runOf(twelve, g) + 1); eachLaid(twelve, g, [&](u32 l) { double p = chanceOf(twelve & ~l, g, eyesRaw(l), first); L.push_back({g, l, p, outlook(g, p, v, bid) + (r.real() - 0.5) * 12, v}); }); }
  if (L.empty()) return false; auto it = max_element(L.begin(), L.end(), [](const Plan& a, const Plan& b) { return a.ev < b.ev; }); if (VARIETY > 0 && r.real() < VARIETY) { sort(L.begin(), L.end(), [](const Plan& a, const Plan& b) { return a.ev > b.ev; }); size_t k = r.real() < 0.7 ? min<size_t>(12, L.size()) : min<size_t>(60, L.size()); it = L.begin() + r.below(k); if (it->game != NULLG && r.real() < 0.12) { u32 l = 0; while (pop(l) < 2) { u32 b = 1u << r.below(32); if (twelve & b) l |= b; } it->laid = l; } } D.game = it->game; D.hand = 0; D.value = min(255, max(it->value, bid)); for (int p = 0; p < 3; p++) D.h[p] = h[p]; D.h[w] = twelve & ~it->laid; D.skat = it->laid; return true;
}
static void initAll() { initMaps(); initGaps(); }
