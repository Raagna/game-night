"""Build Shortest Clip's pack: each year's Billboard Year-End Hot 100, each song matched to a Deezer track and genre.

Usage:  python -I scripts/build-hits-pack.py CACHE_DIR [--refresh] [--from YEAR] [--to YEAR]
Writes: public/data/hits-pack.json

Sources (cached in CACHE_DIR; --refresh fetches them again):
- The charts: English Wikipedia's "Billboard Year-End Hot 100 singles of YEAR" lists (rank, title, artists), read as
  page source (action=raw) a few seconds apart; the MediaWiki API refuses this machine's shared address too often.
- The tracks: Deezer's public API (https://developers.deezer.com/api). A search by artist and title, keeping only
  results whose title and artist match the chart's (no live, karaoke, remix or cover versions unless the chart's own
  title says so), the most played first, and preferring a track from the artist's own album or single over a
  compilation. The genre is that album's first Deezer genre, folded into the game's genres (GENRES below).
  Only the track's id goes in the pack: Deezer's preview links expire within a day, so the game server asks Deezer
  for a fresh one when a game is made (server/hits.js), and nothing of the audio is copied anywhere.

File format: {"source", "built", "years": [first, last], "genres": [...], "songs": [[year, rank, title, artist, deezer id,
genre, [other titles]]]}. Songs Deezer has no match for are left out; the build prints how many per year.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data" / "hits-pack.json"
USER_AGENT = "GameNight-ShortestClip-pack/1.0 (https://github.com/Raagna/game-night)"
FIRST_YEAR, LAST_YEAR = 1960, 2025
WORKERS = 5
# Deezer's genre names, folded into the game's. Anything else (Latin, Reggae, Jazz, Films/Games...) is "Other": it
# plays under All genres only.
GENRES = {
    "Pop": "Pop",
    "Rap/Hip Hop": "Hip-Hop",
    "Rock": "Rock", "Alternative": "Rock", "Metal": "Rock", "Indie Rock": "Rock", "Hard Rock": "Rock",
    "R&B": "R&B & Soul", "Soul & Funk": "R&B & Soul", "Soul": "R&B & Soul", "Funk": "R&B & Soul",
    "Country": "Country",
    "Dance": "Dance", "Electro": "Dance", "Disco": "Dance", "Techno/House": "Dance",
}
GAME_GENRES = ["Pop", "Hip-Hop", "Rock", "R&B & Soul", "Country", "Dance"]
# Words that mark a version that isn't the hit (unless the chart's title has them too).
OTHER_VERSION = re.compile(r"\b(live|karaoke|instrumental|acoustic|remix|re-?recorded|cover|tribute|demo|in the style of|made famous|originally performed|cappella|8-bit|lullaby|piano version)\b", re.I)
# Tags Deezer adds to a title that don't change the song ("Remastered 2011", "Single Version", "From the film ...").
VERSION_TAG = re.compile(r"\s*[\(\[-]\s*(\d{4}\s+)?(digitally\s+)?(remaster(ed)?|single|radio|album|mono|stereo|original|edit|version|mix|feat\.?|featuring|with|from|explicit|clean|bonus|\d{4})\b.*$", re.I)


def get(url, as_json=True, tries=8, pause=0.0):
    for attempt in range(tries):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json" if as_json else "text/plain"})
            with urllib.request.urlopen(request, timeout=60) as response:
                body = response.read()
            time.sleep(pause)
            value = json.loads(body) if as_json else body.decode("utf-8")
            # Deezer says "quota exceeded" in a 200 response: wait and ask again.
            if as_json and isinstance(value, dict) and value.get("error", {}).get("code") == 4:
                raise RuntimeError("quota")
            return value
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            if attempt == tries - 1:
                raise
            time.sleep(max(int(error.headers.get("Retry-After") or 0), 5 * (attempt + 1)))
        except Exception:
            if attempt == tries - 1:
                raise
            time.sleep(5 * (attempt + 1))


def cached(path, refresh, fetch):
    if path.exists() and not refresh:
        return json.loads(path.read_text(encoding="utf-8"))
    value = fetch()
    path.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    return value


# ---------- The charts ----------
def unlink(text):
    """Wikitext to plain text: [[a|b]] to b, [[a]] to a, templates, refs and markup dropped."""
    text = re.sub(r"<ref[^>]*/>|<ref[^>]*>.*?</ref>", "", text, flags=re.S)
    text = re.sub(r"\{\{\s*(?:sort|sortname)\s*\|[^|}]*\|([^|}]*)(?:\|[^}]*)?\}\}", r"\1", text, flags=re.I)
    text = re.sub(r"\{\{[^{}]*\}\}", "", text)
    text = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", text)
    text = re.sub(r"'''?|<[^>]+>", "", text)
    return re.sub(r"\s+", " ", text).strip()


def chart(year, cache, refresh):
    title = f"Billboard_Year-End_Hot_100_singles_of_{year}"
    source = cached(cache / f"chart-{year}.json", refresh, lambda: get(f"https://en.wikipedia.org/w/index.php?title={title}&action=raw", as_json=False, pause=3))
    if not source:
        return []
    table = source[source.find("{|"):]
    table = table[:table.find("\n|}")]
    rows = []
    for row in table.split("\n|-")[1:]:
        cells = [c for c in re.split(r"\|\||!!|\n[|!]", "\n" + row.strip()) if c.strip()]
        # A cell may start with attributes ('scope="row" | 1', 'rowspan=2 | 15'): drop them.
        cells = [unlink(re.sub(r'^\s*(?:[a-z-]+\s*=\s*(?:"[^"]*"|\S+)\s*)+\|(?!\|)', "", c)) for c in cells]
        if len(cells) < 3 or not re.match(r"^\d+$", cells[0]):
            continue
        rows.append((int(cells[0]), cells[1].strip('" '), cells[2]))
    return rows


# ---------- Matching on Deezer ----------
def plain(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower().replace("&", "and")
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def core_title(title):
    return plain(VERSION_TAG.sub("", title)) or plain(title)


def lead_artist(artists):
    return re.split(r"\s+(?:featuring|feat\.?|ft\.?|with|and|&|x|vs\.?|presents)\s+|,\s*|\s*/\s*", artists, flags=re.I)[0].strip()


def title_forms(title):
    """Other ways to type a title: without a parenthesis ("(I Can't Get No) Satisfaction" is also "Satisfaction"), and
    either half of a slash ("Ebony and Ivory/..." songs on one record)."""
    forms = {re.sub(r"\s*\([^)]*\)\s*", " ", title).strip(), *[part.strip() for part in title.split("/")]}
    forms |= {re.sub(r"[()]", "", title).strip()}
    return sorted(f for f in forms if f and f != title)


def match(title, artists, cache, refresh):
    lead, want = plain(lead_artist(artists)), core_title(title.split("/")[0])
    key = re.sub(r"[^a-z0-9]+", "-", f"{want} {lead}")[:120]

    def search():
        out = []
        for q in (f'artist:"{lead_artist(artists)}" track:"{title.split("/")[0]}"', f"{title.split('/')[0]} {lead_artist(artists)}"):
            found = get("https://api.deezer.com/search?" + urllib.parse.urlencode({"q": q, "limit": 25}), pause=0.12) or {}
            out += found.get("data") or []
            if out:
                break
        return out
    results = cached(cache / "search" / f"{key}.json", refresh, search)
    allowed_extra = OTHER_VERSION.search(title)
    candidates = []
    for r in results:
        name, artist = r.get("title") or "", plain(r.get("artist", {}).get("name") or "")
        if not r.get("readable", True) or not r.get("preview"):
            continue
        if core_title(name) != want and plain(name) != plain(title):
            continue
        if not (artist == lead or lead in artist or artist in lead):
            continue
        if OTHER_VERSION.search(name) and not allowed_extra:
            continue
        candidates.append(r)
    candidates.sort(key=lambda r: -(r.get("rank") or 0))
    best = None
    for r in candidates[:3]:
        album_id = r["album"]["id"]
        album = cached(cache / "album" / f"{album_id}.json", refresh, lambda: get(f"https://api.deezer.com/album/{album_id}", pause=0.12)) or {}
        if album.get("error"):
            continue
        genres = [g["name"] for g in (album.get("genres") or {}).get("data", [])]
        pick = (r, genres)
        if album.get("record_type") != "compile":
            best = pick
            break
        best = best or pick
    if not best:
        return None
    r, genres = best
    genre = next((GENRES[g] for g in genres if g in GENRES), "Other")
    return {"id": r["id"], "genre": genre}


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument("cache")
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--from", dest="first", type=int, default=FIRST_YEAR)
    parser.add_argument("--to", dest="last", type=int, default=LAST_YEAR)
    args = parser.parse_args(argv)
    cache = Path(args.cache)
    for sub in ("search", "album"):
        (cache / sub).mkdir(parents=True, exist_ok=True)
    songs, seen = [], set()
    for year in range(args.first, args.last + 1):
        rows, found = [r for r in chart(year, cache, args.refresh) if r[1]], 0
        # A few searches at once: Deezer allows about 10 requests a second.
        with ThreadPoolExecutor(WORKERS) as pool:
            hits = list(pool.map(lambda row: match(row[1], row[2], cache, args.refresh), rows))
        for (rank, title, artists), hit in zip(rows, hits):
            if not hit or (year, hit["id"]) in seen:
                continue
            seen.add((year, hit["id"]))
            songs.append([year, rank, title, artists, hit["id"], hit["genre"], title_forms(title)])
            found += 1
        counts = {g: sum(1 for s in songs if s[0] == year and s[5] == g) for g in GAME_GENRES + ["Other"]}
        print(year, f"{found}/{len(rows)}", " ".join(f"{g}:{n}" for g, n in counts.items()), flush=True)
    pack = {
        "source": "Billboard Year-End Hot 100 lists on English Wikipedia; tracks, genres and previews from Deezer",
        "built": date.today().isoformat(), "years": [args.first, args.last], "genres": GAME_GENRES, "songs": songs,
    }
    OUT.write_text(json.dumps(pack, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(songs)} songs -> {OUT}")


if __name__ == "__main__":
    main(sys.argv[1:])
