# Translating

Kartenkammer is available in German, English, Spanish, French, Portuguese (Brazil), Indonesian, Chinese (Simplified), Hindi, Bengali, Serbian (Latin script), Italian, Catalan, Turkish and Arabic. Anyone can improve texts or start a new language. No programming needed.

Deutsche Fassung: [UEBERSETZEN.md](UEBERSETZEN.md)

## In the app

**Flag button next to the settings → Improve translations or start a new language**

1. Pick a language or add a new one.
2. Pick a section: the interface, or a single game with its tutorial and rules.
3. Change texts. They are saved right away, on this device. If the app is set to that language, you see your version after closing the window.
4. **Submit**. There are two ways:
   - **With a GitHub account:** GitHub opens a new file in `sprachen/neu/`. Without write access, GitHub offers you a copy of the project of your own. “Commit changes” and “Propose changes” create a pull request. If you have many texts, they are on the clipboard and need to be pasted into the text field.
   - **Without an account:** A few texts fit into a message to the operator. For more, use “Save file”.

You do not have to translate everything. Whatever is missing appears in English.

## What matters

- Simple, friendly sentences. Address players the way games in your language usually do.
- Buttons stay short, about as long as the English.
- No dashes as punctuation. Commas, full stops and colons do the job.
- Use the words card players use, and the same word throughout a game.
- Be exact with rules: numbers, order, who may and who must.
- A lower-case text is inserted in the middle of a sentence, so keep it lower case.

### Placeholders

| Sign | Meaning |
|---|---|
| `{0}`, `{1}` | The game puts something in: a number, a card, a name. Must appear in the translation too, in any order |
| `{s0}`, `{s1}` | name of a player |
| `**bold**` | bold print |
| space at the beginning or end | The text is joined with another one. The app keeps these spaces by itself |

If an article comes before what is put in, it has to match. There are forms for that. In Spanish `Juega {el:0}` becomes “Juega **el** rey de corazones” or “Juega **la** reina de corazones”. An ending on its own is `{~o:0}`: `{El:0} fue jugad{~o:0}`. The app lists the forms of a language above the texts, and they are defined in `app/sprache.js`.

If a word depends on a number, this works in every language: `{0} {#0:poen|poena|poena}` puts in the Serbian word that matches the number in `{0}`. Give as many forms as your language has plural steps. Serbian has three: for 1, 21, 31, for 2 to 4, and for everything else.

Serbian can also decline cards and suits: `{a:0}` accusative, `{g:0}` genitive, `{d:0}` dative, `{i:0}` instrumental. `Odigraj {a:0}` with “dama herc” becomes “Odigraj damu herc”. In capitals (`{A:0}`) the word starts with a capital letter.

## For developers

German and English are part of the source code, for example `tr('Neue Partie', 'New game')` or `{ de: …, en: … }`. All other languages are dictionaries with the English text as the key:

```
sprachen/index.json            which files exist and how much is done (generated)
sprachen/quelle/<section>.json all texts in English and German, template for the app (generated)
sprachen/<code>/start.json     interface and game texts
sprachen/<code>/<game>.json    tutorial and rules, loaded when needed
sprachen/neu/                  submitted files that are not built in yet
```

| Command | What it does |
|---|---|
| `node tools/sprachen/einbauen.mjs` | builds in everything from `sprachen/neu/`, regenerates template and index |
| `node tools/sprachen/einbauen.mjs --pruefen` | writes nothing, reports errors. Also runs for every pull request |
| `node tools/sprachen/abdeckung.mjs` | plays all games and lists texts that would stay English in a translated app |

To add a language, enter its name and number format under `LANGS` in `app/sprache.js`, for example `ro: { name: 'Română', locale: 'ro-RO' }`, draw a flag in `tools/grafik/fahnen.py`, and run `einbauen.mjs`. Articles and cases are optional.

