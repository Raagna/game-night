# Credits

## Survey Says! ProtoQA pack

`public/data/surveys-protoqa.json` is built from the ProtoQA dataset:

> Michael Boratko, Xiang Lorraine Li, Rajarshi Das, Tim O'Gorman, Dan Le and Andrew McCallum.
> "ProtoQA: A Question Answering Dataset for Prototypical Common-Sense Reasoning." EMNLP 2020.
> https://github.com/iesl/protoqa-data

ProtoQA is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changes made for this game:
questions are re-cased and lightly cleaned up, each board keeps only its top 4 to 8 answers (worth 2 points or more),
and questions that were incomplete, repeated, already in the hand-written pack or not suitable for a party were
left out. `scripts/build-protoqa-surveys.py` rebuilds the file from the original data and documents every rule.

## Survey Says! Feud Sheet pack

`public/data/surveys-sheet.json` is built from a publicly shared Google Sheet titled "Family Feud Question Database":
https://docs.google.com/spreadsheets/d/1y5TtM4rXHfv_9BktCiJEW621939RzJucXxhJidJZbfQ/htmlview

The sheet doesn't name its author, its source or a licence, and we don't know them, so no licence is claimed
for this data. If you're the author and want it credited differently or removed, get in touch through this GitHub repository. Only the tabs
with answers and points were used (3 Answers to 7 Answers, and Sheet1); the answers and point values are
kept as they are in the sheet. Questions are re-cased, and boards that repeat a question already in another
pack, add up to more than 100 points or aren't suitable for a party were left out.
`scripts/build-sheet-surveys.py` rebuilds the file from CSV exports of those tabs.

## Game Night pack

The hand-written Game Night pack (`src/surveys.json`) is original to this project; its answers and points are invented.

## Survey Says! sounds

The buzzer, the answer ding, the round fanfare and the winners tune are synthesized in the browser by
`src/survey/sounds.js` (Web Audio). There are no recordings or samples, and the tune is an original composition,
not the TV show's music.

## Spin & Solve puzzles and sounds

The puzzles, bonus puzzles, gifts and trips in `src/wheel/puzzles.json` (the Game Night pack) were written for
this project. Most are everyday phrases and figures of speech; the rest name well-known places, people,
public-domain characters and titles. None is copied from the TV show.

## Spin & Solve Fan Database pack

`public/data/puzzles-fans.json` is built from https://wheeloffortuneanswer.com/, a player-maintained list of
answers from the official Wheel of Fortune game, collected from its category pages on 2026-10-26. The site doesn't
name an author or a licence, and we don't know them, so no licence is claimed for this data. If you're the
author and want it credited differently or removed, get in touch through this GitHub repository.

The answers are kept as written, with their categories (some renamed, like "Food and Drink" to "Food & Drink").
The categories made of other people's words (Song Lyrics, Movie Quotes, Quotation, Slogan) were not collected,
and Headline was left out. Answers that don't fit the board, use characters it can't show, have notes attached,
have fewer than 5 letters, break their category's rule or repeat a Game Night puzzle were left out.
`scripts/build-fan-puzzles.mjs` rebuilds the file from the collected answers and documents every rule.

The peg clicks, letter dings, Bankrupt slide, fanfares and bonus clock are synthesized in the browser by
`src/wheel/sounds.js`, using the building blocks in `src/survey/sounds.js` (and the same winners tune). There are
no recordings or samples.

## Price Check Open Prices pack

