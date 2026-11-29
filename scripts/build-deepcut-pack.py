"""Build Deep Cut's pack: categories, every valid answer in each, and how many people read about each answer.

Usage:  python -I scripts/build-deepcut-pack.py CACHE_DIR [--refresh] [--only CATEGORY_ID ...]
Writes: public/data/deepcut-pack.json

Sources (cached in CACHE_DIR; --refresh fetches them again):
- The answers: Wikidata (https://www.wikidata.org, CC0), one SPARQL query per category below. Only items with an
  English Wikipedia article are kept, at most MAX_PER_CATEGORY of them (the most-linked first).
- Other names: each item's English Wikidata label and aliases, plus its article title ("Kiwi" and "Kiwifruit" are one
  answer).
- How well known each answer is: the English Wikipedia article's daily page views over the last 60 days (the most the
  MediaWiki API's prop=pageviews gives, 50 articles a request), scaled up to a year so the scores read as yearly
  views. The per-article REST API has a full year but allows only a few hundred requests before it refuses more.

File format: {"built", "window", "sources", "categories": [{"id", "prompt", "group", "entries": [[name, views, [other names]]]}]}
Entries are sorted from most to least viewed.
"""
import argparse
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data" / "deepcut-pack.json"
USER_AGENT = "GameNight-DeepCut-pack/1.0 (https://github.com/Raagna/game-night)"
MAX_PER_CATEGORY = 300
MIN_ENTRIES = 15
MAX_NAMES = 6

# Each category: id, the prompt on the TV, a group for the setup, and the SPARQL that binds ?item.
FILM = "?item wdt:P31/wdt:P279* wd:Q11424."
SONG = "?item wdt:P31/wdt:P279* wd:Q7366."
NOVEL = "?item wdt:P31/wdt:P279* wd:Q7725634."
CURRENT_TEAM = "FILTER NOT EXISTS { ?item wdt:P576 [] }"
CURRENT = CURRENT_TEAM  # still exists: no "dissolved" date
CATEGORIES = [
    ("pixar", "A Pixar film (shorts count)", "Film & TV", f"?item wdt:P272 wd:Q127552. {FILM}"),
    ("disney-animation", "A Walt Disney Animation Studios film", "Film & TV", f"?item wdt:P272 wd:Q1047410. {FILM}"),
    ("ghibli", "A Studio Ghibli film", "Film & TV", f"?item wdt:P272 wd:Q182950. {FILM}"),
    ("best-picture", "A Best Picture Oscar winner", "Film & TV", f"?item wdt:P166 wd:Q102427. {FILM}"),
    ("shakespeare", "A Shakespeare play", "Books", "?item wdt:P50 wd:Q692; wdt:P31 wd:Q116476516."),
    ("stephen-king", "A Stephen King novel", "Books", f"?item wdt:P50 wd:Q39829. {NOVEL}"),
    ("christie", "An Agatha Christie novel", "Books", f"?item wdt:P50 wd:Q35064. {NOVEL}"),
    ("nobel-literature", "A Nobel Prize in Literature winner", "Books", "?item wdt:P166 wd:Q37922."),
    ("beatles", "A Beatles song", "Music", f"?item wdt:P175 wd:Q1299. {SONG}"),
    ("taylor-swift", "A Taylor Swift song", "Music", f"?item wdt:P175 wd:Q26876. {SONG}"),
    ("queen", "A Queen song", "Music", f"?item wdt:P175 wd:Q15862. {SONG}"),
    ("michael-jackson", "A Michael Jackson song", "Music", f"?item wdt:P175 wd:Q2831. {SONG}"),
    ("madonna", "A Madonna song", "Music", f"?item wdt:P175 wd:Q1744. {SONG}"),
    ("africa", "A country in Africa", "Places", f"?item wdt:P31 wd:Q3624078; wdt:P30 wd:Q15. {CURRENT}"),
    ("europe", "A country in Europe", "Places", f"?item wdt:P31 wd:Q3624078; wdt:P30 wd:Q46. {CURRENT}"),
    ("asia", "A country in Asia", "Places", f"?item wdt:P31 wd:Q3624078; wdt:P30 wd:Q48. {CURRENT}"),
    ("americas", "A country in the Americas", "Places", f"VALUES ?continent {{ wd:Q49 wd:Q18 }} ?item wdt:P31 wd:Q3624078; wdt:P30 ?continent. {CURRENT}"),
    ("us-state", "A US state", "Places", "?item wdt:P31 wd:Q35657."),
    ("volcano", "A volcano", "Places", "?item wdt:P31/wdt:P279* wd:Q8072."),
    ("element", "A chemical element", "Science", "?item wdt:P31 wd:Q11344."),
    ("constellation", "A constellation", "Science", "?item wdt:P31 wd:Q8928."),
    ("programming-language", "A programming language", "Science", "?item wdt:P31/wdt:P279* wd:Q9143."),
    ("dog-breed", "A dog breed", "Animals & food", "?item wdt:P31 wd:Q39367."),
    ("cat-breed", "A cat breed", "Animals & food", "?item wdt:P31 wd:Q43577."),
    ("cheese", "A cheese", "Animals & food", "?item wdt:P31/wdt:P279* wd:Q10943."),
    ("cocktail", "A cocktail", "Animals & food", "?item wdt:P31/wdt:P279* wd:Q134768."),
    ("pasta", "A type of pasta", "Animals & food", "?item wdt:P279 wd:Q178."),
    ("us-president", "A US president", "People & history", "?item wdt:P39 wd:Q11696; wdt:P31 wd:Q5."),
    ("roman-emperor", "A Roman emperor", "People & history", "?item wdt:P39 wd:Q842606."),
    ("greek-god", "A Greek god or goddess", "People & history", "?item wdt:P31/wdt:P279* wd:Q22989102."),
    ("nba", "An NBA team", "Sports & games", f"?item wdt:P118 wd:Q155223; wdt:P31/wdt:P279* wd:Q13393265. {CURRENT_TEAM}"),
    ("nfl", "An NFL team", "Sports & games", f"?item wdt:P118 wd:Q1215884; wdt:P31/wdt:P279* wd:Q17156793. {CURRENT_TEAM}"),
    ("nhl", "An NHL team", "Sports & games", f"?item wdt:P118 wd:Q1215892; wdt:P31/wdt:P279* wd:Q4498974. {CURRENT_TEAM}"),
    ("mlb", "An MLB team", "Sports & games", f"?item wdt:P118 wd:Q1163715; wdt:P31/wdt:P279* wd:Q13027888. {CURRENT_TEAM}"),
    ("console", "A video game console", "Sports & games", "?item wdt:P31/wdt:P279* wd:Q8076."),
    ("board-game", "A board game", "Sports & games", "?item wdt:P31 wd:Q131436."),
    ("car-maker", "A car maker", "Things", "?item wdt:P31/wdt:P279* wd:Q786820."),
]


