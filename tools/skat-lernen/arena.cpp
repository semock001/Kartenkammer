// Vergleich: arena <pool> <partien> <faeden> <A> <B>. Spieler: netz:<datei> | offen:<verteilungen> | tief:<datei>:<verteilungen>:<hitze>
#include "rechner.hpp"
#include "spieler.hpp"
#include <atomic>
#include <mutex>
#include <thread>
int main(int c, char** v) {
  initAll(); vector<Deal> P; { FILE* f = fopen(v[1], "rb"); fseek(f, 0, SEEK_END); long z = ftell(f) / sizeof(Deal); long take = min(z, 100000l); fseek(f, (z - take) * sizeof(Deal), SEEK_SET); P.resize(take); take = fread(P.data(), sizeof(Deal), take, f); P.resize(take); fclose(f); vector<Deal> Q; for (auto& d : P) if (d.game != NULLG) Q.push_back(d); P = Q; }
  long n = min<long>(atol(v[2]), P.size()); int T = atoi(v[3]); atomic<long> next{0}; mutex mu; struct Row { double n = 0, aa = 0, bb = 0, ab = 0, ba = 0, d = 0, dd = 0, da = 0, dda = 0, db = 0, ddb = 0; }; Row R[3]; double ta = 0, tb = 0; long ma = 0, mb = 0;
  vector<thread> ts; for (int t = 0; t < T; t++) ts.emplace_back([&, t] {
    Rng r(4711 + t); auto A = makePlayer(v[4]), B = makePlayer(v[5]); Row L[2]; while (true) { long i = next++; if (i >= n) break; const Deal& D = P[P.size() - 1 - i]; float y[2][2]; for (int a = 0; a < 2; a++) for (int b = 0; b < 2; b++) { if (a == b && a == 1 && !strcmp(v[4], v[5])) {} Game X; X.start(D); Rng rr(i * 7 + 1); while (!X.over()) { u32 l = X.legal(); int m; if (!(l & (l - 1))) m = low(l); else m = ((X.turn == 0 ? a : b) ? B : A)->move(X, l, rr); X.play(m); } int e = 120 - X.def; y[a][b] = e >= 61; }
      Row& q = L[D.game == GRAND]; q.n++; q.aa += y[0][0]; q.bb += y[1][1]; q.ab += y[0][1]; q.ba += y[1][0]; double d = (y[0][1] - y[1][0]); q.d += d; q.dd += d * d; double da = (y[0][0] - y[1][0] + y[0][1] - y[1][1]) / 2, db = (y[0][1] - y[0][0] + y[1][1] - y[1][0]) / 2; q.da += da; q.dda += da * da; q.db += db; q.ddb += db * db; }
    lock_guard<mutex> l(mu); ta += A->time; tb += B->time; ma += A->moves; mb += B->moves; for (int g = 0; g < 2; g++) for (Row* q : {&R[g], &R[2]}) { double* x = (double*)q; double* z = (double*)&L[g]; for (size_t k = 0; k < sizeof(Row) / 8; k++) x[k] += z[k]; } });
  for (auto& t : ts) t.join(); const char* name[] = {"Farbspiel", "Grand", "zusammen"}; printf("A = %s\nB = %s\n", v[4], v[5]); for (int g = 0; g < 3; g++) { Row& q = R[g]; if (!q.n) continue; auto se = [&](double s, double ss) { double m = s / q.n; return sqrt(max(0., ss / q.n - m * m) / q.n) * 100; }; printf("%-10s %6.0f  Alleinspieler gewinnt: A/A %.1f  B/B %.1f  A gegen B %.1f  B gegen A %.1f  | A besser um %.2f ± %.2f (allein %.2f ± %.2f, Gegenspiel %.2f ± %.2f)\n", name[g], q.n, 100 * q.aa / q.n, 100 * q.bb / q.n, 100 * q.ab / q.n, 100 * q.ba / q.n, 100 * q.d / q.n, se(q.d, q.dd), 100 * q.da / q.n, se(q.da, q.dda), 100 * q.db / q.n, se(q.db, q.ddb)); } printf("ms je Zug: A %.2f, B %.2f\n", 1000 * ta / max(1l, ma), 1000 * tb / max(1l, mb));
}