**Other scripts:** Chinese, Hindi and Bengali have their own font files in `assets/fonts/sprachen/`. They are loaded only when someone picks that language, and are then available offline too. `fonts` in `LANGS` names the files of a language, `app/styles/base.css` uses them with `:root:lang(…)`. The Chinese font contains only the characters that occur in `sprachen/zh/`. After changes there, cut it again with `tools/grafik/schrift_zh.py`. Without a file of its own, a language is shown in the font of the device, which works as well.

Submitted texts are licensed under the [AGPL 3.0](../LICENSE), like the whole project.

## Word list

Italian, Catalan, Turkish, Arabic, Indonesian, Chinese, Hindi, Bengali and Serbian have files of their own: [it](uebersetzen/it.md), [ca](uebersetzen/ca.md), [tr](uebersetzen/tr.md), [ar](uebersetzen/ar.md), [id](uebersetzen/id.md), [zh](uebersetzen/zh.md), [hi](uebersetzen/hi.md), [bn](uebersetzen/bn.md), [sr](uebersetzen/sr.md).

### Names of the games

| English | Español | Français | Português (Brasil) |
|---|---|---|---|
| Skat | Skat | Skat | Skat |
| Mau-Mau | Mau-Mau | Mau-Mau | Mau-Mau |
| Rummy | Rummy | Rami | Rummy |
| Solitaire | Solitario | Solitaire | Paciência |
| Doppelkopf | Doppelkopf | Doppelkopf | Doppelkopf |
| Poker | Póker | Poker | Pôquer |
| Schafkopf | Schafkopf | Schafkopf | Schafkopf |
| Canasta | Canasta | Canasta | Canastra |
| Thirty-One | Treinta y uno | Trente et un | Trinta e um |
| Blackjack | Blackjack | Blackjack | Blackjack |
| President | Presidente | Président | Presidente |
| Officers' Skat | Skat de oficiales | Skat des officiers | Skat dos oficiais |
| Old Maid (Black Peter) | La solterona (Pedro Negro) | Vieux garçon (Pouilleux) | Burro preto (Pedro Preto) |
| Spider Solitaire | Solitario Spider | Spider Solitaire | Paciência Spider |
| Contract Bridge | Bridge | Bridge | Bridge |
| Jass (Schieber) | Jass (Schieber) | Jass (Schieber) | Jass (Schieber) |
| Quartets | Cuartetos | Quartettes | Quarteto |
| Schnapsen | Schnapsen | Schnapsen | Schnapsen |
| Cheat | Mentiroso | Menteur | Desconfio |
| Sixty-Six | Sesenta y seis | Soixante-six | Sessenta e seis |
| Watten | Watten | Watten | Watten |
| Gin Rummy | Gin Rummy | Gin Rami | Gin Rummy |
| FreeCell | FreeCell | FreeCell | FreeCell |
| Hearts | Corazones | Dame de pique | Copas |
| War | Guerra | Bataille | Batalha |
| Durak | Durak | Dourak | Durak |
| Binokel | Binokel | Binokel | Binokel |
| Tarock (Königrufen) | Tarock (Königrufen) | Tarock (Königrufen) | Tarock (Königrufen) |
| Seventeen and Four | Diecisiete y cuatro | Dix-sept et quatre | Dezessete e quatro |
| Go Fish | A pescar | Pêche | Pescaria |
| Spades | Picas | Spades | Espadas |
| Concentration | Memoria | Mémoire | Jogo da memória |
| Belote | Belote | Belote | Belote |
| Pyramid Solitaire | Solitario Pirámide | Pyramide | Paciência Pirâmide |
| Dou Dizhu (Fight the Landlord) | Dou Dizhu (Contra el terrateniente) | Dou Dizhu (Combattre le propriétaire) | Dou Dizhu (Contra o latifundiário) |
| Pig | Cerdito | Cochon | Porquinho |
| Oh Hell | Oh Hell (Podrida) | L'Ascenseur (Oh Hell) | Oh Hell (Fodinha) |
| Cribbage | Cribbage | Cribbage | Cribbage |
| Euchre | Euchre | Euchre | Euchre |
| Scopa | Escoba (Scopa) | Scopa | Scopa |
| Spite and Malice | Gato y ratón (Spite and Malice) | Crapette rapide (Spite and Malice) | Gato e rato (Spite and Malice) |
| Whist | Whist | Whist | Whist |
| French Tarot | Tarot francés | Tarot | Tarô francês |
| Baccarat | Bacará | Baccara | Bacará |
| Pişti | Pişti | Pişti | Pişti |
| Briscola | Briscola | Briscola | Briscola |
| Palace | Palacio | Palace (Shithead) | Palácio |
| Speed | Speed | Speed | Speed |
| Fan Tan (Sevens) | Sietes (Fan Tan) | Réussite des sept (Fan Tan) | Setes (Fan Tan) |
| Piquet | Piquet | Piquet | Piquet |

