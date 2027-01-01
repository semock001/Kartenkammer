# Srpski, latinica (sr)

Notes for everyone who improves this translation. General rules: [TRANSLATING.en.md](../TRANSLATING.en.md).

Prirodan, jednostavan srpski, ekavica, latinica sa č ć ž š đ. Address with **ti** (igraj, izaberi, imaš). Quotation marks „ ”. Decimal comma. Player names have unknown gender: use the present tense (“{s0} igra {a:1}”, “{s0} uzima štih”) or nouns (“pobeda: {s0}”), never “{s0} je igrao/la”.

**Number forms.** `{#0:štih|štiha|štihova}` inserts the right word for the number {0}: 1 and 21 | 2 to 4 | 5 and more. The number itself must still be written: `{0} cards` = `{0} {#0:karta|karte|karata}`, `{0} points` = `{0} {#0:poen|poena|poena}`, `take {0} cards` = `uzmi {0} {#0:kartu|karte|karata}`. Verbs and adjectives can be inside too: `{#0:Ostala je|Ostale su|Ostalo je} {0} {#0:karta|karte|karata}`. Use this everywhere a number stands before a noun. For entries with `{0} card` (singular) write only the singular.
**Cases.** Values are inserted in the nominative. Ask for another case: `{a:0}` accusative, `{g:0}` genitive, `{d:0}` dative/locative, `{i:0}` instrumental. `Play the {0}` = `Odigraj {a:0}` → “Odigraj damu pik”, `{0} beats {1}` = `{0} tuče {a:1}`, `without {0}` = `bez {g:0}`. In capitals (`{A:0}`) the accusative starts with a capital letter. For a nominative at the beginning of a sentence `{0}` is enough, the app writes it in capitals. Works for cards and the usual card words. `{0} of {1}` (king of hearts) = `{0} {1}` → “kralj herc”, the suit stays unchanged.
**Gender.** `{~a:0}` is the ending of a participle or short adjective that agrees with the value: nothing/a/i/e: `{0} je odigran{~a:0}` → “dama pik je odigrana”.

## Names of the games

| English | Srpski, latinica |
|---|---|
| Skat | Skat |
| Mau-Mau | Mau-Mau |
| Rummy | Remi |
| Solitaire | Pasijans |
| Doppelkopf | Doppelkopf |
| Poker | Poker |
| Schafkopf | Schafkopf |
| Canasta | Kanasta |
| Thirty-One | Trideset jedan |
| Blackjack | Blekdžek |
| President | Predsednik |
| Officers' Skat | Oficirski skat |
| Old Maid (Black Peter) | Crni Petar |
| Spider Solitaire | Pasijans pauk |
| Contract Bridge | Bridž |
| Jass (Schieber) | Jass (Schieber) |
| Quartets | Kvartet |
| Schnapsen | Šnaps |
| Cheat | Lažov |
| Sixty-Six | Šezdeset šest |
| Watten | Watten |
| Gin Rummy | Džin remi |
| FreeCell | FreeCell |
| Hearts | Herc |
| War | Rat |
| Durak | Durak |
| Binokel | Binokel |
| Tarock (Königrufen) | Tarok (Königrufen) |
| Seventeen and Four | Ajnc (17 i 4) |
| Go Fish | Pecanje |
| Spades | Pik |
| Concentration | Memorija |
| Belote | Belot |
| Pyramid Solitaire | Pasijans piramida |
| Dou Dizhu (Fight the Landlord) | Dou Dizhu (Borba protiv zemljoposednika) |
| Pig | Prase |
| Oh Hell | Oh Hell |
| Cribbage | Kribidž |
| Euchre | Juker |
| Scopa | Skopa |
| Spite and Malice | Mačka i miš (Spite and Malice) |
| Whist | Vist |
| French Tarot | Francuski tarot |
| Baccarat | Bakara |
| Pişti | Pişti |
| Briscola | Briskula |
| Palace | Palata |
| Speed | Brzina |
| Fan Tan (Sevens) | Sedmice (Fan Tan) |
| Piquet | Piket |

## Fixed terms

| English | Srpski, latinica |
|---|---|
| ace, king, queen, jack | kec, kralj, dama, žandar |
| aces, kings, queens, jacks | kečevi, kraljevi, dame, žandari |
| seven … ten as cards | sedmica, osmica, devetka, desetka (pl. sedmice …); two … six = dvojka, trojka, četvorka, petica, šestica; number words two, three = dve, tri |
| clubs, spades, hearts, diamonds | tref, pik, herc, karo (never changed, also for the plural) |
| suit / rank | boja / vrednost |
| court cards | slike |
| trump | adut |
| trick | štih |
| follow suit | odgovoriti na boju |
| lead a card / the lead | izaći kartom / izlazak |
| beat, win (a trick) | tući, uzeti štih |
| discard | odbaciti |
| draw | vući |
| deal, dealer | deliti, delilac (Blackjack, 17+4, Bakara: diler) |
| shuffle / cut | mešati / preseći |
| deck, pack | špil |
| stock | talon |
| discard pile | gomila odbačenih karata |
| hand | ruka, karte u ruci |
| round (one deal) | runda |
| match, game | partija; kind of game: igra |
| meld | kombinacija / izložiti |
| run | niz |
| set (same rank) | grupa |
| pair | par |
| bid | ponuda / licitirati |
| pass | dalje, „Dalje” |
| double / redouble | kontra / rekontra |
| declarer, soloist | solista (bridž: izvođač) |
| defenders | odbrana |
| partner | partner |
| card points | poeni karata |
| score / points | rezultat / poeni |
| announcement | najava |
| wild card | džoker karta |
| joker | džoker |
| pile / column / foundation | gomila / kolona / baza |
| free cell | slobodno polje |
| stake, bet | ulog |
| pot | pot |
| play money, chips, coins | igrački novac, žetoni, novčići |
| taler | talir |
| house rule / rule | kućno pravilo / pravilo |
| standard rules | uobičajena pravila |
| computer opponent, AI | AI protivnik, AI |
| easy, medium, strong, pro | lak, srednji, jak, profi |
| game help: Active / Off / Foul | pomoć u igri: uključena / isključena / faul |
| hint | savet |
| tutorial, lesson | tutorijal, lekcija |
| bookshelf, book | polica, knjiga |
| Workshop | Radionica |
| Settings | Podešavanja |
| card set / card back / tablecloth | izgled karata / poleđina / stolnjak |
| pack (add-on file) | paket |
| Daily challenge | Dnevni izazov |
| achievement, seal | dostignuće, pečat |
| streak | niz dana |
| Online / Same room | Onlajn / Na istom mestu |
| game server | server za igru |
| table, seat | sto, mesto |
| host | domaćin |
| invite code / join | pozivni kod / pridruži se |
| tournament, leg | turnir, kolo |
| card circle | kartaški krug |
| leaderboard, high scores | rang-lista |
| rating | rejting |

Fixed German or foreign terms of a game stay as they are (Grand, Null, Ramsch, Schneider, Schwarz, Kontra, Re, Bock, Pagat) and get a short explanation only where the English has one.
