"""Find a photo clue on Wikimedia Commons for each Pin Drop place, with its credit.

Usage:  python scripts/build-pindrop-photos.py CACHE_DIR [--refresh] [--report report.txt] [--sheets SHEET_DIR]
Writes: src/pindrop/photos.json

For each place in src/pindrop/places.json:
  1. Find its Wikidata item: search Wikidata for the answer's name (the part before the first comma), then English
     Wikipedia if that finds nothing, and keep the first match whose coordinates (P625) are within MAX_KM of the
     place's own. QIDS below pins an item by hand where the search picks the wrong one.
  2. Take the item's main image (P18), unless FILES below names a better file (or None: no photo for that place).
  3. Ask Commons for the file's size, type and licence. A photo is kept when it is a JPEG, PNG or WebP at least
     MIN_WIDTH px wide under a free licence (CC0, public domain, CC BY or CC BY-SA).

The photos are hotlinked, never copied into this repository: each is a THUMB_WIDTH px thumbnail on
upload.wikimedia.org (Commons only serves its standard thumbnail widths, https://w.wiki/GHai; 800 px is refused, 960
works). The phones load the 500 px one, which the client gets by swapping the width in the URL.

A photo is a clue, not the answer, so it should not show the place's name: no signs, captions or labels where that
can be avoided. Nothing here can check that; --sheets SHEET_DIR draws contact sheets of every photo with its place
id so a person can look them over, and a photo that gives the answer away goes in FILES with a better file or None.

Every API reply is cached in CACHE_DIR (one file per request), so a rerun only asks again with --refresh. Requests
are spaced out and carry a User-Agent naming this project, as Wikimedia asks of scripts.

File format: {"about", "source", "built", "thumbWidth", "photos": {placeId: {"url", "width", "height", "page",
"author", "license", "licenseUrl"}}}. url is the thumbnail, page the file's page on Commons (the credit links there).
"""
import hashlib
import html
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLACES = ROOT / "src" / "pindrop" / "places.json"
OUT = ROOT / "src" / "pindrop" / "photos.json"
USER_AGENT = "GameNight-PinDrop-photos/1.0 (https://github.com/Raagna/game-night)"
WIKIDATA = "https://www.wikidata.org/w/api.php"
WIKIPEDIA = "https://en.wikipedia.org/w/api.php"
COMMONS = "https://commons.wikimedia.org/w/api.php"
THUMB_WIDTH = 960
SHEET_WIDTH = 250
MIN_WIDTH = 640
# How far a Wikidata item's coordinates may be from the place's own and still be taken as the same place. Cities and
# parks have their point somewhere inside them, so this is generous.
MAX_KM = 60
MIME_TYPES = {"image/jpeg", "image/png", "image/webp"}
MAX_URL = 600  # cleanPhoto in server/pindrop.js drops longer links
PAUSE = 0.4

# Places whose Wikidata item the search gets wrong or can't find: place id -> QID.
QIDS = {
}
# A better Commons file than the item's main image (the main image names the place, shows a map or isn't a photo),
# or None for no photo at all: place id -> "File name.jpg" | None.
FILES = {
    # Looked over on the contact sheets (2026-11-25): these give the answer away, and no better file was picked yet.
    "u-hollywood-sign": None,  # the sign's letters are the answer
    "c-lake-louise": None,  # a road sign reading "Lake Louise" (and not the lake)
    "w-source-of-the-nile": None,  # a sign naming the source of the Nile
    "w-liverpool": None,  # a collage with the Cavern Club's sign
    "w-point-nemo": None,  # a map with the spot circled
    "w-strait-of-gibraltar": None,  # a satellite view: the coastlines are the answer
    "u-kilauea": None,  # a satellite view showing the island's outline
    # The 2026-11-28 places, looked over the same way.
    "w-hollywood-sign": None,  # the sign's letters are the answer
    "w-bermuda": None,  # a satellite view: the island's outline is the answer
    "w-socotra": None,  # a satellite view of the whole island
    "w-lake-natron": None,  # a satellite view of the lake's outline
    "w-pripyat": None,  # a collage that includes the town's sign
    "u-salem": None,  # a "Witch House" sign
    "u-logan-pass": None,  # the pass's own sign
    "u-trinity-site": None,  # the monument's plaque reads "Trinity Site"
    "u-lambeau-field": None,  # the stadium's name on its facade
    "w-grand-palace-bangkok": "Grand Palace Bangkok.jpg",  # the main image's Thai file name makes too long a link
}


