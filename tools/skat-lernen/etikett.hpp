#pragma once
#include "spieler.hpp"
#pragma pack(push, 1)
struct Label { u32 own, laid, gone[3]; u8 game, turn, k, tc[2], none[3], led[3], def, shown[3], bid, hand, cards, n; u8 card[10], val[10], cnt[10]; };
#pragma pack(pop)
static void toGame(const Label& L, Game& G) { memset(&G, 0, sizeof G); G.M = &MAPS[L.game]; G.turn = L.turn; G.h[L.turn] = L.own; G.laid = L.laid; G.k = L.k; G.def = L.def; G.bid = L.bid; G.hand = L.hand; G.cards = L.cards; for (int i = 0; i < 3; i++) { G.gone[i] = L.gone[i]; G.none[i] = L.none[i]; G.led[i] = L.led[i]; G.shown[i] = L.shown[i]; } G.tc[0] = L.tc[0]; G.tc[1] = L.tc[1]; }
static void fromGame(const Game& G, Label& L) { memset(&L, 0, sizeof L); L.game = G.M->game; L.turn = G.turn; L.own = G.h[G.turn]; L.laid = G.turn == 0 && !G.hand ? G.laid : 0; L.k = G.k; L.def = G.def; L.bid = G.bid; L.hand = G.hand; L.cards = G.cards; for (int i = 0; i < 3; i++) { L.gone[i] = G.gone[i]; L.none[i] = G.none[i]; L.led[i] = G.led[i]; L.shown[i] = G.shown[i]; } L.tc[0] = G.k > 0 ? G.tc[0] : 0; L.tc[1] = G.k > 1 ? G.tc[1] : 0; }