`public/data/prices-openprices.json` (United States) and `public/data/prices-openprices-ca.json` (Canada) are built from [Open Prices](https://prices.openfoodfacts.org), an
[Open Food Facts](https://world.openfoodfacts.org) project that collects prices from shop receipts and price tags,
contributed by its community.

- The price data is made available under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
  The pack is a derived database and is released under the ODbL too.
- Product names, brands and sizes come from the Open Food Facts database (ODbL), and product photos, loaded from
  `images.openfoodfacts.org`, are under [CC BY-SA](https://creativecommons.org/licenses/by-sa/3.0/) by their contributors.

The data was downloaded from the public Open Prices API (`https://prices.openfoodfacts.org/api/v1/prices`), one
request a second.

Changes made for this game: the US pack keeps only US-dollar prices paid at US shops, and the Canada pack only
Canadian-dollar prices paid at Canadian shops (no price is converted between currencies, and a product with no
Canadian receipt is left out of the Canada pack); only whole products, not on sale, bought one at a time, from the
two years before the newest price, and between 0.50 and 80 dollars are kept; produce sold by weight ("$ per kg",
"varies") is dropped; products need a name, a photo and a brand or a size; emoji are removed from names and only
the first brand is kept; each product's price is the median of its receipts; products that look the same are
merged; all-caps names are put in title case. `scripts/build-openprices-pack.py` rebuilds either file
(`--country US` or `--country CA`) and documents every rule.

## Price Check showcase pack

The big-ticket items in `src/price/showcase.json` were written for this project. Each has a US price and a
Canadian price, both our own estimates of typical 2026 prices in that country, not quotes from any shop; the
Canadian prices were estimated separately, not converted from the US ones.

## Red Herring fonts

Red Herring's manor look uses two fonts, self-hosted in `src/herring/fonts/` (Latin subsets, as packaged by Fontsource):

- **IM FELL English**, digitized by Igino Marini (https://iginomarini.com/fell/); copyright Google Inc. For titles and names.
- **Courier Prime**, copyright 2015 The Courier Prime Project Authors (https://github.com/quoteunquoteapps/CourierPrime). For the typed case-file text.

Both are licensed under the [SIL Open Font License 1.1](https://openfontlicense.org/); the licence texts sit next to the
font files. The art, wax seal, tags and stamps are drawn in CSS for this project and don't come from any board game.

## Pin Drop map

Pin Drop's map is drawn with [Leaflet](https://leafletjs.com) 1.9 (copyright Volodymyr Agafonkin and CloudMade,
[BSD 2-Clause licence](https://github.com/Leaflet/Leaflet/blob/main/LICENSE)), installed from npm.

The map tiles are loaded from NASA's Global Imagery Browse Services (GIBS) while the game is played; none are stored
in this repository. GIBS needs no key and asks only that it be acknowledged:

- **Imagery**: `BlueMarble_ShadedRelief_Bathymetry`, NASA Earth Observatory's Blue Marble. We acknowledge the use of
  imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data
  and Information System (ESDIS).
- **Borders and coastlines**: the GIBS `Reference_Features` layer, built from OpenStreetMap data,
  © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the
  [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).

The map shows both credits in its corner. It carries no place names, so the clues can't be read off it, unless the
setup turns on the easier "Names on the map" option:

- **Place names**: country, US state and Canadian province and territory names, with their label points, from
  [Natural Earth](https://www.naturalearthdata.com) 1:50m Admin 0 countries and Admin 1 states and provinces, which
  are in the public domain. `scripts/build-pindrop-labels.py` keeps just the names, label points and label zooms in
  `src/pindrop/labels.json` (about 12 KB).

## Pin Drop photos

Pin Drop's photo clues are freely licensed photos from [Wikimedia Commons](https://commons.wikimedia.org), each
by the photographer named in its credit. `src/pindrop/photos.json` lists, for each place that has one, a
thumbnail URL on `upload.wikimedia.org`, the author, the licence (CC0, public domain, CC BY or CC BY-SA, in the
version the file gives) and a link to the file's page on Commons, where the full licence and description are. The
photos are hotlinked: none is stored in this repository or changed in any way, and the browser loads each one
from Wikimedia while the game is played (the 960 px thumbnail on the TV, the 500 px one on phones).

Every photo shows its credit small under it on the TV and the phones ("Photo: author · licence · Wikimedia
Commons"); at the reveal the licence and "Wikimedia Commons" link to the licence and the file's page. The setup
screen credits Wikimedia Commons too, and its "Photo clues" option turns the photos off.

`scripts/build-pindrop-photos.py` rebuilds the file: it finds each place's Wikidata item (searching Wikidata and
English Wikipedia for the answer, and checking the item's coordinates against the place's), takes the item's main
image, and keeps it when Commons says it is a JPEG, PNG or WebP photo at least 640 px wide under one of the licences
above. Its `FILES` table swaps in another Commons file, or none, where the main image would give the answer away
(a sign or caption naming the place) or isn't a photo. The data about which file goes with which place comes from
Wikidata, which is CC0.

## Pin Drop places and look

The clues in `src/pindrop/places.json` were written for this project. The coordinates are the well-known locations
of each place; places whose spot couldn't be pinned down well (a whole desert, a long canal) were left out.
The typed text reuses Courier Prime from `src/herring/fonts/` (see Red Herring fonts above); the headings use
Barlow Condensed and Barlow Semi Condensed from Fontsource (SIL Open Font License 1.1). The cork board, map sheet,
pins, postcard and stamps are drawn in CSS and SVG for this project.

## Odd One Out word pairs

The word pairs in `src/oddone/pairs.json` were written for this project. Its sounds are the Great Minds and Survey
Says! sounds, synthesized in the browser, and its mark and dotted frame are drawn in SVG and CSS. It uses the house
Barlow Condensed and Barlow Semi Condensed fonts.

## Great Minds prompts, font and sounds

The prompts in `src/minds/prompts.json` were written for this project. The sounds are synthesized in the browser by
`src/minds/sounds.js`, and the logo, Lone Wolf mark and polka-dot frame are drawn in SVG and CSS; there are no
recordings, images or downloaded art.

Its rounded type is **Fredoka**, copyright 2016 The Fredoka Project Authors (https://github.com/hafontia/Fredoka-One),
bundled from the `@fontsource/fredoka` npm package and licensed under the
[SIL Open Font License 1.1](https://openfontlicense.org/).

## Anime Clue Drop shows, characters, songs and food

The shows, their other titles, genres, tags and popularity, and their characters (names, roles and picture links)
come from the [AniList](https://anilist.co) API, used for free and non-commercially under its terms. The character
pictures belong to their studios and rights holders: the pack only links to them on AniList's image server
(`s4.anilist.co`), and the TV loads them during a game. The opening and ending song names come from
[AnisongDB](https://anisongdb.com). More ways to type each show's title (its manga's other titles, in English, romaji
and other Latin-script languages) come from [MangaDex](https://mangadex.org), found through its public API under its
acceptable usage policy (credit MangaDex; no ads or paid services). The song clips (Intros and Outros) play the openings' and endings' audio from
[AnimeThemes](https://animethemes.moe), found through its GraphQL API: the songs belong to their artists, labels and
studios, the pack only links to them on AnimeThemes' audio server (`a.animethemes.moe`), and the TV streams them during
a game. The Food pictures are screenshots collected by the Tumblr blog
[anime-food-daily-postings](https://anime-food-daily-postings.tumblr.com), read through the Tumblr API under its
[API License Agreement](https://www.tumblr.com/docs/en/api_agreement): the screenshots belong to their studios, the TV
loads them from Tumblr's image server (`64.media.tumblr.com`) and credits the blog, the answer links each post, and
nothing is kept for more than two days. Anime Clue Drop is not affiliated with AniList, MangaDex, AnisongDB, AnimeThemes, Tumblr
or that blog.

The one-line descriptions in `scripts/anime-descriptions.json` were written for this project. The logo is drawn in SVG,
and the sounds are the house sounds synthesized in the browser.

## Shortest Clip charts and songs

The charts are Billboard's Year-End Hot 100 for each year from 1960 to 2025, read from English Wikipedia's "Billboard
Year-End Hot 100 singles of YEAR" lists; the rankings are Billboard's. The tracks, their genres, covers and 30-second
previews come from [Deezer](https://www.deezer.com) through its public API
([developers.deezer.com](https://developers.deezer.com)). The songs belong to their artists and labels: the pack keeps
only Deezer's track ids, the game server asks Deezer for a preview link when a song is dealt, the TV streams the preview
from Deezer's servers during a game, and the answer links the track on Deezer. Nothing of the audio or the covers is
copied. Shortest Clip is not affiliated with Billboard, Wikipedia or Deezer. The logo is drawn in SVG, and the sounds
are the house sounds synthesized in the browser.

## Populous populations

Country populations are the World Bank's "Population, total" (SP.POP.TOTL), latest year, from
[data.worldbank.org](https://data.worldbank.org), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). City, US state and Canadian province populations and
country names come from [GeoNames](https://www.geonames.org) (cities15000, US, CA and countryInfo dumps), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The figures are rounded on screen; cities are counted within
their official limits. Populous is not affiliated with the World Bank or GeoNames. The logo is drawn in SVG.

## Deep Cut answers and page views

Each category's answers and their other names come from [Wikidata](https://www.wikidata.org), dedicated to the public
domain under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). How well known each answer is comes from the
English Wikipedia page views of its article over the last 60 days (scaled to a year), from the MediaWiki API's
pageviews data (Wikimedia, CC0). Deep Cut is not affiliated with the Wikimedia
Foundation. The logo is drawn in SVG.
