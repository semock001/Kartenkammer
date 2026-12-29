// Üben: spielt gegen sich selbst und lernt aus den Ergebnissen. lern <pool> <hirn> <minuten> <faeden> [rate] [start-schritt]
#include "netz.hpp"
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <mutex>
#include <thread>
struct Sample { uint16_t f[80]; u8 n, out, type, role; };
struct Barrier { mutex m; condition_variable c; int n, w = 0, g = 0; explicit Barrier(int k) : n(k) {} void wait() { unique_lock<mutex> l(m); int x = g; if (++w == n) { g++; w = 0; c.notify_all(); } else c.wait(l, [&] { return g != x; }); } };
int main(int c, char** v) {
  initAll(); const char* pool = v[1]; const char* file = v[2]; double minutes = atof(v[3]); int T = atoi(v[4]); double rate0 = c > 5 ? atof(v[5]) : 1e-3; double rate1 = c > 6 ? atof(v[6]) : 1e-4;
  vector<Deal> P; { FILE* f = fopen(pool, "rb"); Deal d; vector<Deal> buf(65536); size_t k; while ((k = fread(buf.data(), sizeof(Deal), buf.size(), f))) for (size_t i = 0; i < k; i++) if (buf[i].game != NULLG) P.push_back(buf[i]); fclose(f); } size_t hold = min<size_t>(100000, P.size() / 5); size_t N = P.size() - hold;
  static Brain B, M1, M2; Rng r0(time(0)); if (!loadBrain(file, B)) for (auto& x : B.n) for (auto& y : x) initNet(y, r0); memset(&M1, 0, sizeof M1); memset(&M2, 0, sizeof M2);
  vector<Brain*> G; for (int t = 0; t < T; t++) G.push_back((Brain*)aligned_alloc(64, sizeof(Brain))); for (auto g : G) memset(g, 0, sizeof *g);
  vector<array<array<long, 3>, 2>> cnt(T); vector<double> loss(T), lossN(T), wins(T), games(T); Barrier bar(T); atomic<long> step{0}; auto t0 = chrono::steady_clock::now(); atomic<bool> stop{false}; double rate = rate0; const int K = 192 / T; long total = 0;
  auto work = [&](int t) {
    Rng r(time(0) * 31 + t * 977 + 5); vector<Sample> S; S.reserve(64);
    while (!stop) {
      for (auto& a : cnt[t]) a.fill(0); Brain& g = *G[t];
      for (int i = 0; i < K; i++) {
        const Deal& D = P[r.next() % N]; Game X; X.start(D); S.clear(); double eps = r.real() < 0.5 ? 0.02 : 0.06; bool soft = r.real() < 0.35;
        while (!X.over()) {
          u32 L = X.legal(); if (!(L & (L - 1))) { X.play(low(L)); continue; }
          S.emplace_back(); Sample& s = S.back(); u8 d[5]; s.n = features(X, s.f, d); s.type = X.M->game == GRAND; s.role = X.turn; int pick = -1; const Net& Q = B.n[s.type][s.role];
          if (r.real() < eps) { int k = r.below(pop(L)); u32 m = L; while (k--) m &= m - 1; pick = low(m); } else { Act a; body(Q, s.f, s.n, a); float best = -1e9; for (u32 m = L; m; m &= m - 1) { int b = low(m); float q = head(Q, a, b + d[X.M->gr[b]] - 32); if (soft) q += 0.12f * -logf(-logf(float(r.real()) * 0.999998f + 1e-6f)); if (q > best) { best = q; pick = b; } } }
          s.out = pick + d[X.M->gr[pick]] - 32; X.play(pick);
        }
        int e = 120 - X.def; float y = reward(e); wins[t] += e >= 61; games[t]++;
        for (const Sample& s : S) {
          const Net& Q = B.n[s.type][s.role]; Net& W = g.n[s.type][s.role]; cnt[t][s.type][s.role]++; Act a; body(Q, s.f, s.n, a); float z = head(Q, a, s.out); float p = 1 / (1 + expf(-z)); float want = s.role ? 1 - y : y; float e0 = p - want; loss[t] += e0 * e0; lossN[t]++;
          float g2[H2]; for (int j = 0; j < H2; j++) { g2[j] = a.h2[j] > 0 ? e0 * Q.w3[s.out][j] : 0; W.w3[s.out][j] += e0 * a.h2[j]; } W.b3[s.out] += e0;
          alignas(64) float g1[H1]; memset(g1, 0, sizeof g1); for (int o = 0; o < H2; o++) if (g2[o] != 0) { float q = g2[o]; W.b2[o] += q; const float* __restrict w = Q.w2[o]; float* __restrict gw = W.w2[o]; for (int j = 0; j < H1; j++) { g1[j] += q * w[j]; gw[j] += q * a.h1[j]; } }
          for (int j = 0; j < H1; j++) g1[j] = a.h1[j] > 0 ? g1[j] : 0; for (int j = 0; j < H1; j++) W.b1[j] += g1[j]; for (int i2 = 0; i2 < s.n; i2++) { float* __restrict gw = W.w1[s.f[i2]]; for (int j = 0; j < H1; j++) gw[j] += g1[j]; }
        }
      }
      bar.wait();
      { // Schritt: jeder Faden nimmt einen Teil der Netze
        double st = step + 1; double c1 = 1 - pow(0.9, st), c2 = 1 - pow(0.999, st); float lr = rate * sqrt(c2) / c1;
        size_t all = 6 * NP, lo = all * t / T, hi = all * (t + 1) / T; float* w = (float*)&B; float* m1 = (float*)&M1; float* m2 = (float*)&M2; 
        for (int k = 0; k < 6; k++) { size_t a = max(lo, k * NP), b = min(hi, (k + 1) * NP); if (a >= b) continue; long n = 0; for (int u = 0; u < T; u++) n += cnt[u][k / 3][k % 3]; if (!n) continue; float inv = 1.0f / n; for (int u = 1; u < T; u++) { float* __restrict x = (float*)G[0]; float* __restrict y = (float*)G[u]; for (size_t i = a; i < b; i++) { x[i] += y[i]; y[i] = 0; } } float* __restrict x = (float*)G[0]; for (size_t i = a; i < b; i++) { float q = x[i] * inv; x[i] = 0; m1[i] = 0.9f * m1[i] + 0.1f * q; m2[i] = 0.999f * m2[i] + 0.001f * q * q; w[i] -= lr * m1[i] / (sqrtf(m2[i]) + 1e-7f); } }
      }
      bar.wait();
      if (t == 0) { step++; double el = chrono::duration<double>(chrono::steady_clock::now() - t0).count(); double part = min(1.0, el / (minutes * 60)); rate = rate0 * pow(rate1 / rate0, part); if (step % 4000 == 0) { double l = 0, ln = 0, w = 0, gm = 0; for (int u = 0; u < T; u++) { l += loss[u]; ln += lossN[u]; w += wins[u]; gm += games[u]; loss[u] = lossN[u] = wins[u] = games[u] = 0; } total += gm; printf("%6.1f min  Schritt %ld  Partien %.1f Mio  Fehler %.5f  Alleinspieler gewinnt %.2f%%  Rate %.5f\n", el / 60, step.load(), total / 1e6, l / ln, 100 * w / gm, rate); fflush(stdout); saveBrain(file, B); } if (part >= 1) stop = true; }
      bar.wait();
    }
  };
  vector<thread> ts; for (int t = 0; t < T; t++) ts.emplace_back(work, t); for (auto& t : ts) t.join(); saveBrain(file, B); printf("fertig: %ld Schritte\n", step.load());
}
