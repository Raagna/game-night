# Game Night

Party games for a TV and everyone's phones: Jeoparty!, Survey Says!, Spin & Solve, Fib or Fact, Price Check, Tip of the Tongue, Word Budget, Red Herring, Great Minds, Odd One Out, Pin Drop, Anime Clue Drop, Shortest Clip, Populous and Deep Cut. One screen everyone can see hosts the game; players join on their phones by scanning a QR code and play from there.

## Games

### Jeoparty!
Trivia on clues from the show's archive.
Up to 6 players buzz in from their phones.

- **Built-in archive**: every season of the show (seasons 1–42) is built in. Pick six categories for each of the Jeoparty and Double Jeoparty rounds, or fill the rest randomly.
- **Difficulty**: Easy, Classic or Hard, picked above the category list. Classic is the archive one season at a time. Easy draws on the games the show writes easier, from every season: Kids Week, Back to School Week, the Teen Tournament and Celebrity games (including Primetime Celebrity Jeopardy!), about 5,000 categories. Hard draws on its champions events: the Tournament of Champions, Masters, the Invitational, Champions Wildcard, Battle of the Decades and others, about 7,500 categories. Each category in the list says which kind of game it's from, and the Final Jeoparty and Fast Money clues come from the same level. Categories already picked stay when you change level, so a game can mix them.
- **Topic search**: search categories by name or by topic ("sports" also finds sports categories whose names don't say so), or filter with the topic chips.
- **Custom boards**: make your own boards (up to 2 rounds, up to 6 categories × 6 rows, with an optional Final Jeoparty clue and Fast Money clues). Boards are saved in the browser and can be exported to and imported from a `.json` file.
- **JeopardyLabs import**: paste a `jeopardylabs.com/play/...` link to turn a JeopardyLabs game into a custom board.
- **Your own question files**: the archive screen also loads clues from a JSON, CSV or season ZIP file.
- **Daily Doubles**, with wagers.
- **Practice round** (on by default): two practice clues before round one, with tips on the TV and every phone about buzzing in, answering and wagering. Nothing scores. With a host, the host can skip it; without one, players vote on their phones and it skips once more than half of them want to.
- **Final Jeoparty**: one last wagered clue after the final round, from the archive or from your board.
- **Fast Money finale**: the top two players race the clock through the same five quick clues: $1,000 per right answer, plus a $5,000 bonus each if they get 8 of 10 between them.

### Survey Says!
A Family Feud-style game for two teams of up to 12 players in all. Teams face off for control of each "we asked 100 people" question, then guess the top answers. After three strikes, the other team gets one guess to steal everything banked so far. Games are 3 to 6 rounds, and points are multiplied in the later rounds.

Setup offers three question packs, one at a time or all together (*Everything*). You can swap any question before starting.

- **Game Night**: 110 hand-written questions in `src/surveys.json`.
- **ProtoQA**: 7,619 boards with real survey counts from the [ProtoQA dataset](https://github.com/iesl/protoqa-data), in `public/data/surveys-protoqa.json`.
- **Feud Sheet**: 406 boards from a shared "Family Feud Question Database" spreadsheet, with the sheet's own answers and points, in `public/data/surveys-sheet.json`.

The ProtoQA and Feud Sheet packs are loaded when Survey Says! opens.

**Practice round** (on by default): one practice question before round one, with tips on the TV and every phone: the face-off buzz, play or pass, guessing, a strike and a steal. Nothing scores. With a host, the host can skip it; without one, players vote on their phones and it skips once more than half of them want to.

The TV screen plays a buzzer for wrong answers, a ding for each answer revealed, a short fanfare when a team banks a round and an upbeat tune on the winners screen. They're all synthesized in the browser, with a sound on/off button in the corner.

### Spin & Solve
A Wheel of Fortune-style word puzzle game for 2 to 6 players on their own, or 2 to 4 teams sharing up to 12 phones. Spin the wheel on your phone, call a consonant to earn the spin's value for every time it appears, buy vowels for $250, and solve the puzzle to bank the round.

- **Solving** is fill-in-the-blanks on the phone: type the missing letters and they're checked exactly. With a host, players can also say the answer out loud and the host judges it.
- **Game length**: Short (a toss-up, two rounds and the final round, about 20 minutes), Classic (the show's order: two toss-ups, rounds 1 and 2, a toss-up, round 3 and the final round, about 35 minutes) or Custom (3 to 5 rounds, toss-ups on or off).
- **The wheel** has the show's 24 wedges per round: the top value ($2,500, $3,500, $3,500, then $5,000), two Bankrupts and a Lose a Turn. Rounds 1 to 3 add the Wild Card, a Gift and the Million Dollar wedge; round 2 has two Mystery wedges (flip for $10,000 or Bankrupt) and round 3 the Express wedge and a Prize Puzzle worth a trip.
- **Toss-ups** turn one tile at a time; the first to buzz in gets one try.
- **The final round** ends in a speed-up: one last spin sets every consonant's value (plus $1,000), vowels are free, and each letter found gives a few seconds to solve. A tie for the lead is settled with a toss-up, and anyone who solved nothing gets $1,000 for playing.
- **The bonus round**: the winner picks a category, spins for a sealed envelope ($40,000 to $100,000, or $1,000,000 with the Million Dollar wedge), gets R S T L N E plus three consonants and a vowel, and has ten seconds to solve it.
- **Teams**: teammates take turns acting for the team, anyone on it can buzz in on a toss-up, and the whole team plays the bonus round.
- **Practice round** (on by default): a short practice puzzle before the game, with tips on the TV and every phone: spinning, calling a consonant, buying a vowel, a Bankrupt or Lose a Turn, and solving. Nothing banks. With a host, the host can skip it; without one, players vote on their phones and it skips once more than half of them want to.

Setup offers two puzzle packs, one at a time or both together (*Everything*):

- **Game Night**: 675 puzzles, 153 bonus puzzles and the gift and trip prizes in `src/wheel/puzzles.json`, all written for this project.
- **Fan Database**: 72,164 puzzles in 41 categories from [wheeloffortuneanswer.com](https://wheeloffortuneanswer.com/), a player-maintained list of answers from the official game, in `public/data/puzzles-fans.json`. It's loaded when Spin & Solve opens. The bonus round always uses Game Night's bonus puzzles.

The TV plays peg clicks as the wheel turns, a ding for each letter, the Bankrupt slide, a fanfare for each solve and a ticking bonus clock, all synthesized in the browser and sharing Survey Says!' sound on/off button.

### Fib or Fact
A bluffing trivia game for 2 to 8 players (best with 4 or more), played on clues from the built-in Jeopardy archive. Each clue, one player picks one of three categories. Everyone reads the clue and writes a fake answer (a "fib") on their phone. Then the fibs and the real answer are shuffled together and everyone votes for the one they think is the fact.

- **Scoring**: 1,000 for finding the fact, and 500 for every player your fib fools. Points double halfway through the game and triple on the final clue.
- **Fibs**: typing the real answer, or a copy of someone else's fib, is turned away and you write another. If there aren't enough fibs to choose from, "house fibs" (other answers from the same Jeopardy category) fill the vote up to four choices.
- **The reveal**: the fibs that fooled somebody are shown one at a time, least popular first, with who fell for each and who wrote it, and then the fact.
- **Game length**: 5, 7 or 9 clues. Setup loads three random seasons of the archive and deals three categories for each clue; you can swap any clue's categories before starting. The final clue comes from the hardest rows.
- **Practice round** (on by default): one easy practice clue before the game, with tips on the TV and every phone: picking a category, writing a fib, voting for the fact and how the points work. Nothing scores. With a host, the host can skip it; without one, players vote on their phones and it skips once more than half of them want to.

The TV plays a pop for each fib and vote, a sliding "wah-wah" for each fib that fooled someone, a bell and fanfare for the fact and a ticking count at the end of each clock, sharing the other games' sound on/off button.

### Price Check
A price-guessing game for 2 to 8 players on real prices: what shoppers paid for groceries and household goods. Setup picks the country, **United States** (prices in US$ from US stores) or **Canada** (prices in CA$ from Canadian stores); each has its own pack of real receipt prices, and nothing is converted from one currency to the other. Everyone plays every round on their phone at once, and at each reveal the TV shows every player's answer, whether it was right, how close it was and the points it earned (in Higher or Lower, every call on every product).

- **Closest Bid**: everyone bids secretly on one product; closest without going over wins 500 (an exact bid earns 500 more). If everybody goes over, everyone bids again, under the lowest bid.
- **Higher or Lower**: five products, each shown with a wrong price; call whether the real one is higher or lower (100 each, 200 more for all five).
- **Pick the Priciest**: three sets of three products; pick the most expensive in each (200 each).
- **Price Order**: put four products in order, cheapest first (100 per product in its place, 200 more for a perfect order).
- **Grocery Run**: fill a cart as close to the budget as you can without going over (400 to the closest).
- **The Showcase**: the top two players each bid on a bundle of big-ticket prizes; closest without going over wins 1,500, and within 250 dollars of your own showcase wins both (1,500 more). Everyone else predicts the winner (300 if they're right).
- **Game length**: Short (four rounds and the showcase, about 20 minutes) or Classic (eight rounds, about 40 minutes). Setup deals the products; "New products" deals again.
- **Clocks**: 35 seconds to bid, 70 for the five Higher or Lower calls, 20 for each Pick the Priciest set, 55 for Price Order, 70 for Grocery Run and 75 for the showcase. Without a host, each reveal stays up for 16 seconds (20 for the showcase, 9 between Pick the Priciest sets).
- **Practice round** (on by default): a quick warm-up on two products from the chosen pack before round one, with tips on the TV and every phone: one bid, one Higher or Lower call, and how a reveal shows who got what. Nothing scores. With a host, the host can skip it; without one, players vote on their phones and it skips once more than half of them want to.
- **Look**: Price Check has its own look, a bright 1970s TV showroom: saturated yellow, orange and pink, chasing marquee bulbs, price tags and big price readouts.

Prices come from three packs:

- **Open Prices, United States**: real receipt prices in US dollars from US stores, built from [Open Prices](https://prices.openfoodfacts.org) by `scripts/build-openprices-pack.py --country US` into `public/data/prices-openprices.json` (about 15,700 products). Since November 2026 Open Prices sends a photo with only about a third of US products, so the 2026-11-25 build also keeps the earlier pack's products it couldn't see a photo for (`--keep-from`, with their earlier prices, within the two-year limit).
- **Open Prices, Canada**: real receipt prices in Canadian dollars from Canadian stores, built by `scripts/build-openprices-pack.py --country CA` into `public/data/prices-openprices-ca.json`. It is much smaller than the US pack (about 350 products), since fewer Canadian receipts have been contributed; a product with no Canadian receipt is simply not in it. Sale prices are left out, except that a sale receipt which also records the regular shelf price counts at that regular price.
- **Showcase**: big-ticket items in `src/price/showcase.json`, written for this project, each with its own estimated typical US price and Canadian price (a few trips differ by country, such as Québec City instead of New Orleans).

The chosen country's pack is fetched when the game is set up; product photos load from Open Food Facts.

### Tip of the Tongue
A team word game for teams of two (up to 12 players). Players pair up as they join; the host can move them between teams in the lobby, and an odd player makes one team of three. Or spin for teams (see [Team spinner](#team-spinner)).

- **A turn**: when the clue-giver taps Start (or after 15 seconds), they have 45 seconds to clue their partner through seven words drawn at random. The word shows only on the clue-giver's phone (and the host controller), never on the TV.
- **Categories**: the host picks which of the 32 word categories go into the pool at setup (all of them by default). Players never see a category, so the words give nothing away.
- **Scoring**: a point per word. Clearing all seven banks a bonus point for every second left on the clock. Passes are unlimited (a passed word comes round again); saying the word is a foul and throws it out.
- **Rounds**: 3, 4 or 5. Every team takes a turn each round; partners swap who gives the clues, and in the last round each team decides. No word comes up twice until the pool runs out.
- **Guessing**: set up to be typed (the guesser types on their phone and the game checks it) or said out loud (the clue-giver, or the host, taps Got it).
- **Practice round** (on by default): one short practice turn before round one: a team clues three easy words on a 25-second clock, with tips on the TV and every phone for Got it, Pass and fouls. Nothing scores. With a host, the host can skip it; without one, players vote on their phones and it skips once more than half of them want to.
- **Words**: 32 categories in `src/tongue/words.json`, written for this project.

### Word Budget
A bid-and-clue word game for two teams of two or more (4 to 16 players). New players join the smaller team; players can switch teams from their phones in the lobby, and the host can move them by tapping their names on the TV. Or spin for teams (see [Team spinner](#team-spinner)).

- **A card** is five random words from the chosen categories (the same 32 as Tip of the Tongue). It only ever shows on the phones that need it (the two clue-givers while bidding, then the clue-giver, and the judge in a game without a host) and the host controller, never on the TV, because the guessers can see the TV.
- **Bidding**: both clue-givers get 10 seconds to look at the card, then bid on their phones: "we can get all five in N words". Tap −1, −3 or −5, or type a number. Each bid must be lower than the last (25 down to 1), and every bid restarts a 10-second shot clock shown big on the TV. When it runs out, the lowest bid plays; if nobody bids, the team whose turn it is to start plays at 25. The starting team alternates card to card. Both clue-givers can tap Pass to swap the card for a new one.
- **Playing the card**: the winning clue-giver has 90 seconds to get their team to say all five words, in any order, using no more than the bid in spoken clue words (repeats count). The clue-giver's team never keeps its own score. With a host, the host does all the tracking from the controller: a big +1 for every clue word (with Undo), checking off each word as it's said, and no-nos; players' phones only bid. Without a host, the other team keeps track: their clue-giver (the judge) does all of that from their phone. The TV counts down the words left and fills in each word's slot as it's checked off.
- **No-nos**: rhymes, "sounds like", gestures, or any part of an answer word ("fights fires" for "fireman"). Whoever keeps track (the host, or the judge without one) taps No-no! and confirms, and the card goes to the other team.
- **The steal**: if the clue-giver's team goes over budget or runs out of time, the other team gets 35 seconds to say every word still left, using only the clues already given. If they get them all, they steal the card. If they miss any, **nobody gets the card** (in the classic game the other team wins it on any fail; here they have to earn it). The clue-giver who just lost the card sees the whole card on their phone through the steal, with the words their team already got, so they can follow along. Without a host, they also check off the stealing team's words (with a host, the host does), and the TV shows the whole card afterwards so the room can see.
- **Words saved**: finishing a card under budget banks the unused words (bid 19, used 14: 5 saved). They break a tie and show on the scoreboard.
- **Winning**: first to 5, 7 or 10 cards (10 by default), with saved words as the tiebreak. Or set up "Points": a card is worth 10 and every saved word 1, first to 10 × the target. Clue-givers move along their team every card, so everyone gets a go.
- **Practice round** (on by default): one practice card before card one, with tips on the TV and every phone: the look, bidding the budget down, clueing while every word is counted, going over the budget, and the steal. Nothing scores, and it takes about two minutes. With a host, the host can skip it; without one, players vote on their phones and it skips once more than half of them want to.


### Team spinner
Tip of the Tongue and Word Budget can spin players into teams instead. In the lobby, **Spin for teams** (on the TV or the host controller) puts a wheel of everyone's names on the TV. Each **Spin** lands on one name, which flips onto the next team's column in turn, until everyone has a team; **Spin all** deals the lot at once. Tip of the Tongue spins into teams of two (a three when odd), Word Budget into its two teams. Afterwards, tap a name and then one on another team to swap them, or **Spin again**. Teams lock when the game starts. With reduced motion the wheel doesn't turn: each name lands straight away.

Anyone without a phone can be added by name in the lobby (and removed with the × by their name). They show on the wheel like everyone else and play as guessers: the words only ever show on a phone, so a teammate with a phone gives the clues (the spinner makes sure every team gets one), and in a typed Tip of the Tongue game the clue-giver taps Got it when they say it.

### Red Herring
A detective social deduction game for 5 to 12 players, about 25 to 40 minutes. The owner of Herringbone Hall is found dead, the guests investigate, and one of them is the killer.

- **Alibi cards**: every guest gets a secret card on their phone with three facts: where they were (a room), what they were holding and a mark on them. The killer's card is the crime. Fewer facts are in play in a small party, so every fact is on two cards or more and no innocent guest has all three of the crime's facts.
- **The guest ledger**: the TV only counts ("3 guests were in the Library"). Each guest files a statement of their alibi during the investigation, and the board adds the statements up beside the counts. The killer has to lie, so a fact ends up claimed by too many (≠) or, once everyone has filed, too few (?). Changing a statement is allowed, and the board shows "Changed ×1". A guest who dies or is jailed has their real card pinned up beside their statement (marked LIED if they differ).
- **A day**: Night (30 seconds, the same for everyone: every phone taps a hunch, and anyone with a night role uses it) → Morning (any body is found; a clue about the killer is pinned up if the lab finished the day before; the most-suspected names from the hunches) → Investigation (2, 3 or 4 minutes: statements, lab work, accusations) → Trial (the most-accused guest, with two accusations or more, gets 30 seconds to defend themselves; then everyone votes, and more than half of the living voting Jail jails them).
- **The lab**: phone mini-tasks (match a fingerprint to one of four, or repeat the order the sample tubes lit up). Each one done right fills a vial on the lab bar; a full bar pins up one of the crime's facts the next morning (once all three are up, the lab clears an innocent guest instead). The killer and the accomplice can each contaminate the lab once a day, which spoils 3 samples.
- **Roles**: the Killer (kills from night 2; once a game, plants evidence on a guest so the next fact clue points at them), Forensics (learns a true fact from a guest's card each night) and the Witness (knows one of the crime's facts) are in every case. With more guests: the Officer (6+, guards a guest each night; a foiled attack pins up a free clue), the Coroner (7+, learns the role of everyone dead or jailed), the Tabloid Reporter (7+, wins if jailed, and the game goes on), the Accomplice (8+, knows the killer), the Informant (9+, is told each morning that one of two guests is innocent) and the Rookie (10+, off by default, is told they're Forensics but their findings are unreliable). The host can leave any of these out.
- **Ghosts**: dead and jailed guests keep doing lab work and keep one ghost vote.
- **Winning**: the detectives win by jailing the killer, unless the killer's Last Words name the Witness. The killer's side wins once it's as big as everyone else still free, or when day 5 ends without the killer jailed. A jailed guest's role stays hidden (only the Coroner learns it); the verdict only says whether they were the killer.
- **Privacy**: roles, cards and notes go only to each guest's own phone (and, in a hosted game, the storyteller's controller), never to the TV. Each phone has a Board tab that mirrors the TV, for playing over a video call. The role card lies face down until tapped.
- **The storyteller**: with a host, one person who isn't a guest runs the case from the controller: a grimoire of every role, card and night action, the narration to read aloud, the pacing of mornings and verdicts, and what the Rookie learns. Without one, the TV narrates and everything runs on the clock.
- **Practice round** (on by default): a two-to-three-minute practice case before the real one, with tips on the TV and every phone: the alibi card, a night, the morning report, a statement and a lie, one lab task, and an accusation, trial and vote. Everyone plays a Detective against a made-up killer; real roles are dealt afterwards. With a storyteller, the storyteller can skip it; without one, players vote on their phones and it skips once more than half of them want to.

### Pin Drop
A map game for 1 to 10 players. Each round, a clue for a place in the world shows on the TV and every phone ("a rocky hill crowned by the marble Parthenon"). Everyone finds it on the world map on their phone (drag to look around, pinch to zoom), taps to drop a pin, drags or taps again to move it, and locks it in. The TV shows who has locked in, never where.

- **The reveal**: the map flies to the real place, every pin drops in with its player's name, and a line runs from each pin to the answer along the shortest route over the globe. The side panel lists everyone closest first, with their distance and points, and each phone shows its own result.
- **Scoring**: up to 1,000 points a round, falling off smoothly with distance: anything within a short distance of the spot (25 km on the World map, 8 km on the USA and Canada maps) scores the full 1,000, and the scores fall off faster on the smaller maps. The closest pin earns 100 more (shared on a tie; only when two or more pins are down). A pin that isn't locked in when the clock runs out still counts.
- **Maps**: World (201 places), USA (87) and Canada (63), 351 in all, in `src/pindrop/places.json`. Every clue was written for this project and each place has its own coordinates and a difficulty.
- **Photo clues** (on by default; "Photo clues" in setup): 316 of the 351 places come with a freely licensed photo from [Wikimedia Commons](https://commons.wikimedia.org), chosen so it doesn't name the place. On the TV it's pinned to the map sheet while pins go in, then moves into the clue's postcard at the reveal; on phones it's a strip above the map that opens full size when tapped. Each photo shows its credit (photographer, licence, Wikimedia Commons) small under it, and the photos load from Wikimedia while you play, so none are stored here. `scripts/build-pindrop-photos.py` rebuilds `src/pindrop/photos.json` through the Wikidata and Commons APIs. A place without a photo plays as a text clue.
- **Settings**: 5, 8 or 12 rounds; 30, 45, 60 or 90 seconds a pin; Easy, Mixed (easier places first, harder ones later) or Hard; distances in kilometres or miles (miles by default on the USA map). Places played recently on this TV come up last.
- **Names on the map** (off by default): an easier game. Every map, on the TV and the phones, shows the big names: countries on the World map, states on the USA map, provinces and territories on the Canada map. Bigger places get their names first and smaller ones appear as you zoom in, so names never overlap; tapping a name still drops a pin there. City and landmark names never show. The names come from [Natural Earth](https://www.naturalearthdata.com) (public domain) and are built into `src/pindrop/labels.json` by `scripts/build-pindrop-labels.py`.
- **Practice round** (on by default, off on Play again): one easy practice place, with tips on the TV and every phone. Nothing scores. With a host, the host can skip it; without one, players vote on their phones and it skips once more than half of them want to.
- **With a host**, the controller shows the answer from the start, and the host reveals early and moves to the next round. **Without one**, the reveal comes when everyone has locked in or the clock runs out, and the next round starts by itself 18 seconds later. Either way, players only ever move their own pin.
- **The end**: final standings, a round-by-round table of every player's points and distance, and Play again with new places.
- **Look**: Pin Drop has its own look, an explorer's desk: a map sheet pinned to a cork board, a postcard for the clue, passport stamps for the scores. The map is NASA's Blue Marble satellite imagery with OpenStreetMap borders, with no place names on it unless the setup turns them on, drawn with [Leaflet](https://leafletjs.com).

### Great Minds
A think-alike party game for 2 to 12 players (best with 3 or more), about 15 to 25 minutes. Everyone tries to give the same answer as everyone else.

- **A round**: the TV shows an open prompt ("Name a fruit that's yellow."). Every phone secretly types one answer before the clock runs out (30, 40, 60 or 90 seconds; 40 by default). The round ends early once everyone has locked in.
- **The reveal**: matching answers are grouped and shown one group at a time, smallest first, so the biggest group lands last. Matching ignores case, punctuation, "a", "an", "the" and "some", plurals ("apples" and "an apple" match) and small typos in longer words ("bananna"), but numbers must be exact and short words that only rhyme ("hat", "bat") stay apart.
- **Scoring**: each player scores one point for every *other* player in their group. A player who doesn't answer scores nothing and counts as alone.
- **The Lone Wolf**: if exactly one player ends a round alone, they take the Lone Wolf from whoever had it. Whoever holds it at the end can't win, and the win goes to the next highest score. The TV marks the holder, and their phone says so.
- **Same answer?** Before the scores lock, groups that mean the same thing can be merged ("flapjacks" and "pancakes"). With a host, only the controller can merge or split groups, and the host locks the scores. Without one, any player can tap two groups and propose a merge (two ideas each a round); it goes through when more than half the connected players vote Same, and the review waits for the vote.
- **Rounds**: 8, 12 or 16 (12 by default), each prompt from a pack of over 200 written for the game, dealt so no category comes up twice in a row. The end screen has the standings and a round-by-round breakdown, and Play again deals new prompts.
- **Practice round** (on by default): one practice prompt before round one, with tips on the TV and every phone about matching, scoring and the Lone Wolf. Nothing scores. With a host, the host can skip it; without one, players vote on their phones and it skips once more than half of them want to.

### Odd One Out
A word game of blending in, for 3 to 12 players (best with 4 or more), about 5 to 10 minutes a game. Everyone is dealt the same secret word on their phone, except one player, the impostor, whose word is close but different: Coffee for everyone, Tea for the impostor.

- **The words**: 232 pairs in 15 categories, written for this game in `src/oddone/pairs.json`. Setup can narrow it to some categories. The server deals them, so the words never pass through the TV and the person setting up can play too; pairs a room has played don't come up again until it has played them all, and either word of a pair can be the impostor's.
- **Tell the impostor** (on by default): the impostor's phone says they're the impostor. Turned off, every phone just shows a word, and the impostor has to work out from the clues that theirs is the odd one.
- **The clues**: 2, 3 or 4 rounds (3 by default). Each round, players take turns typing one word that goes with their secret word, on a 20, 30 or 45-second clock (30 by default); it goes up on the TV's clue sheet as it's given. A clue can't be your own word or a giveaway part of it ("Cream" for "Ice cream"), or a clue someone has already given; a clock that runs out is a pass. The impostor is never first in the first round, and each round starts one seat further round the table.
- **Meetings**: any player can call a meeting from their phone while the clues go round (tap again to take it back). Once more than half of the connected players have called for one, the clues stop and the meeting starts. After the last round, a final meeting starts by itself. At a meeting everyone talks it over out loud and votes on their phone for the impostor, or Skip, within 45, 60 or 90 seconds (60 by default; it ends sooner once everyone has voted). Votes are final and shown on the TV afterwards.
- **Winning**: a player with more than half of the votes is voted out. The impostor voted out: the civilians win. Anyone else voted out: the impostor wins. No majority: back to the clues where they left off (a meeting can't be called again until another clue has been given), or, at the final meeting, the impostor gets away and wins. The words and the impostor go up on the TV once it's decided.
- **Points** carry over from game to game in the same room: every civilian scores 1 when the civilians win, and the impostor scores 3 for winning. Play again goes back to the lobby with new words, so new players can join between games (nobody can join once the words are dealt).
- **Practice round** (on by default): a short game on Coffee and Tea, one round of clues and the final meeting, with tips on the TV and every phone. Nothing scores. With a host, the host can skip it; without one, players vote on their phones and it skips once more than half of them want to.

### Anime Clue Drop
A speed-buzz anime quiz for 1 to 10 players, about 10 to 20 minutes.

- **A round**: the picking player (everyone takes a turn) chooses one of three categories on their phone ("Shonen", "2010s", "Studio Ghibli"). Each category hides one show. The TV spins a wheel of the formats that show has clues for (six wedges, or one for each format when a show has more), counts down, and the clue starts.
- **Formats**: **Faces**, a wall of up to six characters that grows every five seconds, least known first and the best-loved main character last; **Descriptions**, one vague line written for the game; **Roll Call**, the characters' names, one more every five seconds, least known first and the star last (the names on the list don't count as answers, so this one takes the anime's title); **Missing Letters**, the show's title as blank tiles, with letters filling in at random every four seconds, up to 60% of them; **Intros** and **Outros**, song clips: the TV plays the show's first opening (or ending) from the top and lets it play on, with the year and studio after 24 seconds. A buzz stops the song, the points and the clock while that player types, and one player answers at a time (like Spin & Solve's toss-ups); after a wrong answer the song carries on from where it stopped. The clips stream from [AnimeThemes](https://animethemes.moe) while the game is on, so the TV needs the internet and its sound on (the sound button says "Click for sound" until someone taps the page). The setup's **Song clips** option takes Intros and Outros off the wheel. The song carries on under the answer, which names it. **Food**: up to three screenshots of food from the show, one more every 8 seconds, then the dish's name with the year and studio; the answer links each picture's post. Scenes wait for a picture source that allows them.
- **Buzz and answer**: everyone can buzz, one buzz each per round. The server times the buzz, so phone lag doesn't count, and then you have 12 seconds to type the anime or any of its characters ("One Piece" and "Luffy" both work; every English, romaji and short title counts, and the manga's other titles from MangaDex; sequels count as the same show; a typo or two, honorifics ("Kaguya-sama"), long vowels ("Gojou" or "Gojo"), a character's names in either order ("Uzumaki Naruto"), a season tag ("Season 2") and the first words of a long title ("Campfire Cooking") are all fine). Points fall from 1000 to 100 over the first 30 seconds by your buzz time; a wrong answer (or running out of time to type) costs 100 and locks you out of the round. The picking player gets +200 when somebody else gets it.
- **Skip**: every player still in has a Skip button. Once all of them have pressed it, the answer is shown. Buzzing takes your skip back, and a player who drops out stops counting.
- **Difficulty**: Easy (the 150 best-known shows), Medium (top 500) or Hard (everything past the top 150). Shows AniList lists as Ecchi are left out unless the setup includes them. Shows this screen hasn't played come first. 6, 10 or 15 rounds.
- **Practice round** (on by default): one easy Faces round before round one, with tips on the TV and every phone. Nothing scores.
- **The pack**: `public/data/anime-pack.json`, built by `scripts/build-anime-pack.py` from AniList (shows, other titles, characters with picture links, genres, tags, popularity), MangaDex (more ways to type a title: the other titles of the manga a show is based on, kept only when MangaDex's AniList link matches; up to 40 names a show), AnisongDB (song names) and AnimeThemes (links to the first opening's and ending's audio; a version marked as a spoiler or NSFW is used only when there's no clean one, since those marks are about the video and the game plays only the audio). About 92% of shows have an Intro clip and 95% an Outro; most films have neither (AnimeThemes doesn't list most Ghibli films, and a film with only an ending theme has no Intro). `--audio-only` fetches just the audio links again, into the pack as it is. The descriptions in `scripts/anime-descriptions.json` were drafted for the game and have all been read and approved (`"checked": true`); a new one starts as `"checked": false` until a person reads it. Character pictures load from AniList, and song clips from AnimeThemes, while you play; nothing is copied into the repo. A clip's link names the show in its file name, so the game state never carries it: the TV asks the game server for `/anime/clip/CODE/N` and is sent on to the file.
- **Food pictures**: from the Tumblr blog [anime-food-daily-postings](https://anime-food-daily-postings.tumblr.com), which captions each screenshot "anime: …" and often "food: …". The game server reads the blog through the Tumblr API (`server/food.js`; Tumblr's terms forbid scraping its pages), so it needs `TUMBLR_API_KEY`, the OAuth consumer key of an app registered at [tumblr.com/oauth/apps](https://www.tumblr.com/oauth/apps). Locally, put `TUMBLR_API_KEY=…` in `.env` (git ignores it; `npm run dev` and `npm run server` load it); on Render, add it to the service's environment. Without it there are no Food rounds and the setup says so. Tumblr's API agreement allows caching for three days at most, so nothing is built into a pack: the server reads the posts when it starts and every 12 hours, keeps them in memory only, drops them after two days without a fresh read, and matches each caption's anime to a show's names when a game is made. The setup asks `/anime/food` for the anime names that have pictures (no pictures or links), and about a third of picks prefer a show with pictures. During the clue the TV shows the pictures and credits the blog; a post's link waits for the answer, since its address carries the caption.

### Populous
Higher or lower on population, for 1 to 12 players, about 10 to 15 minutes.

- **A round**: the TV shows a place with its population (a country, a city, or a US state or Canadian province) and the next place with its number hidden. Everyone still in calls Higher or Lower on their phone within 15 seconds, then the number flips over. Right calls keep your streak and score 100; a wrong call (or no call) drops you out of the round. If everyone still in gets it wrong, nobody drops out. The new place becomes the one to beat, and the last one standing wins the round for +300 (if the 25 places run out first, everyone still in shares it). Playing alone, it's one long streak.
- **Places**: World (countries and million-plus cities, mixed), Cities (half a million or more), Countries, USA (states and cities of 100,000 or more), Canada (provinces, territories and cities of 50,000 or more), and Close calls (each place within about 10% of the last). Each next place is usually within five times the last, so it's a real question. 3, 5 or 7 rounds.
- **The numbers**: rounded to three figures on screen ("8.80 million"). Countries are the World Bank's latest count; cities, states and provinces come from GeoNames and are counted within official limits, not the metro area (Tokyo is 9.7 million, not 37 million), and the TV says so.
- **Late joiners** sit out the round in progress and play from the next one.
- **Practice round** (on by default): three calls on big countries, with tips on the TV and every phone. Nothing scores and nobody drops out.
- **The pack**: `public/data/populous-pack.json` (3,139 places), built by `scripts/build-populous-pack.py` from the World Bank API and GeoNames dumps. The streak rules live apart in `server/streak.js`, so other higher-or-lower games can share them.

### Deep Cut
The nichest valid answer wins, for 1 to 12 players, about 10 to 20 minutes.

- **A round**: the TV names a category ("A Pixar film", "A dog breed", "A Beatles song") and everyone types something that fits in 30 seconds. You can change your answer until the time's up or everyone's in.
- **The chart**: the TV lists the answers from most read to least, by their English Wikipedia page views a year (the last 60 days, scaled up), each with a bar on a log scale. The least-read one lands last, and the TV also names the best-known answer nobody gave and a deeper one.
- **Scoring**: 100 points for under 1,000 views a year down to 5 for 10 million or more, on a log scale (75 for 10 K, 25 for 1 M). Anything under 1,000 views scores like 1,000: it counts, but digging for a stub gains nothing more. Players with the same answer split its points. A wrong answer costs 10 and a blank one scores 0.
- **Not on the list?** An answer that matches nothing (spelling and other names are matched loosely, but numbers must match) goes to the host, who accepts or turns it down on the controller; without a host, the other players vote thumbs up or down (a tie turns it down). An accepted answer counts as the category's least-read answer.
- **Categories**: 34 in nine groups (Film & TV, Books, Music, Places, Science, Animals & food, People & history, Sports & games, Things); the setup picks which groups to deal from. 5, 8 or 12 rounds. Categories this screen hasn't played come first.
- **Practice round** (on by default): one easy category (a US state), with tips on the TV and every phone. Nothing scores.
- **The pack**: `public/data/deepcut-pack.json`, built by `scripts/build-deepcut-pack.py` from Wikidata (each category's answers and other names) and English Wikipedia's page views (the last 60 days, from the MediaWiki API). Nothing is looked up during a game. Wikidata files famous things more than one way (Gouda is a kind of cheese rather than an instance of one, Bohemian Rhapsody a musical work rather than a song), so the queries take both, and `server/deepcut.test.js` checks the built pack against answers everyone would expect to count. Each answer also takes short forms of its names: "USA" for "the USA", "Burma" for "Union of Burma", and for car makers "Ford" for "Ford Motor Company".

### Shortest Clip
Name that hit in as few seconds as you dare, for 1 to 10 players, about 10 to 20 minutes.

- **A round**: the picking player (everyone takes a turn) chooses a genre (All genres, Pop, Hip-Hop, Rock, R&B & Soul, Country or Dance) and then a year on their phone. The server deals one of that year's Billboard Year-End Hot 100 in that genre that this game hasn't played; nobody, the picker included, knows which.
- **Bidding**: opens at 30 seconds, the whole preview: "I can name that song in 30 seconds." Anyone can bid lower on their phone (1 to 30 seconds). Each bid restarts a 5-second "going" clock; when it runs out, the lowest bidder has to name it. A 1-second bid sells at once. With no bid in the first 12 seconds, the song goes to an open round.
- **Naming it**: after a 3-2-1, the TV plays the song's preview from the top for exactly the bid and stops. The bidder can type while it plays and for 15 seconds after. Right: 1500 points for 1 second, 50 less for each second more (50 for 30). Wrong, or out of time: the bidder loses what the bid was worth (−1500 for 1 second), and never less than 100.
- **The steal**: after a miss (or with no bids), the preview plays from the top for everyone else, up to 30 seconds. One buzz at a time: the song and the clock stop while that player types. Right: it pays by how much of the song they’d heard when they buzzed, counting the bid’s seconds: half of what a bid that long is worth (buzz 8 seconds in after a 3-second miss: 575), or all of it in an open round, where nobody bid. The TV shows what a steal is worth on a bar that drains as the clip plays, as in Anime Clue Drop's intros and outros, and stops while someone answers. Wrong: −100 and out of the round. Everyone still in can press Skip.
- **Replay and volume**: the whole time the bidder is guessing and on the answer, Replay (on the TV or the host's controller) plays the clip again from the top for exactly the winning bid, or from the top if nobody bid. It works once while the bidder is guessing and once on the answer, with or without a host; after that it reads Replayed. A replay while the bidder is typing leaves them at least 8 seconds to type after it ends. On the answer, it holds the answer up until the clip has played. A Volume slider on the TV's bottom rail and on the controller sets how loud the clips play.
- **Answers**: the song's title. A parenthesis can be left out ("Satisfaction"), a typo or two is fine, and "by" and the artist after it are ignored ("Careless Whisper by George Michael").
- **The answer** shows the cover, the title, the artist, the year and its place on the chart, with a link to the track on Deezer, while the song plays on. The next round starts by itself after 5 seconds, with or without a host; the host's Next round goes straight on.
- **Years**: the setup picks a span (all years, or one decade from the 60s to the 2020s); the picker chooses the year within it. 6, 10 or 15 rounds.
- **The pack**: `public/data/hits-pack.json`, built by `scripts/build-hits-pack.py`. The charts are Billboard's Year-End Hot 100 for 1960 to 2025, as listed on English Wikipedia. Each song is matched to a track on [Deezer](https://www.deezer.com) through its public API (same title and lead artist, no live, karaoke, remix or cover versions, the artist's own release over a compilation), and its genre is that album's Deezer genre folded into the game's seven, so genres are approximate (Deezer files Springsteen's "I'm on Fire" under Pop). Songs Deezer has no match for are left out, so a year has a little under 100. Only Deezer's track ids go in the pack: the game server asks Deezer for each song's preview link when it's dealt (they expire within a day) and keeps it an hour; the TV asks the game server for `/hits/clip/CODE/N` and is sent on to the file, so the phones never see it. The game server and the TV both need the internet: the server reaches `api.deezer.com`, the TV the preview and cover files on Deezer's servers.

### With or without a host
Every game can be played two ways:

- **With a host**: the host runs the game from the host controller, judges responses and reveals answers. "Host controls" on the TV ("Storyteller controls" in Red Herring) shows a QR code the host scans to run the game from their phone, or opens the controller in a second window on the same computer. The QR code is safe to show on the TV: it works once and is replaced every two minutes, and the phone that scans it is handed the host key so it can reconnect. On the controller, "Use your phone as the controller" shows a QR code that moves it to the host's phone too. Only the TV that created the game and the controllers opened from it can run it: they hold a host key the server hands out with the room, so the room code on its own only joins a player. In Survey Says!, the controller's "Time!" button gives a stalling player a 3-second count, like the TV host does, and no answer by then is a strike. In Spin & Solve, the controller shows the answer (which never goes to the TV or the phones), judges spoken solves, pauses the clocks, starts the speed-up and can undo the last move. In Fib or Fact, the controller shows the real answer and every fib as it comes in, can throw out a fib (its writer writes another, or it leaves the vote), and moves the reveals along; picking, writing and voting are still timed. In Price Check, the controller shows every real price (which never goes to the TV or the phones) and moves the reveals along. In Tip of the Tongue, the controller shows the current word and can call Got it, Pass or Foul, which helps when guesses are shouted out loud. In Word Budget, the host keeps track of every card from the controller (count clue words, undo, check off or take back a word, call a no-no, confirm steal words); players' phones only bid, pass and show the clue-giver the card. The controller can also bid for a team, draw a new card, give a finished card to either team or to nobody, and move on to the next card. In Great Minds, the controller merges or splits the answer groups and locks the scores. In Odd One Out, the controller shows both words and who the impostor is (behind a tap, in case the host is sitting with the players), starts the clues, passes a stuck turn, calls a meeting, closes the vote and moves on from each verdict. In Pin Drop, the controller shows where each place is, reveals early and moves to the next round. In Populous, the controller shows both numbers, reveals early and moves on from each reveal. In Deep Cut, the controller closes the answers early, accepts or turns down answers that aren't on the list, and moves on from each chart. In Red Herring, the host is the storyteller: the controller is the grimoire (every role, card and night action), shows the narration to read aloud, waits for the storyteller at each morning and verdict, can put a guest on trial, and chooses what the Rookie learns.
- **Without a host** ("Play without a host" in setup): the game runs itself. In Jeoparty, players pick clues and type their own responses, with 45 seconds to pick a clue or make a Daily Double wager before the game does it for them (a random clue, the $5 minimum); in Survey Says!, players type guesses and the server checks them against the survey; in Spin & Solve, solves are checked exactly and the rounds move on by themselves; in Fib or Fact, Price Check and Tip of the Tongue, the reveals and turns move on by themselves; in Word Budget, the team that isn't guessing keeps track from a phone (the judge in play, the clue-giver who lost the card in a steal) and the next card starts by itself. Survey Says! answers are on a show-paced clock: 8 seconds for a face-off answer, 10 per guess and 20 for the other team to confer on a steal, with a 3-2-1 count on the TV and a strike when time runs out. Spin & Solve gives 10 seconds to decide, 10 to call a letter and 20 to solve (twice that at Relaxed pace). Fib or Fact gives 15 seconds to pick a category, 50 to write a fib and 25 to vote, with or without a host. In Red Herring, the TV narrates and the mornings and verdicts move on by themselves. In Great Minds, players vote on merges from their phones and the rounds move on by themselves. In Odd One Out, the clues start once everyone has seen their word, and the verdicts move on by themselves. In Pin Drop, the reveal comes when everyone has locked in or the clock runs out, and the next round starts by itself. In Populous, the reveal comes when everyone still in has called or the clock runs out, and the next place starts by itself. In Deep Cut, players vote on answers that aren't on the list, and each chart counts down on the TV and the phones before the next category starts by itself.

## How to play

1. Open the site on the screen everyone can see (a TV or laptop) and pick a game under **Host a game**.
2. Set it up and choose **Create lobby**. The lobby shows a QR code and a short game code.
3. Players scan the QR code with their phone camera, or open the site and type the code under **Joining a game?**, then enter their name.
4. Start the game from the host screen.

To change something (or after starting by mistake), press **Back to settings** at the bottom of the TV or the top of the host controller. That closes the room: every phone goes back to the join screen with a note saying so, and the setup comes back with your choices as you left them. Creating the lobby again gives a new code and QR code; the old code can't be rejoined.

When you run it yourself, phones must be on the same network as the computer running it. If the host screen is open on `localhost`, the QR code automatically points phones at the computer's network address (it asks the server's `/lan` endpoint for it), because phones can't open `localhost`.

## Running it locally

You need Node.js. It isn't pinned in `package.json`; the deploy workflow builds with Node 22.

```bash
npm install
```

```bash
npm run dev
```

`npm run dev` starts two things together:

- the Vite dev server for the client on port 5173, listening on `0.0.0.0` so phones on your network can reach it;
- the game server (`server/index.js`, Express + Socket.IO) on port 3001, or on `PORT` if that's set.

Open `http://localhost:5173` on the host screen. `npm run client` and `npm run server` start either half on its own.

To make a production build in `dist/`:

```bash
npm run build
```

To run the tests (the Spin & Solve board layout and game rules, the Fib or Fact, Price Check and Tip of the Tongue rules, and Jeoparty's practice round and its skip rules, with Node's built-in test runner):

```bash
npm test
```

To check the Spin & Solve puzzle pack after editing it (every puzzle fits the board, uses allowed characters, appears once and follows its category's rule):

```bash
npm run check:puzzles
```

## Deployment

Every push to `main` runs `npm test`, builds the client and deploys it to GitHub Pages (`.github/workflows/deploy-pages.yml`). A failing test stops the deploy.

The same workflow then redeploys the game server on Render, if the repository has a `RENDER_DEPLOY_HOOK` secret: in Render, open the server's **Settings → Deploy Hook**, copy the URL, and add it under GitHub's **Settings → Secrets and variables → Actions** as `RENDER_DEPLOY_HOOK`. Without the secret, that step is skipped and the server is redeployed by hand from the Render dashboard. The deployed client connects to the game server at `VITE_SERVER_URL` from `.env.production`; without that variable, the client looks for the server on port 3001 of the host it was loaded from.

### Keeping games through a server restart

Games live in the server's memory, so a restart (a deploy, or Render putting a free server to sleep) loses them unless snapshots are on. With snapshots, each room is saved a few seconds after it changes and again when the server is told to stop. It comes back, clocks and all, the first time a screen asks for its code; phones, the TV and the controller rejoin on their own. Set one of:

- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`: a free Upstash Redis database (create one at upstash.com, then copy the two values from its **REST API** section into the Render server's **Environment**). This is the one for Render's free plan, whose disk is wiped on every deploy and sleep.
- `SNAPSHOT_DIR`: a folder to keep rooms in, for playing on your own computer or on a Render persistent disk (a paid plan).

With neither, snapshots are off, and after a restart every screen says the game was lost and what to do next. Saved rooms expire after 12 hours.

## Project layout

```
src/                  React client
  main.jsx            app entry: Jeoparty setup, host display, controller, player screens
  Hub.jsx             the Game Night home page
  survey/             Survey Says! screens and styles
  wheel/              Spin & Solve screens, styles, sounds and its puzzle pack (puzzles.json)
  fib/                Fib or Fact screens, styles and sounds
  price/              Price Check screens, styles and its showcase pack (showcase.json)
  tongue/             Tip of the Tongue screens, styles and its word pack (words.json)
  budget/             Word Budget screens and styles (its cards come from tongue/words.json)
  herring/            Red Herring screens, styles, sounds, lab tasks and pictograms (icons.jsx)
  pindrop/            Pin Drop screens, the map, styles, its places (places.json) and photo clues (photos.json)
  minds/              Great Minds screens, styles, sounds and its prompt pack (prompts.json)
  oddone/             Odd One Out screens, styles and its word pairs (pairs.json)
  anime/              Anime Clue Drop screens and styles (its pack is public/data/anime-pack.json)
  populous/           Populous screens and styles (its pack is public/data/populous-pack.json)
  deepcut/            Deep Cut screens and styles (its pack is public/data/deepcut-pack.json)
  hits/               Shortest Clip screens and styles (its pack is public/data/hits-pack.json)
  FastMoney.jsx       Fast Money finale
  BoardEditor.jsx     custom board editor
  MyBoards.jsx        saved boards, board file and JeopardyLabs import
  boards.js           custom board format, storage and import/export
  questions.js        loads the built-in archive and parses imported question files
  JoinQR.jsx          join QR codes and the phone join link
  shared.jsx          server address, socket connection and shared pieces
  Tutorial.jsx        a game's practice round on screen: the coach banner and the skip button or vote
  surveys.json        Survey Says! hand-written questions
  topics.json         topic keywords for archive search
server/               game server (Express + Socket.IO)
  index.js            lobbies, Jeoparty game logic, /health, /lan and the JeopardyLabs import route
  survey.js           Survey Says! game logic and answer matching
  wheel.js            Spin & Solve game logic (wheel.test.js tests it)
  wheelBoard.js       Spin & Solve puzzle board layout (wheelBoard.test.js tests it)
  fib.js              Fib or Fact game logic (fib.test.js tests it)
  price.js            Price Check game logic (price.test.js tests it)
  tongue.js           Tip of the Tongue game logic (tongue.test.js tests it)
  budget.js           Word Budget game logic (budget.test.js tests it)
  herring.js          Red Herring game logic (herring.test.js tests it)
  herringCase.js      Red Herring's facts, roles and the deal, shared with the screens
  pindrop.js          Pin Drop game logic, distances and scoring (pindrop.test.js tests it)
  greatminds.js       Great Minds game logic and answer grouping (greatminds.test.js tests it)
  oddone.js           Odd One Out game logic: the deal, turns, clue rules, meetings and votes (oddone.test.js tests it)
  anime.js            Anime Clue Drop game logic, buzz timing and scoring (anime.test.js tests it)
  food.js             Anime Clue Drop's Food pictures, read from Tumblr through its API (food.test.js tests it)
  streak.js           higher-or-lower streak rules, shared (populous.test.js tests them)
  populous.js         Populous game logic and scoring (populous.test.js tests it)
  deepcut.js          Deep Cut game logic, answer matching and scoring (deepcut.test.js tests it)
  hits.js             Shortest Clip game logic, bidding, steals, answer matching and Deezer lookups (hits.test.js tests it)
  taps.js             ignores a host's (or phone's) double tap on a ruling (taps.test.js tests it)
  tutorial.js         a game's practice round: its steps and the skip rules (tutorial.test.js tests it)
  snapshot.js         saves rooms so games survive a restart (snapshot.test.js tests it)
  jeopardylabs.js     JeopardyLabs board import
  text.js             text helpers for matching answers, including Jeopardy responses
public/
  data/               built-in Jeopardy archive, one file per season (seasons.json is the index),
                      Jeoparty's Easy and Hard packs (pack-easy.json, pack-hard.json),
                      the Survey Says! packs (surveys-protoqa.json, surveys-sheet.json)
                      the Spin & Solve Fan Database (puzzles-fans.json)
                      and the Price Check prices (prices-openprices.json, prices-openprices-ca.json)
  audio/              sound effects
scripts/
  build-question-data.py    rebuilds the Jeopardy archive in public/data from a season archive ZIP
  build-difficulty-packs.py rebuilds Jeoparty's Easy and Hard packs from the same ZIP, by the kind of game
  build-protoqa-surveys.py  rebuilds public/data/surveys-protoqa.json from the ProtoQA data files
  build-sheet-surveys.py    rebuilds public/data/surveys-sheet.json from CSV exports of the sheet's tabs
  check-wheel-puzzles.mjs   checks the Spin & Solve puzzle packs (npm run check:puzzles)
  build-fan-puzzles.mjs     rebuilds public/data/puzzles-fans.json from answers collected from wheeloffortuneanswer.com
  build-openprices-pack.py  rebuilds the Price Check packs from the Open Prices API (--country US or CA)
  build-anime-pack.py       rebuilds Anime Clue Drop's pack (public/data/anime-pack.json) from AniList, AnisongDB and AnimeThemes
  build-populous-pack.py    rebuilds Populous's pack (public/data/populous-pack.json) from the World Bank and GeoNames
  build-deepcut-pack.py     rebuilds Deep Cut's pack (public/data/deepcut-pack.json) from Wikidata and Wikipedia page views
  build-pindrop-photos.py   rebuilds Pin Drop's photo clues (src/pindrop/photos.json) from Wikidata and Wikimedia Commons
docs/
  wheel-of-fortune-plan.md  the Spin & Solve design: rules, server state, socket events and screens
  tutorial.md               how a game adds a practice round (tutorial): steps, skip events and the coach banner
```

## Credits and licence

- The built-in Jeopardy clues are generated into `public/data/` from a Jeopardy season archive by `scripts/build-question-data.py`, and the Easy and Hard packs from the same archive (its season files plus `extra_matches.tsv`) by `scripts/build-difficulty-packs.py`.
- The Survey Says! questions in `src/surveys.json` were written for this project, and their answers and points are invented.
- The Survey Says! sounds and winners tune are synthesized in `src/survey/sounds.js` and are original; no audio from the show is used.
- The Spin & Solve Game Night puzzles, bonus puzzles and prizes in `src/wheel/puzzles.json` were written for this project, and its sounds are synthesized in `src/wheel/sounds.js`; nothing is taken from the show.
- The Spin & Solve Fan Database pack comes from wheeloffortuneanswer.com, a player-maintained list of answers from the official Wheel of Fortune game. Its author and licence aren't known; see [CREDITS.md](CREDITS.md).
- The ProtoQA pack is built from [ProtoQA](https://github.com/iesl/protoqa-data) (Boratko et al., 2020), used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [CREDITS.md](CREDITS.md) for the full attribution and what was changed.
- The Feud Sheet pack comes from a publicly shared "Family Feud Question Database" Google Sheet. Its author and licence aren't known; see [CREDITS.md](CREDITS.md).
- Fib or Fact uses the same built-in Jeopardy clues. Its sounds are synthesized in `src/fib/sounds.js` and are original.
- Price Check's prices come from [Open Prices](https://prices.openfoodfacts.org), an Open Food Facts project, under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/); the pack built from it is released under the same licence. Product photos are from Open Food Facts under CC BY-SA. The showcase prices in `src/price/showcase.json` are our own estimates, for the US and for Canada. See [CREDITS.md](CREDITS.md).
- The Tip of the Tongue word pack in `src/tongue/words.json` was written for this project.
- Pin Drop's clues in `src/pindrop/places.json` were written for this project. Its map is NASA GIBS Blue Marble imagery with OpenStreetMap borders (© OpenStreetMap contributors, ODbL), drawn with Leaflet (BSD-2-Clause); the optional names on it are from Natural Earth (public domain). Its photo clues are freely licensed photos from [Wikimedia Commons](https://commons.wikimedia.org), hotlinked and credited to their photographers under each photo; see [CREDITS.md](CREDITS.md).
- The Great Minds prompts in `src/minds/prompts.json` were written for this project, and its sounds are synthesized in `src/minds/sounds.js`. It uses the Fredoka font (SIL Open Font License), bundled from the `@fontsource/fredoka` package; see [CREDITS.md](CREDITS.md).
- The Odd One Out word pairs in `src/oddone/pairs.json` were written for this project; see [CREDITS.md](CREDITS.md).
- Game Night is a fan project and isn't affiliated with *Jeopardy!*, *Family Feud*, *Wheel of Fortune*, *The Price Is Right* or their owners.
- The repository has no licence file yet, so no licence is granted for the code.