# ---------- Fetching, with a cache ----------
_last = 0.0


def fetch(cache, url, refresh=False):
    path = cache / (hashlib.sha1(url.encode()).hexdigest() + ".json")
    if path.exists() and not refresh:
        return json.loads(path.read_text(encoding="utf-8"))
    global _last
    wait = PAUSE - (time.time() - _last)
    if wait > 0:
        time.sleep(wait)
    for attempt in range(4):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(request, timeout=30) as reply:
                data = json.loads(reply.read().decode("utf-8"))
            break
        except Exception as error:  # Network hiccup or rate limit: back off and try again.
            if attempt == 3:
                raise
            print(f"  retrying ({error})", file=sys.stderr)
            time.sleep(3 * (attempt + 1))
    _last = time.time()
    path.write_text(json.dumps(data), encoding="utf-8")
    return data


def api(cache, base, refresh=False, **params):
    query = urllib.parse.urlencode({"format": "json", "formatversion": 2, **params})
    return fetch(cache, f"{base}?{query}", refresh)


def chunks(items, size):
    for i in range(0, len(items), size):
        yield items[i:i + size]


# ---------- Finding each place's Wikidata item ----------
def km_between(a, b):
    lat1, lng1, lat2, lng2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 2 * 6371.0088 * math.asin(min(1, math.sqrt(h)))


def claim_values(entity, prop):
    """The values of one property, preferred-rank first, deprecated ones left out."""
    claims = [c for c in entity.get("claims", {}).get(prop, []) if c.get("rank") != "deprecated"]
    claims.sort(key=lambda c: c.get("rank") != "preferred")
    return [c["mainsnak"]["datavalue"]["value"] for c in claims if c.get("mainsnak", {}).get("datavalue")]


def entities(cache, qids, refresh):
    found = {}
    for batch in chunks(sorted(set(qids)), 50):
        reply = api(cache, WIKIDATA, refresh, action="wbgetentities", ids="|".join(batch), props="claims|labels", languages="en")
        found.update({qid: entity for qid, entity in reply.get("entities", {}).items() if "missing" not in entity})
    return found


def candidates(cache, place, refresh):
    """QIDs that might be the place, best guesses first."""
    name = place["answer"].split(",")[0].strip()
    reply = api(cache, WIKIDATA, refresh, action="wbsearchentities", search=name, language="en", uselang="en", type="item", limit=8)
    qids = [hit["id"] for hit in reply.get("search", [])]
    # English Wikipedia's search reads the whole answer ("Teatro Amazonas, Manaus, Brazil"), which helps when the
    # name alone is ambiguous.
    reply = api(cache, WIKIPEDIA, refresh, action="query", generator="search", gsrsearch=place["answer"], gsrlimit=5, prop="pageprops", ppprop="wikibase_item")
    pages = sorted(reply.get("query", {}).get("pages", []), key=lambda page: page.get("index", 99))
    qids += [page["pageprops"]["wikibase_item"] for page in pages if page.get("pageprops", {}).get("wikibase_item")]
    return list(dict.fromkeys(qids))


def match_item(place, qids, items):
    """The first candidate near enough to the place, preferring one with a main image."""
    near = []
    for qid in qids:
        entity = items.get(qid)
        coords = [v for v in claim_values(entity, "P625") if v.get("globe", "").endswith("Q2")] if entity else []
        if not coords:
            continue
        km = min(km_between((place["lat"], place["lng"]), (c["latitude"], c["longitude"])) for c in coords)
        if km <= MAX_KM:
            near.append((qid, km))
    with_image = [(qid, km) for qid, km in near if claim_values(items[qid], "P18")]
    return (with_image or near or [(None, None)])[0]


