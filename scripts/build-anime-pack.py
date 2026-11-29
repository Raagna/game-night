"""Build Anime Clue Drop's pack: about a thousand anime, each with its names, a wall of characters with picture links,
its genres, year, studio and popularity, and the names of its first opening and ending songs.

Usage:  python scripts/build-anime-pack.py CACHE_DIR [--pages 40] [--refresh] [--report report.txt]
Writes: public/data/anime-pack.json

Sources (every answer is fetched once and cached in CACHE_DIR, so a rerun only fetches what's missing):
- AniList (https://anilist.co, GraphQL API): the most popular anime, POPULARITY_DESC, 50 to a page. Titles,
  synonyms, genres, tags, format, year, studio, popularity, and the 16 most-favourited characters with their role
  (MAIN / SUPPORTING / BACKGROUND), favourites and picture link. Adult titles and the Hentai genre are left out;
  shows in the Ecchi genre are marked "ecchi" so the setup can leave them out (it does by default: a shared TV).
- AnisongDB (https://anisongdb.com): each show's opening and ending songs (title and artist), by MyAnimeList id.
  Only the names go in the pack (the Theme Songs format shows them as text). There is no audio: Deezer's API terms
  (October 2026) only let approved developers in, and only through Deezer's own widget, which shows the song's title,
  so the Intros and Outros formats wait for a source that allows it.

A show and its sequels, prequels, side stories, summaries and alternative versions are one entry (they're found
through AniList's relations among the fetched shows): the most popular one stands for the franchise, and the other
entries' titles count as answers too. Names are kept only in Latin script, since answers are typed on a phone.

Character pictures belong to their studios: the pack only links to them on AniList's own image server, and the TV
loads them while the game is on. Nothing is copied into the repo.

Descriptions (the Descriptions format) are hand-written and live in scripts/anime-descriptions.json, keyed by AniList
id: {"text": "...", "checked": false}. Claude drafts them; a person sets "checked" once they've read each one.

File format: {"source", "built", "shows": [{id, title, names, year, format, studio, genres, ecchi, tags, popularity, rank,
characters: [{name, names, role, image}] (up to 8, most famous last), songs: {op: {title, artist}, ed: ...} (either may
be missing), description: {text, checked} | null}]}
"""
import argparse
import json
import re
import sys
import time
import unicodedata
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data" / "anime-pack.json"
DESCRIPTIONS = ROOT / "scripts" / "anime-descriptions.json"
USER_AGENT = "GameNight-AnimeClueDrop-pack/1.0 (https://github.com/Raagna/game-night)"
ANILIST = "https://graphql.anilist.co"
ANISONGDB = "https://anisongdb.com/api/mal_ids_request"
DEFAULT_IMAGE = "/default.jpg"
LEFT_OUT_GENRES = {"Hentai"}
# The tags worth a category of their own (AniList tags, with how sure AniList is, 0-100).
CATEGORY_TAGS = {"Shounen", "Shoujo", "Seinen", "Josei", "Isekai", "Super Power", "Martial Arts", "School", "Military",
                 "Time Manipulation", "Magic", "Idol", "Space", "Vampire", "Detective", "Cooking", "Samurai", "Robots", "Post-Apocalyptic",
                 "Survival", "Gods", "Demons", "Ninja", "Pirates", "Swordplay", "Video Games", "Coming of Age"}
# Relations that make two entries the same show for answering ("Attack on Titan Season 2" is still Attack on Titan).
SAME_SHOW = {"SEQUEL", "PREQUEL", "PARENT", "SIDE_STORY", "SUMMARY", "ALTERNATIVE", "COMPILATION", "CONTAINS"}

QUERY = """query($page:Int){ Page(page:$page, perPage:50){ pageInfo{hasNextPage} media(type:ANIME, sort:POPULARITY_DESC, isAdult:false){
 id idMal title{romaji english} synonyms format seasonYear startDate{year} episodes genres popularity countryOfOrigin
 studios(isMain:true){nodes{name}} tags{name rank} relations{edges{relationType(version:2) node{id type}}}
 characters(sort:[FAVOURITES_DESC], perPage:16){edges{role node{id name{full first last alternative} favourites image{large}}}} } } }"""


