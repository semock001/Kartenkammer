// Wertnetz: Wie oft gewinnt dieses Blatt, wenn alle gut spielen? Eingabe: zehn Karten, Gedrücktes, Platz, Reizen.
#pragma once
#include "netz.hpp"
#ifndef VV1
#define VV1 128
#define VV2 32
#endif
static const int VF = 128, V1 = VV1, V2 = VV2, VO = 3;
struct alignas(64) VNet { float w1[VF][V1]; float b1[V1]; float w2[V2][V1]; float b2[V2]; float w3[VO][V2]; float b3[VO]; };
struct VBrain { VNet n[2]; };
static int valueFeatures(const Map& M, u32 own, u32 laid, bool hand, int pos, const int* shown, int bid, uint16_t* f) {   // pos: 0 kommt heraus, 1 Mitte, 2 hinten · shown: Sitz danach, Sitz davor
  int ng = M.groups; u32 key[5]; int ord[5]; if (hand) laid = 0; for (int g = 1; g < ng; g++) { u32 a = own >> M.sh[g] & 127, o = laid >> M.sh[g] & 127; key[g] = u32(pop(a)) << 16 | a << 8 | o; ord[g] = g; } for (int i = 2; i < ng; i++) for (int j = i; j > 1 && key[ord[j]] > key[ord[j - 1]]; j--) swap(ord[j], ord[j - 1]);
  int to[5]; to[0] = 0; for (int i = 1; i < ng; i++) to[ord[i]] = i; int n = 0; auto put = [&](u32 m, int base) { for (; m; m &= m - 1) { int b = low(m), g = M.gr[b]; f[n++] = base + b + M.sh[to[g]] - M.sh[g]; } }; put(own, 0); put(laid, 32);
  f[n++] = 64 + pos; f[n++] = 67 + shown[0]; f[n++] = 72 + shown[1]; f[n++] = 77 + bid; if (hand) f[n++] = 82; f[n++] = 83 + pop(own & M.gm[0]); for (int g = 1; g < ng; g++) f[n++] = 94 + (to[g] - 1) * 8 + pop(own & M.gm[g]); return n;
}
static void valueBody(const VNet& n, const uint16_t* f, int k, float* h1, float* h2) { memcpy(h1, n.b1, sizeof n.b1); for (int i = 0; i < k; i++) { const float* w = n.w1[f[i]]; for (int j = 0; j < V1; j++) h1[j] += w[j]; } for (int j = 0; j < V1; j++) h1[j] = max(h1[j], 0.f); for (int o = 0; o < V2; o++) { const float* w = n.w2[o]; float s = 0; for (int j = 0; j < V1; j++) s += w[j] * h1[j]; h2[o] = max(0.f, s + n.b2[o]); } }
static void valueHead(const VNet& n, const float* h2, float* z) { for (int o = 0; o < VO; o++) { float s = n.b3[o]; for (int j = 0; j < V2; j++) s += n.w3[o][j] * h2[j]; z[o] = s; } }
static int bidBin(int n) { return n <= 1 ? 0 : n < 6 ? 1 : n < 11 ? 2 : n < 17 ? 3 : 4; } static int shownBin(int n) { return n == 0 ? 0 : n == 1 ? 1 : n < 6 ? 2 : n < 11 ? 3 : 4; }
static bool loadV(const char* p, VBrain& b) { FILE* f = fopen(p, "rb"); if (!f) return false; bool ok = fread(&b, sizeof b, 1, f) == 1; fclose(f); return ok; }