# ---------- Commons file details and licences ----------
def plain(value, limit):
    text = html.unescape(re.sub(r"<[^>]+>", " ", value or ""))
    text = re.sub(r"\s+", " ", text).strip(" ,;")
    return text if len(text) <= limit else text[:limit - 1].rstrip() + "…"


def free_licence(meta):
    """'CC BY-SA 4.0'-style short name when the file is under a licence the game can use, else None."""
    code = (meta.get("License", {}).get("value") or "").lower()
    short = plain(meta.get("LicenseShortName", {}).get("value"), 40)
    if re.match(r"^(cc0|pd|public domain|cc-by(-sa)?-[\d.]+)", code) or re.match(r"^(CC0|Public domain|CC BY(-SA)? [\d.]+)", short, re.I):
        return short or code.upper()
    return None


def thumb_url(info):
    """The thumbnail on upload.wikimedia.org, without tracking parameters."""
    url = info.get("thumburl") or info.get("url") or ""
    url = url.split("?")[0].replace("https://thumb.wikimedia.org/", "https://upload.wikimedia.org/")
    return url if url.startswith("https://upload.wikimedia.org/wikipedia/commons/") else None


def file_details(cache, files, refresh):
    details = {}
    for batch in chunks(sorted(set(files)), 40):
        reply = api(cache, COMMONS, refresh, action="query", titles="|".join("File:" + f for f in batch), prop="imageinfo",
                    iiprop="url|size|mime|extmetadata", iiurlwidth=THUMB_WIDTH,
                    iiextmetadatafilter="Artist|Credit|LicenseShortName|License|LicenseUrl|UsageTerms")
        normal = {n["to"]: n["from"] for n in reply.get("query", {}).get("normalized", [])}
        for page in reply.get("query", {}).get("pages", []):
            if page.get("missing") or not page.get("imageinfo"):
                continue
            name = page["title"].removeprefix("File:")
            details[normal.get(page["title"], page["title"]).removeprefix("File:")] = details[name] = page["imageinfo"][0]
    return details


def photo_for(info):
    """The photo entry for a file, or the reason it can't be used."""
    if not info:
        return None, "file not found on Commons"
    if info.get("mime") not in MIME_TYPES:
        return None, f"not a photo ({info.get('mime')})"
    if info.get("width", 0) < MIN_WIDTH:
        return None, f"too small ({info.get('width')} px)"
    meta = info.get("extmetadata", {})
    licence = free_licence(meta)
    if not licence:
        return None, f"licence not usable ({meta.get('LicenseShortName', {}).get('value')})"
    url = thumb_url(info)
    if not url:
        return None, "no upload.wikimedia.org thumbnail"
    if len(url) > MAX_URL or len(info.get("descriptionurl", "")) > MAX_URL:
        return None, "link too long for the server's check (cleanPhoto takes up to 600 characters)"
    author = plain(meta.get("Artist", {}).get("value"), 80) or plain(meta.get("Credit", {}).get("value"), 80) or "Unknown author"
    licence_url = (meta.get("LicenseUrl", {}).get("value") or "").strip()
    width = info.get("thumbwidth") or info["width"]
    height = info.get("thumbheight") or info["height"]
    return {
        "url": url, "width": width, "height": height,
        "page": info["descriptionurl"].split("?")[0], "author": author, "license": licence,
        **({"licenseUrl": licence_url} if licence_url.startswith("https://") else {}),
    }, None


