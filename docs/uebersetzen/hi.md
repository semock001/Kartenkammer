# हिन्दी (hi)

Notes for everyone who improves this translation. General rules: [TRANSLATING.en.md](../TRANSLATING.en.md).

सहज, बोलचाल की साफ़ हिन्दी, जैसी अच्छे भारतीय गेम ऐप में होती है। Address with **आप** and the friendly -एँ/-ें form: “खेलें”, “चुनें”, “पत्ता लें”. Everyday English loanwords that players really use are fine in Devanagari (ट्रिक, पॉइंट → but use अंक, टेबल, कोड), but no Latin words except names, letters and codes. End sentences with the danda “।” (only where the English has a full stop). Digits stay 0–9. Quotation marks “ ”. Use nukta (ज़, फ़, ड़) consistently. Spell with ँ and ं as usual (पाँच, यहाँ).

**Forms.** `{ka:0}` puts का/की/के with the right gender in front of the value: `{0} of {1}` (king of hearts) = `{1} {ka:0}` → “पान का बादशाह”, “पान की बेगम”. `{~a:0}` is an ending that agrees with the value: ा/ी/े, for adjectives and participles: `{0} खेल{~a:0} गया` is wrong for women because of गया, so prefer `{s0} ने {1} खेल{~a:1}` → “अन्ना ने पान की बेगम खेली”.
The app changes इक्का → इक्के, पत्ता → पत्ते and का → के by itself when को, से, का, की, के, में, पर, ने follows directly (`{0} से बड़ा पत्ता`, `{0} को हराएँ`), so write the sentence plainly.
Player names have unknown gender: use “{s0} ने …” (the verb agrees with the object), “{s0} की बारी”, “{s0} की जीत”, “{s0}: पास”, or a noun phrase. Never “{s0} जीता/जीती”.

## Names of the games

| English | हिन्दी |
|---|---|
| Skat | स्काट |
| Mau-Mau | माउ-माउ |
| Rummy | रमी |
| Solitaire | सॉलिटेयर |
| Doppelkopf | डॉपलकॉफ़ |
| Poker | पोकर |
| Schafkopf | शाफ़कॉफ़ |
| Canasta | कनास्टा |
| Thirty-One | इकतीस |
| Blackjack | ब्लैकजैक |
| President | प्रेसिडेंट |
| Officers' Skat | ऑफ़िसर स्काट |
| Old Maid (Black Peter) | गुलाम चोर (ब्लैक पीटर) |
| Spider Solitaire | स्पाइडर सॉलिटेयर |
| Contract Bridge | ब्रिज |
| Jass (Schieber) | यास (शीबर) |
| Quartets | क्वार्टेट |
| Schnapsen | श्नापसन |
| Cheat | ब्लफ़ |
| Sixty-Six | छियासठ |
| Watten | वाटन |
| Gin Rummy | जिन रमी |
| FreeCell | फ़्रीसेल |
| Hearts | हार्ट्स |
| War | जंग |
| Durak | दुराक |
| Binokel | बिनोकल |
| Tarock (Königrufen) | टैरॉक (क्योनिगरूफ़न) |
| Seventeen and Four | सत्रह और चार |
| Go Fish | गो फ़िश |
| Spades | स्पेड्स |
| Concentration | जोड़ी मिलाओ |
| Belote | बेलोट |
| Pyramid Solitaire | पिरामिड सॉलिटेयर |
| Dou Dizhu (Fight the Landlord) | डोउ दिजू (ज़मींदार से जंग) |
| Pig | पिग |
| Oh Hell | ओह हेल |
| Cribbage | क्रिबेज |
| Euchre | यूकर |
| Scopa | स्कोपा |
| Spite and Malice | बिल्ली और चूहा (स्पाइट एंड मैलिस) |
| Whist | व्हिस्ट |
| French Tarot | फ़्रेंच टैरो |
| Baccarat | बैकरेट |
| Pişti | पिश्ती |
| Briscola | ब्रिस्कोला |
| Palace | पैलेस |
| Speed | स्पीड |
| Fan Tan (Sevens) | सत्ती (फ़ैन टैन) |
| Piquet | पिके |

