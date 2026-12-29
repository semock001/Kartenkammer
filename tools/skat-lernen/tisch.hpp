#pragma once
#include "wertnetz.hpp"
struct Bidder { bool net = true; double courage = -36, alone = -30, foe = 0.25, shy = 0.16; int tries = 40; int trials = 0; double trust = 60; int top = 6; };
struct Hope { double z[5][3]; int val[6]; double pn; };   // je Spielart die beste Drückung: Logits für 61, 90, unter 31
static inline double evOf(int g, const double* z, int val, int bid, double shift) { double p = sigm(z[0] + shift), s = sigm(z[1] + shift), q = sigm(z[2] - shift); if (val >= bid) return p * (val + 50) + min(s, p) * BASEV[g] - (1 - p) * (2 * val + 90) - min(q, 1 - p) * 2 * BASEV[g]; int need = BASEV[g] * ((bid + BASEV[g] - 1) / BASEV[g]); return s * (need + 50) - (1 - s) * (2 * need + 90); }
/** Beste Drückung für ein Spiel. top: nur die nach der Formel besten so vielen fragen das Netz (0: alle, auch Trumpf). */
static double bestLaid(const VBrain& W, u32 twelve, int g, int pos, const int* sh, int bidBin_, int bid, int topN, u32& laid, double* z3) {
  const Map& M = MAPS[g]; int val = BASEV[g] * (runOf(twelve, g) + 1); double best = -1e9; auto ask = [&](u32 l) { uint16_t f[64]; int k = valueFeatures(M, toBits(M, twelve & ~l), toBits(M, l), false, pos, sh, bidBin_, f); float h1[V1], h2[V2], z[VO]; valueBody(W.n[g == GRAND], f, k, h1, h2); valueHead(W.n[g == GRAND], h2, z); double d[3] = {z[0], z[1], z[2]}; double e = evOf(g, d, val, bid, 0); if (e > best) { best = e; laid = l; memcpy(z3, d, sizeof d); } };
  if (!topN) { for (u32 a = twelve; a; a &= a - 1) for (u32 b = a & (a - 1); b; b &= b - 1) ask((a & -a) | (b & -b)); return best; }
  vector<pair<double, u32>> L; eachLaid(twelve, g, [&](u32 l) { L.push_back({-chanceOf(twelve & ~l, g, eyesRaw(l), pos == 0), l}); }); size_t n = min<size_t>(topN, L.size()); partial_sort(L.begin(), L.begin() + n, L.end()); for (size_t i = 0; i < n; i++) ask(L[i].second); return best;
}
struct Seat { u32 ten; vector<Hope> H; double handEv; };
