"""Build the Easy and Hard question packs for Jeoparty's Difficulty setting from the Jeopardy season archive.

Usage:  python3 scripts/build-difficulty-packs.py path/to/jeopardy_dataset_seasons_1-42.zip
Writes: public/data/pack-easy.json and public/data/pack-hard.json

Difficulty comes from the show itself: every game in the archive notes the tournament it belongs to, and the
show writes its Kids, Teen and Celebrity games easier and its champions events harder. So:
  Easy: Kids Week (and Holiday Kids Week), Back to School Week, the Teen Tournament, and Celebrity games
        (Celebrity Jeopardy!, Primetime Celebrity Jeopardy!, Power Players), from every season, plus the
        Primetime Celebrity games in extra_matches.tsv that the season files don't have.
  Hard: Tournament of Champions (and the Ultimate one), Masters, the Invitational, Champions Wildcard, Battle of
        the Decades, The Greatest of All Time, All-Star Games, Super Jeopardy! and the International events.
Every other game (regular games, College, Teachers, Seniors, ...) is Classic, which is the per-season archive.

Each pack is {"pack": "easy" | "hard", "categories": [...], "finals": [...]}, the season file format
(see build-question-data.py) with the game's tag added at the end:
  categories: [category, air_date, round, [[clue, response] x5], [topic ids], tag]
  finals:     [category, air_date, clue, response, tag]
"""
import importlib.util
import json
import re
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

# The season builder's own cleaning, media filter and topic tagging, so packs and seasons agree.
_spec = importlib.util.spec_from_file_location("seasons", Path(__file__).with_name("build-question-data.py"))
seasons = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(seasons)

# First match wins, so "Celebrity Invitational" is Easy before "Invitational" can make it Hard.
TAGS = [
    ("easy", "Kids Week", re.compile(r"\bKids\b", re.I)),
    ("easy", "Back to School Week", re.compile(r"Back to School", re.I)),
    ("easy", "Teen Tournament", re.compile(r"Teen Tournament", re.I)),
    ("easy", "Celebrity", re.compile(r"Celebrity|Power Players", re.I)),
    ("hard", "Tournament of Champions", re.compile(r"Tournament of Champions", re.I)),
    ("hard", "Masters", re.compile(r"\bMasters\b", re.I)),
    ("hard", "Invitational", re.compile(r"Invitational Tournament", re.I)),
    ("hard", "Champions Wildcard", re.compile(r"Champions Wildcard", re.I)),
    ("hard", "Battle of the Decades", re.compile(r"Battle of the Decades", re.I)),
    ("hard", "Greatest of All Time", re.compile(r"Greatest of All Time", re.I)),
    ("hard", "All-Star Games", re.compile(r"All-Star Games", re.I)),
    ("hard", "Super Jeopardy!", re.compile(r"Super Jeopardy", re.I)),
    ("hard", "International", re.compile(r"International (Tournament|Championship)", re.I)),
]


def tag_for(notes):
    """(pack, tag) for a game's notes, or None for a Classic game."""
    for pack, tag, pattern in TAGS:
        if pattern.search(notes or ""):
            return pack, tag
    return None


# extra_matches.tsv names its rounds; the season files number them. Primetime Celebrity's Triple Jeopardy round goes
# on the Double Jeoparty board, the game's second board.
ROUND_NAMES = {"single": "1", "double": "2", "triple": "2", "final": "3"}


def rows(zf, names):
    for name in names:
        for row in seasons.season_rows(zf, name):
            row["round"] = ROUND_NAMES.get(row["round"], row["round"])
            yield row


def build(zf, names):
    groups, finals = defaultdict(list), {"easy": [], "hard": []}
    tags = {}
    for row in rows(zf, names):
        found = tag_for(row.get("notes"))
        if not found:
            continue
        pack, tag = found
        clue, response, category = seasons.tidy(row["answer"]), seasons.tidy(row["question"]), seasons.tidy(row["category"]).upper()
        if not (clue and response and category):
            continue
        if row["round"] == "3":
            if not seasons.MEDIA.search(clue):
                finals[pack].append([category, row["air_date"], clue, response, tag])
            continue
        if row["round"] not in ("1", "2"):
            continue
        try:
            value = int(row["clue_value"] or 0)
        except ValueError:
            continue
        key = (row["air_date"], int(row["round"]), category)
        # A game in both a season file and extra_matches.tsv counts once.
        groups[key].append((value, clue, response))
        tags[key] = (pack, tag)
    categories = {"easy": [], "hard": []}
    for key, clues in groups.items():
        clues = sorted(set(clues))
        air_date, round_number, category = key
        values = sorted({value for value, _, _ in clues})
        # Same rules as the season files: a complete five-clue category, nothing that needs a picture or sound.
        if len(clues) != 5 or len(values) != 5 or 0 in values or any(seasons.MEDIA.search(clue) for _, clue, _ in clues):
            continue
        clues.sort()
        pairs = [[clue, response] for _, clue, response in clues]
        pack, tag = tags[key]
        categories[pack].append([category, air_date, round_number, pairs, seasons.classify(category, pairs), tag])
    for pack in categories:
        categories[pack].sort(key=lambda c: (c[1], c[2]), reverse=True)
        # A game can show up in a season file and in extra_matches.tsv; keep one copy of each final.
        finals[pack] = sorted({(f[1], f[0]): f for f in finals[pack]}.values(), key=lambda f: f[1], reverse=True)
    return categories, finals


def main(zip_path):
    seasons.OUT.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as zf:
        names = [n for n in zf.namelist() if re.search(r"seasons/season\d+\.tsv$", n) or n.endswith("/extra_matches.tsv")]
        categories, finals = build(zf, names)
    for pack in ("easy", "hard"):
        data = {"pack": pack, "categories": categories[pack], "finals": finals[pack]}
        (seasons.OUT / f"pack-{pack}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        counts = Counter(c[5] for c in categories[pack])
        rounds = Counter(c[2] for c in categories[pack])
        print(f"{pack}: {len(categories[pack])} categories ({rounds[1]} Jeoparty, {rounds[2]} Double), {len(finals[pack])} finals")
        for tag, count in counts.most_common():
            print(f"  {tag}: {count}")


if __name__ == "__main__":
    main(sys.argv[1])