def request(url, data=None, headers=None, tries=5):
    body = json.dumps(data).encode() if data is not None else None
    hdrs = {"User-Agent": USER_AGENT, "Accept": "application/json", **({"Content-Type": "application/json"} if body else {}), **(headers or {})}
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=body, headers=hdrs), timeout=60) as response:
                return json.loads(response.read())
        except urllib.error.HTTPError as error:
            wait = int(error.headers.get("Retry-After") or 0) or 5 * (attempt + 1)
            if error.code not in (429, 500, 502, 503, 504) or attempt == tries - 1:
                raise
            print(f"  HTTP {error.code}, waiting {wait}s", file=sys.stderr)
            time.sleep(wait)
        except (urllib.error.URLError, TimeoutError):
            if attempt == tries - 1:
                raise
            time.sleep(5 * (attempt + 1))


def cached(path, refresh, fetch, pause):
    if path.exists() and not refresh:
        return json.loads(path.read_text(encoding="utf-8"))
    value = fetch()
    path.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    time.sleep(pause)
    return value


# ---------- Names ----------
def latin(text):
    """Only names a phone keyboard types: Latin letters, digits and punctuation (accents are fine)."""
    letters = [c for c in text if c.isalpha()]
    return bool(letters) and all(unicodedata.name(c, "").startswith("LATIN") for c in letters)


def tidy(text):
    return re.sub(r"\s+", " ", str(text or "")).strip()


def title_names(media):
    """Every way to type a show's title: English, romaji, Latin-script synonyms, and the parts either side of a colon
    ("Demon Slayer: Kimetsu no Yaiba" also counts as "Demon Slayer"). A trailing "(2011)" or "Season 2" is dropped."""
    out = []
    for raw in [media["title"].get("english"), media["title"].get("romaji"), *(media.get("synonyms") or [])]:
        name = tidy(raw)
        if not name or not latin(name):
            continue
        name = re.sub(r"\s*\((?:19|20)\d\d\)$", "", name)
        name = re.sub(r"\s+(?:Season|Part|Cour)\s+\d+$|\s+\d+(?:st|nd|rd|th)\s+Season$", "", name, flags=re.I)
        out.append(name)
        for part in re.split(r"\s*[:\-–]\s+", name):
            if len(part) >= 4 and part != name:
                out.append(part)
    seen, names = set(), []
    for name in out:
        if name.lower() not in seen and len(name) <= 80:
            seen.add(name.lower())
            names.append(name)
    return names


def character_names(node):
    name = node["name"]
    full = tidy(name.get("full"))
    names = [full] if full and latin(full) else []
    for part in (name.get("first"), name.get("last")):
        part = tidy(part)
        if part and len(part) >= 3 and latin(part):
            names.append(part)
    for alt in name.get("alternative") or []:
        alt = tidy(alt)
        if alt and latin(alt) and len(alt) <= 40:
            names.append(alt)
    seen, out = set(), []
    for n in names:
        if n.lower() not in seen:
            seen.add(n.lower())
            out.append(n)
    return out


def wall(media):
    """Up to 8 pictured characters, most famous last: the last is the show's best-loved main character, and the first is
    a lesser-known face (a supporting or background character with few favourites)."""
    chars = []
    for edge in media["characters"]["edges"]:
        node, image = edge["node"], (edge["node"].get("image") or {}).get("large") or ""
        names = character_names(node)
        if not names or not image.startswith("https://s4.anilist.co/") or image.endswith(DEFAULT_IMAGE):
            continue
        chars.append({"name": names[0], "names": names, "role": edge["role"], "fav": node.get("favourites") or 0, "image": image})
    chars.sort(key=lambda c: -c["fav"])
    mains = [c for c in chars if c["role"] == "MAIN"]
    if not mains:
        return []
    star = mains[0]
    rest = [c for c in chars if c is not star]
    # Spread the picks from famous to little-known: take every other face down the list, so the wall grows from a
    # background face to the star.
    picks = rest[::2][:7] if len(rest) > 7 else rest
    picks = sorted(picks, key=lambda c: c["fav"])
    return [{k: c[k] for k in ("name", "names", "role", "image")} for c in [*picks, star]][-8:]


# ---------- Songs ----------
def first_songs(entries, mal_id):
    """The show's first opening and first ending, as AnisongDB lists them for this MAL id."""
    songs = {}
    for entry in entries:
        if (entry.get("linked_ids") or {}).get("myanimelist") != mal_id:
            continue
        match = re.match(r"(Opening|Ending)\s*(\d*)", entry.get("songType") or "")
        if not match or entry.get("isDub") or entry.get("isRebroadcast"):
            continue
        kind, number = ("op" if match[1] == "Opening" else "ed"), int(match[2] or 1)
        if kind not in songs or number < songs[kind][0]:
            songs[kind] = (number, {"title": tidy(entry.get("songName")), "artist": tidy(entry.get("songArtist"))})
    return {kind: song for kind, (_, song) in songs.items() if song["title"]}