# ---------- Contact sheets for a person to look over ----------
def contact_sheets(cache, places, photos, sheet_dir, refresh):
    from io import BytesIO
    from PIL import Image, ImageDraw
    sheet_dir.mkdir(parents=True, exist_ok=True)
    shots = [(place["id"], photos[place["id"]]) for place in places if place["id"] in photos]
    cols, rows, cell, label = 6, 4, SHEET_WIDTH, 22
    for n, page in enumerate(chunks(shots, cols * rows), 1):
        sheet = Image.new("RGB", (cols * cell, rows * (cell + label)), "white")
        draw = ImageDraw.Draw(sheet)
        for i, (place_id, photo) in enumerate(page):
            x, y = (i % cols) * cell, (i // cols) * (cell + label)
            small = photo["url"].replace(f"/{THUMB_WIDTH}px-", f"/{SHEET_WIDTH}px-")
            path = cache / ("img-" + hashlib.sha1(small.encode()).hexdigest() + ".jpg")
            if refresh or not path.exists():
                time.sleep(PAUSE)
                request = urllib.request.Request(small, headers={"User-Agent": USER_AGENT})
                with urllib.request.urlopen(request, timeout=30) as reply:
                    path.write_bytes(reply.read())
            image = Image.open(BytesIO(path.read_bytes())).convert("RGB")
            image.thumbnail((cell - 4, cell - 4))
            sheet.paste(image, (x + (cell - image.width) // 2, y + (cell - image.height) // 2))
            draw.text((x + 4, y + cell + 4), place_id, fill="black")
        sheet.save(sheet_dir / f"sheet-{n:02}.jpg", quality=85)
    print(f"Contact sheets in {sheet_dir}")


def main(argv):
    if len(argv) < 2:
        sys.exit(__doc__)
    cache = Path(argv[1])
    cache.mkdir(parents=True, exist_ok=True)
    refresh = "--refresh" in argv
    report_path = Path(argv[argv.index("--report") + 1]) if "--report" in argv else None
    sheet_dir = Path(argv[argv.index("--sheets") + 1]) if "--sheets" in argv else None
    places = json.loads(PLACES.read_text(encoding="utf-8"))["places"]

    # 1. Each place's Wikidata item.
    found = {place["id"]: [QIDS[place["id"]]] if place["id"] in QIDS else candidates(cache, place, refresh) for place in places}
    items = entities(cache, [qid for qids in found.values() for qid in qids], refresh)
    report, chosen = [], {}
    for place in places:
        if place["id"] in QIDS:
            chosen[place["id"]] = (QIDS[place["id"]], 0.0)
        else:
            chosen[place["id"]] = match_item(place, found[place["id"]], items)

    # 2. Each place's file.
    files = {}
    for place in places:
        pid, (qid, km) = place["id"], chosen[place["id"]]
        if pid in FILES:
            if FILES[pid]:
                files[pid] = FILES[pid]
            continue
        images = claim_values(items.get(qid, {}), "P18") if qid else []
        if images:
            files[pid] = images[0]
    details = file_details(cache, list(files.values()), refresh)

    # 3. Each place's photo and credit.
    photos = {}
    for place in places:
        pid, (qid, km) = place["id"], chosen[place["id"]]
        where = f"{qid} ({km:.0f} km)" if qid else "no Wikidata item"
        if pid not in files:
            reason = "left out by hand" if pid in FILES else f"{where}, no main image" if qid else where
            report.append(f"NO PHOTO  {pid}: {reason}")
            continue
        photo, problem = photo_for(details.get(files[pid].replace("_", " ")) or details.get(files[pid]))
        if problem:
            report.append(f"NO PHOTO  {pid}: {files[pid]}: {problem}")
            continue
        photos[pid] = photo
        report.append(f"photo     {pid}: {where} {files[pid]} · {photo['author']} · {photo['license']}")

    OUT.write_text(json.dumps({
        "about": "Photo clues for Pin Drop, hotlinked from Wikimedia Commons: a thumbnail and its credit (author, licence and the file's page) for each place in places.json that has a suitable freely licensed photo. Built by scripts/build-pindrop-photos.py; rebuild with it rather than editing by hand.",
        "source": "Wikimedia Commons (https://commons.wikimedia.org), found through Wikidata",
        "built": date.today().isoformat(), "thumbWidth": THUMB_WIDTH,
        "photos": photos,
    }, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    summary = f"{len(photos)} of {len(places)} places have a photo; wrote {OUT.relative_to(ROOT)}"
    report.append(summary)
    print(summary)
    if report_path:
        report_path.write_text("\n".join(report) + "\n", encoding="utf-8")
    else:
        print("\n".join(line for line in report if line.startswith("NO PHOTO")))
    if sheet_dir:
        contact_sheets(cache, places, photos, sheet_dir, refresh)


if __name__ == "__main__":
    main(sys.argv)
