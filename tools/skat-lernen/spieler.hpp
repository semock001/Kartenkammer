#pragma once
#include "rechner.hpp"
#include <chrono>
#include <map>
#include <memory>
#include <mutex>
struct Player { double time = 0; long moves = 0; virtual int pick(const Game&, u32, Rng&) = 0; int move(const Game& G, u32 l, Rng& r) { auto t = chrono::steady_clock::now(); int m = pick(G, l, r); time += chrono::duration<double>(chrono::steady_clock::now() - t).count(); moves++; return m; } virtual ~Player() {} };
static shared_ptr<Brain> getBrain(const string& p) { static map<string, shared_ptr<Brain>> have; static mutex m; lock_guard<mutex> l(m); auto& x = have[p]; if (!x) { x = shared_ptr<Brain>((Brain*)aligned_alloc(64, sizeof(Brain)), free); if (!loadBrain(p.c_str(), *x)) { fprintf(stderr, "Hirn %s passt nicht\n", p.c_str()); exit(1); } } return x; }
struct NetPlayer : Player { shared_ptr<Brain> B; int pick(const Game& G, u32 l, Rng&) override { return choose(*B, G, l); } };
/** Offene Karten: gleich wahrscheinliche Verteilungen, jede genau gerechnet (wie Stufe 3, ohne deren Gewichte). */
struct OpenPlayer : Player { Solver S; int n = 60; double cap = 0.12; int margin = 20; int lastGame = -1; bool lastExact = false; int pick(const Game& G, u32 l, Rng& r) override {
  bool ex = G.cards <= 6; S.prepare(G.M, ex); double sum[32] = {0}; int best = -1; auto t0 = chrono::steady_clock::now(); for (int i = 0; i < n; i++) { if (i > 3 && chrono::duration<double>(chrono::steady_clock::now() - t0).count() > cap) break; u32 laid; if (!sampleWorld(G, G.turn, r, S.H, laid)) continue; u32 H[3] = {S.H[0], S.H[1], S.H[2]}; int rest = eyesOf(*G.M, H[0] | H[1] | H[2]) + (G.k ? G.pot : 0); int own = 120 - G.def - rest; int target = 61 - own; if (own >= 61) target = 90 - own; else if (own + rest < 61) target = 31 - own; for (u32 m = l; m; m &= m - 1) { int c = low(m); int v = S.value(G, c, rest, target - 1 - margin, target + margin); double w = (v >= target ? 1 : 0) + 0.2 * max(-1.0, min(1.0, double(v - target) / (margin + 1))); sum[c] += G.turn ? -w : w; } }
  for (u32 m = l; m; m &= m - 1) { int c = low(m); if (best < 0 || sum[c] > sum[best]) best = c; } return best; } };