# ---------- Building ----------
def main(argv):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("cache", type=Path)
    parser.add_argument("--pages", type=int, default=40)
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args(argv)
    for sub in ("anilist", "anisongdb"):
        (args.cache / sub).mkdir(parents=True, exist_ok=True)

    media = []
    for page in range(1, args.pages + 1):
        print(f"AniList page {page}", file=sys.stderr)
        data = cached(args.cache / "anilist" / f"page-{page:03d}.json", args.refresh, lambda: request(ANILIST, {"query": QUERY, "variables": {"page": page}}), 2.2)
        media += data["data"]["Page"]["media"]
        if not data["data"]["Page"]["pageInfo"]["hasNextPage"]:
            break
    by_id = {m["id"]: m for m in media}
    report = []

    # One entry per franchise: union the fetched shows along their same-show relations.
    parent = {m["id"]: m["id"] for m in media}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    for m in media:
        for edge in m["relations"]["edges"]:
            other = edge["node"]["id"]
            if edge["relationType"] in SAME_SHOW and other in by_id:
                a, b = find(m["id"]), find(other)
                if a != b:
                    parent[b] = a
    groups = {}
    for m in media:  # already most popular first, so each group's first member is its most popular entry
        groups.setdefault(find(m["id"]), []).append(m)

    descriptions = json.loads(DESCRIPTIONS.read_text(encoding="utf-8")) if DESCRIPTIONS.exists() else {}
    shows = []
    for members in groups.values():
        lead = members[0]
        if set(lead["genres"] or []) & LEFT_OUT_GENRES:
            report.append(f"left out (genre): {lead['title']['romaji']}")
            continue
        if lead.get("format") not in ("TV", "MOVIE", "ONA", "TV_SHORT", "OVA"):
            continue
        names = title_names(lead)
        for other in members[1:]:
            names += [n for n in title_names(other) if n.lower() not in {x.lower() for x in names}]
        title = tidy(lead["title"].get("english") or lead["title"]["romaji"])
        if not names or not latin(title):
            report.append(f"left out (no Latin title): {lead['id']}")
            continue
        studio = next(iter(lead["studios"]["nodes"] or []), {}).get("name", "")
        shows.append({
            "id": lead["id"], "mal": lead.get("idMal"), "title": title, "names": names[:24],
            "year": lead.get("seasonYear") or (lead.get("startDate") or {}).get("year"), "format": lead.get("format"),
            "studio": studio, "genres": [g for g in lead["genres"] or [] if g != "Ecchi"], "ecchi": "Ecchi" in (lead["genres"] or []),
            "tags": [t["name"] for t in lead.get("tags") or [] if t["name"] in CATEGORY_TAGS and t["rank"] >= 60],
            "popularity": lead.get("popularity") or 0, "characters": wall(lead), "songs": {},
            "description": descriptions.get(str(lead["id"])),
        })
    shows.sort(key=lambda s: -s["popularity"])
    for rank, show in enumerate(shows, 1):
        show["rank"] = rank

    # Opening and ending songs, 40 MAL ids to a request.
    with_mal = [s for s in shows if s["mal"]]
    for start in range(0, len(with_mal), 40):
        batch = with_mal[start:start + 40]
        print(f"AnisongDB {start + 1}-{start + len(batch)}", file=sys.stderr)
        entries = cached(args.cache / "anisongdb" / f"batch-{start:05d}-{batch[0]['mal']}.json", args.refresh,
                         lambda: request(ANISONGDB, {"mal_ids": [s["mal"] for s in batch]}), 1.0)
        for show in batch:
            show["_songs"] = first_songs(entries, show["mal"])
    found = {"op": 0, "ed": 0}
    for show in shows:
        show["songs"] = show.pop("_songs", {})
        for kind in show["songs"]:
            found[kind] += 1
        show.pop("mal")

    pack = {
        "source": "AniList (anilist.co) for shows and characters, AnisongDB (anisongdb.com) for song names",
        "built": date.today().isoformat(),
        "shows": shows,
    }
    OUT.write_text(json.dumps(pack, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    walls = sum(len(s["characters"]) >= 4 for s in shows)
    described = sum(bool(s["description"]) for s in shows)
    summary = f"{len(shows)} shows; {walls} with a wall of 4+ faces; openings: {found['op']}; endings: {found['ed']}; descriptions: {described}"
    print(summary, file=sys.stderr)
    if args.report:
        args.report.write_text(summary + "\n" + "\n".join(report) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1:])