### Fixed terms

| English | Español | Français | Português (Brasil) |
|---|---|---|---|
| ace, king, queen, jack | as, rey, reina, jota | as, roi, dame, valet | ás, rei, dama, valete |
| clubs, spades, hearts, diamonds | tréboles, picas, corazones, diamantes | trèfle, pique, cœur, carreau | paus, espadas, copas, ouros |
| king of hearts | rey de corazones | roi de cœur | rei de copas |
| suit / rank | palo / valor | couleur / valeur | naipe / valor |
| court cards | figuras | figures | figuras |
| trump, trumps | triunfo, triunfos | atout, atouts | trunfo, trunfos |
| trick | baza | pli | vaza |
| follow suit | asistir al palo | fournir la couleur | seguir o naipe |
| lead a card / the lead | salir con una carta / la salida | entamer / l'entame | sair com uma carta / a saída |
| beat, win (a trick) | superar, ganar | prendre, remporter | bater, ganhar |
| discard | descartar, descarte | défausser, défausse | descartar, descarte |
| draw | robar | piocher | comprar |
| deal, dealer | repartir, quien reparte | distribuer, donneur | dar as cartas, quem dá as cartas |
| shuffle / cut | barajar / cortar | battre / couper | embaralhar / cortar |
| deck, pack | baraja | jeu de cartes, paquet | baralho |
| stock | mazo | pioche | monte |
| discard pile | pila de descartes | pile de défausse | pilha de descarte |
| hand | mano | main | mão |
| round (one deal) | ronda | manche | rodada |
| match, game | partida | partie | partida |
| meld (noun / verb) | combinación / combinar, bajar | combinaison / poser | jogo / baixar |
| run, sequence | escalera | suite | sequência |
| set (same rank) | grupo | brelan or carré; in general: groupe | trinca or quadra; in general: grupo |
| pair | pareja | paire | par |
| bid (noun / verb) | puja / pujar | enchère / enchérir | lance / dar um lance |
| pass | pasar, “Paso” | passer, « Je passe » | passar, “Passo” |
| double (contra) / redouble | doblar / redoblar | contrer / surcontrer | dobrar / redobrar |
| declarer, soloist | solista | preneur | declarante |
| defenders | defensores | défenseurs, défense | defensores |
| partner | compañero | partenaire | parceiro |
| card points | puntos de cartas | points de cartes | pontos das cartas |
| score / points | puntuación / puntos | score / points | pontuação / pontos |
| announcement | anuncio | annonce | anúncio |
| wild card | comodín | joker (carte joker) | curinga |
| joker | comodín, joker | joker | curinga |
| solitaire (kind of game) | solitario | réussite | paciência |
| pile / column / foundation | montón / columna / base | pile / colonne / fondation | pilha / coluna / base |
| free cell | celda libre | cellule libre | célula livre |
| stake, bet | apuesta | mise | aposta |
| pot | bote | pot | pote |
| play money, chips, coins | dinero de juego, fichas, monedas | argent fictif, jetons, pièces | dinheiro de brincadeira, fichas, moedas |
| house rule / rule | regla de la casa / regla | règle maison / règle | regra da casa / regra |
| standard rules | reglas habituales | règles habituelles | regras habituais |
| computer opponent, AI | rival IA, IA | adversaire IA, IA | adversário IA, IA |
| easy, medium, strong, pro | fácil, medio, fuerte, pro | facile, moyen, fort, pro | fácil, médio, forte, pro |
| game help: Active / Off / Foul | ayuda de juego: Activa / No / Falta | aide de jeu : Active / Non / Faute | ajuda do jogo: Ativa / Não / Falta |
| hint | pista | indice | dica |
| tutorial, lesson | tutorial, lección | tutoriel, leçon | tutorial, lição |
| bookshelf, book | estantería, libro | étagère, livre | estante, livro |
| Workshop | Taller | Atelier | Oficina |
| Settings | Ajustes | Réglages | Configurações |
| card set / card back / tablecloth | baraja / reverso / tapete | jeu de cartes / dos des cartes / tapis | baralho / verso / toalha |
| pack (add-on file) | paquete | pack | pacote |
| Daily challenge | Desafío diario | Défi du jour | Desafio do dia |
| achievement, seal | logro, sello | succès, sceau | conquista, selo |
| streak | racha | série | sequência |
| Online / Same room | En línea / En el mismo lugar | En ligne / Au même endroit | Online / No mesmo lugar |
| game server | servidor de juego | serveur de jeu | servidor de jogo |
| table, seat | mesa, sitio | table, place | mesa, lugar |
| host | anfitrión | hôte | anfitrião |
| invite code / join | código de invitación / unirse | code d'invitation / rejoindre | código de convite / entrar |
| tournament, leg | torneo, vuelta | tournoi, manche du tournoi | torneio, etapa |
| card circle | grupo de juego | cercle de jeu | grupo de jogo |
| leaderboard, high scores | clasificación | classement | classificação |
| rating | puntuación Elo, nivel | cote | pontuação de nível |