/* ---------- Verteilungen wiegen: Reizen, Spielwahl, bisherige Karten ---------- */
static const double BIDDER[4][6] = {{20, 4.31, 1.38, 0.01, 0.16, 0.5}, {26, 0.06, 1.34, 0.47, -0.51, 0.14}, {40, 0.06, 0.36, 1.24, -0.52, -0.16}, {999, 0.06, 0.32, 1.85, -0.55, 0.02}};
static inline double logit(double p) { p = min(max(p, 1e-6), 1 - 1e-6); return log(p / (1 - p)); }
static double goesTo(u32 ten, int value, bool first) { double suit = -9; int i = 0; while (BIDDER[i][0] < value) i++; for (int t = 0; t < 4; t++) if (BASEV[t] * (runOf(ten, t) + 1) >= value) suit = max(suit, logit(chanceSuit(ten, t, 8, false))); double g = max(-9., logit(chanceGrand(ten, 8, false))), n = value <= 23 ? logit(chanceNull(ten, false)) : -9; const double* w = BIDDER[i]; return sigm(w[1] + w[2] * suit + w[3] * g + w[4] * n + (first ? w[5] : 0)); }
static u32 rawOf(const Map& M, u32 b) { u32 o = 0; for (; b; b &= b - 1) o |= 1u << M.raw[low(b)]; return o; }
struct DeepPlayer : Player {
  shared_ptr<Brain> B; int worlds = 60, tries = 240; double heat = 0.5, doubt = 0.08, prior = 12, soft = 0; bool read = true; int tail = 5, open = 7, both = 0; double part = 0.5; Solver S; int ln = 0; int lc[12], ld[12]; double lv[12];   // Bewertung der letzten Lage, zum Lernen
  double fits(const Game& G, int p, const u32* H, u32 laid) {   // Logarithmus: Wie gut erklärt diese Verteilung, was die anderen taten?
    double sum = 0; const Map& M = *G.M;
    for (int q = 0; q < 3; q++) if (q != p) { u32 ten = rawOf(M, H[q] | G.gone[q]); int sh = G.rawShown[q]; bool first = q == G.first;
      if (q == 0) { if (!G.hand) { double e = eyesOf(M, laid); double own = 0, all = 0; for (int g = 0; g < 6; g++) { double pr = chanceOf(ten, g, e, false); int v = g == NULLG ? 23 : BASEV[g] * (runOf(ten | rawOf(M, laid), g) + 1); double x = exp(max(-400., outlook(g, pr, v, BIDS[G.rawBid - 1])) / 15); all += x; if (g == M.game) own = x; } sum += log(0.05 + own / all); } else sum += log(0.05 + chanceOf(ten, M.game, 22, false)); }
      else { auto so = [](double x) { return 0.08 + 0.84 * x; }; if (!sh) sum += log(so(1 - goesTo(ten, 18, first))); else { sum += log(so(goesTo(ten, BIDS[sh - 1], first))) + log(so(1 - goesTo(ten, BIDS[min(G.rawBid, NBIDS - 1)], first))); } } }
    if (!G.nh) return sum; Game X = G; for (int q = 0; q < 3; q++) { X.h[q] = H[q] | G.gone[q]; X.gone[q] = 0; X.none[q] = X.led[q] = 0; } X.laid = laid; X.turn = G.first; X.k = 0; X.pot = 0; X.def = 0; X.own = 0; X.cards = 10; X.nh = 0;
    for (int i = 0; i < G.nh; i++) { int c = G.hist[i]; u32 L = X.legal(); if (X.turn != p && (L & (L - 1))) { float v[12]; int l[12], n; choose(*B, X, L, v, l, &n); double hi = -1e9; for (int k = 0; k < n; k++) hi = max<double>(hi, v[k]); double all = 0, own = 0; for (int k = 0; k < n; k++) { double e = exp((v[k] - hi) / heat); all += e; if (l[k] == c) own = e; } sum += log((1 - doubt) * own / all + doubt / n); } X.play(c); }
    return sum;
  }
  struct W { u32 h[3]; u32 laid; double w; };
  int pick(const Game& G, u32 l, Rng& r) override {
    int p = G.turn; if (tail || open) S.prepare(G.M, false); vector<W> all; for (int i = 0; i < tries; i++) { W w; if (!sampleWorld(G, p, r, w.h, w.laid)) continue; w.w = read ? fits(G, p, w.h, w.laid) : 0; all.push_back(w); }
    double hi = -1e9; for (auto& w : all) hi = max(hi, w.w); double sum = 0; for (auto& w : all) { w.w = exp(w.w - hi); sum += w.w; }
    float v[12]; int c[12], n; choose(*B, G, l, v, c, &n); vector<double> tot(n), cnt(n, 0.0), raw(n, 0.0); for (int i = 0; i < n; i++) tot[i] = prior / (1 + exp(-v[i])); vector<char> on(n, 1); double at = r.real() / worlds, acc = 0; size_t j = 0;
    vector<int> pickW; for (int i = 0; i < worlds && !all.empty(); i++) { double want = (at + double(i) / worlds) * sum; while (j + 1 < all.size() && acc + all[j].w < want) acc += all[j++].w; pickW.push_back(j); } for (size_t i = pickW.size(); i > 1; i--) swap(pickW[i - 1], pickW[r.below(i)]);
    int done = 0; for (int wi : pickW) { const W& w = all[wi]; for (int i = 0; i < n; i++) if (on[i]) { Game X = G; for (int q = 0; q < 3; q++) X.h[q] = w.h[q]; X.laid = w.laid; double y = 0, yo = 0; bool two = G.cards <= both;
      if (G.cards <= open || two) { for (int q = 0; q < 3; q++) S.H[q] = X.h[q]; int rest = eyesOf(*G.M, S.H[0] | S.H[1] | S.H[2]) + (G.k ? G.pot : 0); int own = 120 - G.def - rest; int target = own >= 61 ? 90 - own : own + rest < 61 ? 31 - own : 61 - own; int e = own + S.value(X, c[i], rest, target - 21, target + 20); y = yo = reward(e); }
      if (G.cards > open || two) { X.play(c[i]); while (!X.over() && !(X.cards <= tail && !X.k)) { u32 L = X.legal(); X.play(L & (L - 1) ? choose(*B, X, L) : low(L)); }
        if (X.over()) y = reward(120 - X.def); else { for (int q = 0; q < 3; q++) S.H[q] = X.h[q]; int rest = eyesOf(*G.M, S.H[0] | S.H[1] | S.H[2]); int own = 120 - X.def - rest; int target = own >= 61 ? 90 - own : own + rest < 61 ? 31 - own : 61 - own; y = reward(own + S.lead(X.turn, rest, max(0, target - 21), min(rest, target + 20), X.cards, 0)); } if (two) y = part * yo + (1 - part) * y; } double z = p ? 1 - y : y; tot[i] += z; raw[i] += z; cnt[i]++; } done++; if (done % 16 == 0) { double best = -1; for (int i = 0; i < n; i++) if (on[i]) best = max(best, tot[i]); double gap = 1.4 * sqrt(done) * 0.35; int left = 0; for (int i = 0; i < n; i++) if (on[i]) { if (tot[i] < best - gap) on[i] = 0; else left++; } if (left < 2) break; } }
    ln = n; for (int i = 0; i < n; i++) { lc[i] = c[i]; ld[i] = cnt[i]; lv[i] = cnt[i] ? raw[i] / cnt[i] : tot[i] / prior; } int b = -1; for (int i = 0; i < n; i++) if (on[i] && (b < 0 || tot[i] > tot[b])) b = i; return c[b];
  }
};
static unique_ptr<Player> makePlayer(const string& s) { vector<string> a; string t; for (char ch : s + ":") if (ch == ':') { a.push_back(t); t.clear(); } else t += ch;
  if (a[0] == "netz") { auto p = make_unique<NetPlayer>(); p->B = getBrain(a[1]); return p; } if (a[0] == "offen") { auto p = make_unique<OpenPlayer>(); if (a.size() > 1) p->n = stoi(a[1]); if (a.size() > 2) p->cap = stod(a[2]) / 1000; return p; } if (a[0] == "tief") { auto p = make_unique<DeepPlayer>(); p->B = getBrain(a[1]); if (a.size() > 2) p->worlds = stoi(a[2]); if (a.size() > 3) p->tries = stoi(a[3]); if (a.size() > 4) p->heat = stod(a[4]); if (a.size() > 5) p->prior = stod(a[5]); if (a.size() > 6) p->tail = stoi(a[6]); if (a.size() > 7) p->open = stoi(a[7]); if (a.size() > 8) p->both = stoi(a[8]); if (a.size() > 9) p->part = stod(a[9]); if (p->tries <= p->worlds) p->read = false; return p; } exit(2); }