def get(url, data=None, tries=8):
    for attempt in range(tries):
        wait = 2 * (attempt + 1)
        try:
            request = urllib.request.Request(url, data=data, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            with urllib.request.urlopen(request, timeout=120) as response:
                return json.loads(response.read())
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            if attempt == tries - 1:
                raise
            # Too many requests: wait as long as the server asks, or longer each time.
            if error.code == 429:
                wait = max(int(error.headers.get("Retry-After") or 0), 10 * (attempt + 1))
        except Exception:
            if attempt == tries - 1:
                raise
        time.sleep(wait)


def cached(path, refresh, fetch):
    if path.exists() and not refresh:
        return json.loads(path.read_text(encoding="utf-8"))
    value = fetch()
    path.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    return value


def sparql(body):
    query = f"""SELECT ?item ?article ?links WHERE {{
  {body}
  ?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>.
  ?item wikibase:sitelinks ?links.
}} ORDER BY DESC(?links) LIMIT {MAX_PER_CATEGORY * 2}"""
    result = get("https://query.wikidata.org/sparql", urllib.parse.urlencode({"query": query, "format": "json"}).encode())
    seen, rows = set(), []
    for row in result["results"]["bindings"]:
        qid = row["item"]["value"].rsplit("/", 1)[1]
        if qid in seen:
            continue
        seen.add(qid)
        title = urllib.parse.unquote(row["article"]["value"].rsplit("/wiki/", 1)[1]).replace("_", " ")
        rows.append({"qid": qid, "title": title})
    return rows[:MAX_PER_CATEGORY]


def names_for(qids):
    out = {}
    for i in range(0, len(qids), 50):
        batch = qids[i:i + 50]
        url = "https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode({"action": "wbgetentities", "ids": "|".join(batch), "props": "labels|aliases", "languages": "en", "format": "json"})
        for qid, entity in get(url)["entities"].items():
            label = entity.get("labels", {}).get("en", {}).get("value")
            aliases = [a["value"] for a in entity.get("aliases", {}).get("en", [])]
            out[qid] = {"label": label, "aliases": aliases}
    return out


def views_for(titles):
    """Each title's views over the last 60 days, scaled to a year: {title: views}."""
    out = {}
    for i in range(0, len(titles), 50):
        params = {"action": "query", "prop": "pageviews", "pvipdays": 60, "titles": "|".join(titles[i:i + 50]), "format": "json", "formatversion": 2}
        more = {}
        while True:
            result = get("https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode({**params, **more}))
            query = result.get("query", {})
            original = {n["to"]: n["from"] for n in query.get("normalized", [])}
            for page in query.get("pages", []):
                daily = page.get("pageviews")
                if daily:  # pages without it yet come back after "continue"
                    out[original.get(page["title"], page["title"])] = round(sum(v or 0 for v in daily.values()) * 365 / len(daily))
            if "continue" not in result:
                break
            more = result["continue"]
        time.sleep(0.5)
    return out


DISAMBIGUATION = re.compile(r"\s*\([^)]*\)$")


def clean_names(label, title, aliases):
    # The answer's display name: the article title without "(film)"-style disambiguation, unless the label is closer.
    name = DISAMBIGUATION.sub("", title)
    others = []
    for value in [label, title, *aliases]:
        if not value:
            continue
        value = DISAMBIGUATION.sub("", value).strip()
        if 2 <= len(value) <= 40 and value.lower() != name.lower() and value.lower() not in (o.lower() for o in others):
            others.append(value)
    return name, others[:MAX_NAMES]


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("cache", type=Path)
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--only", nargs="*")
    args = parser.parse_args(argv)
    args.cache.mkdir(parents=True, exist_ok=True)
    previous = {c["id"]: c for c in json.loads(OUT.read_text(encoding="utf-8"))["categories"]} if OUT.exists() and args.only else {}

    categories = []
    for cid, prompt, group, body in CATEGORIES:
        if args.only and cid not in args.only:
            if cid in previous:
                categories.append(previous[cid])
            continue
        try:
            rows = cached(args.cache / f"q-{cid}.json", args.refresh, lambda: sparql(body))
        except Exception as error:
            print(f"{cid}: query failed ({error}); left out", file=sys.stderr)
            continue
        if len(rows) < MIN_ENTRIES:
            print(f"{cid}: only {len(rows)} answers; left out", file=sys.stderr)
            continue
        names = cached(args.cache / f"n-{cid}.json", args.refresh, lambda: names_for([r["qid"] for r in rows]))

        views = cached(args.cache / f"v60-{cid}-{date.today():%Y%m%d}.json", args.refresh, lambda: views_for([r["title"] for r in rows]))
        counts = [views.get(r["title"], 0) for r in rows]
        entries = []
        for row, count in zip(rows, counts):
            info = names.get(row["qid"], {})
            name, others = clean_names(info.get("label"), row["title"], info.get("aliases", []))
            entries.append([name, int(count), others])
        entries.sort(key=lambda e: -e[1])
        categories.append({"id": cid, "prompt": prompt, "group": group, "entries": entries})
        print(f"{cid}: {len(entries)} answers, top {entries[0][0]} ({entries[0][1]:,}), last {entries[-1][0]} ({entries[-1][1]:,})", file=sys.stderr)
        time.sleep(1)

    pack = {
        "built": date.today().isoformat(),
        "window": f"the 60 days to {date.today():%Y-%m-%d}, scaled to a year",
        "sources": {"answers": "Wikidata (CC0)", "views": "English Wikipedia page views, MediaWiki API (prop=pageviews)"},
        "categories": categories,
    }
    OUT.write_text(json.dumps(pack, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(categories)} categories, {sum(len(c['entries']) for c in categories):,} answers", file=sys.stderr)


if __name__ == "__main__":
    main(sys.argv[1:])
