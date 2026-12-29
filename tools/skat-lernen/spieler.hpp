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
static unique_ptr<Player> makePlayer(const string& s) { vector<string> a; string t; for (char ch : s + ":") if (ch == ':') { a.push_back(t); t.clear(); } else t += ch;
  if (a[0] == "netz") { auto p = make_unique<NetPlayer>(); p->B = getBrain(a[1]); return p; } if (a[0] == "offen") { auto p = make_unique<OpenPlayer>(); if (a.size() > 1) p->n = stoi(a[1]); if (a.size() > 2) p->cap = stod(a[2]) / 1000; return p; } exit(2); }