Fixed German or foreign terms of a game stay as they are and get a short explanation only where the English has one: Skat, Grand, Null, Ouvert, Ramsch, Schneider, Schwarz, Kontra, Re, Bock, Hochzeit is “marriage” (matrimonio / mariage / casamento), Schweinchen, Dulle, Genscher, Sauspiel, Wenz, Stock, Wys, Pagat, Mond, Sküs, Pik, Repik, Kapot, Settebello, Primiera, Belote, Rebelote, Capot.

### Español (es)

Neutral Spanish that works in Spain and Latin America. Address with **tú** (juega, elige, tienes), plural **ustedes**. Computer: “la IA”, avoid ordenador/computadora. “aquí”, “tomar” (never “coger”). Opening ¿ and ¡ are required. Quotation marks “ ”. Decimal comma.
Forms: `{el:0}` el/la/los/las · `{del:0}` del/de la … · `{al:0}` al/a la … · `{un:0}` un/una/unos/unas · `{este:0}` este/esta … · `{otro:0}` otro/otra … · ending `{~o:0}` o/a/os/as.

### Français (fr)

Address with **tu** (joue, choisis, tu as). Gender-neutral wording where possible, otherwise the plain masculine form, no “·e”. Put a non-breaking space (U+00A0) before `:` `;` `!` `?` and inside « ». If that is awkward to type, use a normal space, the tool converts it. Apostrophe ’ or ', both fine. Ligatures œ (cœur). Capital letters keep their accents (À, É).
Forms: `{le:0}` le/la/l’/les · `{du:0}` du/de la/de l’/des · `{au:0}` au/à la/à l’/aux · `{un:0}` un/une/des · `{ce:0}` ce/cet/cette/ces · `{de:0}` de/d’ · ending `{~e:0}` (nothing)/e/s/es, for participles and adjectives: `joué{~e:0}`.

### Português do Brasil (pt)

Brazilian Portuguese. Address with **você** (jogue, escolha, você tem). “mouse”, “tela”, “celular”, “arquivo”, “salvar”. Quotation marks “ ”.
Forms: `{o:0}` o/a/os/as · `{do:0}` do/da/dos/das · `{no:0}` no/na/nos/nas · `{ao:0}` ao/à/aos/às · `{pelo:0}` pelo/pela … · `{um:0}` um/uma/uns/umas · `{este:0}` este/esta … · `{outro:0}` outro/outra … · ending `{~o:0}` o/a/os/as.