## Fixed terms

| English | हिन्दी |
|---|---|
| ace, king, queen, jack | इक्का, बादशाह, बेगम, गुलाम |
| aces, kings, queens, jacks | इक्के, बादशाह, बेगम, गुलाम |
| sevens, eights, nines, tens | सत्ते, अट्ठे, नहले, दहले; twos … sixes = दुक्के, तिक्के, चौके, पंजे, छक्के; number words three, four = तीन, चार |
| clubs, spades, hearts, diamonds | चिड़ी, हुकुम, पान, ईंट |
| suit / rank | रंग / दर्जा |
| court cards | तस्वीर वाले पत्ते |
| card | पत्ता (pl. पत्ते) |
| trump | तुरुप |
| trick | ट्रिक (f) |
| follow suit | उसी रंग का पत्ता चलना |
| lead a card / the lead | पहला पत्ता चलना / पहली चाल |
| beat, win (a trick) | हराना / काटना (with trump), ट्रिक जीतना |
| discard | पत्ता फेंकना, फेंका हुआ पत्ता |
| draw | पत्ता उठाना |
| deal, dealer | पत्ते बाँटना, बाँटने वाला (Blackjack, Seventeen and Four, Baccarat: डीलर) |
| shuffle / cut | फेंटना / काटना |
| deck, pack | गड्डी |
| stock | बंद गड्डी |
| discard pile | फेंके हुए पत्तों का ढेर |
| hand | हाथ के पत्ते, हाथ |
| round (one deal) | राउंड (m) |
| match, game | बाज़ी (f); kind of game: खेल (m) |
| meld | मेल / मेल बिछाना |
| run | सिलसिला (क्रम) |
| set (same rank) | सेट |
| pair | जोड़ी |
| bid | बोली / बोली लगाना |
| pass | पास |
| double / redouble | डबल / रीडबल |
| declarer, soloist | अकेला खिलाड़ी (ब्रिज: डिक्लेयरर) |
| defenders | बचाव पक्ष |
| partner | साथी |
| card points | पत्तों के अंक |
| score / points | स्कोर / अंक |
| announcement | ऐलान |
| wild card | वाइल्ड पत्ता |
| joker | जोकर |
| pile / column / foundation | ढेर / कॉलम / नींव |
| free cell | खाली जगह |
| stake, bet | दाँव |
| pot | पॉट |
| play money, chips, coins | नकली पैसे, चिप्स, सिक्के |
| taler | थेलर |
| house rule / rule | घर का नियम / नियम |
| standard rules | आम नियम |
| computer opponent, AI | एआई प्रतिद्वंद्वी, एआई |
| easy, medium, strong, pro | आसान, मध्यम, मज़बूत, प्रो |
| game help: Active / Off / Foul | खेल में मदद: चालू / बंद / फ़ाउल |
| hint | संकेत |
| tutorial, lesson | ट्यूटोरियल, पाठ |
| bookshelf, book | किताबों की अलमारी, किताब |
| Workshop | वर्कशॉप |
| Settings | सेटिंग |
| card set / card back / tablecloth | पत्तों का डिज़ाइन / पत्तों की पीठ / मेज़पोश |
| pack (add-on file) | पैक |
| Daily challenge | आज की चुनौती |
| achievement, seal | उपलब्धि, मुहर |
| streak | लगातार दिन |
| Online / Same room | ऑनलाइन / एक ही जगह |
| game server | गेम सर्वर |
| table, seat | टेबल, सीट |
| host | मेज़बान |
| invite code / join | न्योता कोड / जुड़ें |
| tournament, leg | टूर्नामेंट, चरण |
| card circle | पत्तों की मंडली |
| leaderboard, high scores | रैंकिंग |
| rating | रेटिंग |

Fixed German or foreign terms of a game are written in Devanagari (ग्रैंड, नल, रामश, श्नाइडर, श्वार्ट्ज़, कोंट्रा, रे, बॉक, पगात) and explained only where the English explains them.
