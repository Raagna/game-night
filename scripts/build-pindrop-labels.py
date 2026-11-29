"""Build src/pindrop/labels.json: the place names Pin Drop's "names on the map" option shows.

Natural Earth (public domain, https://www.naturalearthdata.com) gives each country, US state and Canadian province a
label point and the zoom level a map should start showing it at. This keeps just those: a name, where to put it and
from which zoom, per pack (world: countries; usa: states; canada: provinces and territories). Zooms are rounded up to
whole tiers, and within a tier the biggest places come first: the map shows names in this order and skips any that
would overlap one already shown, so India and Brazil win their space over their smaller neighbours.

    curl -LO https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson
    curl -LO https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_1_states_provinces.geojson
    python scripts/build-pindrop-labels.py ne_50m_admin_0_countries.geojson ne_50m_admin_1_states_provinces.geojson
"""
import json
import math
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "src" / "pindrop" / "labels.json"
# Disputed areas Natural Earth marks "Indeterminate" (Siachen Glacier, Western Sahara…) get no label, nor do Northern
# Cyprus and Somaliland, which the OpenStreetMap borders under the names don't draw as countries either.
SKIP = {"N. Cyprus", "Somaliland"}
# States and provinces are the top level on their own maps, as countries are on the world map, so they take the top
# tier there (Natural Earth's 3.5 would hide Canada's until the phone's map is zoomed in). Small ones still wait for
# room: the map skips a name that would overlap a bigger one.
TOP_TIER = 2
# Shorter names for a crowded map.
RENAME = {"United States of America": "United States"}


def features(path):
    with open(path, encoding="utf-8") as f:
        return [{**feature["properties"], "_area": area(feature["geometry"])} for feature in json.load(f)["features"]]


def area(geometry):
    """Rough area in square degrees of latitude, enough to rank places by size."""
    polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    total = 0.0
    for polygon in polygons:
        ring = polygon[0]
        shoelace = sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1])) / 2
        mean_lat = sum(y for _, y in ring) / len(ring)
        total += abs(shoelace) * math.cos(math.radians(mean_lat))
    return total


def row(p, name, lat, lng, min_zoom):
    return {"row": [name, round(lat, 2), round(lng, 2), math.ceil(min_zoom)], "area": p["_area"]}


def main(countries_path, provinces_path):
    world = [
        row(p, RENAME.get(p["NAME"], p["NAME"]), p["LABEL_Y"], p["LABEL_X"], p["MIN_LABEL"])
        for p in features(countries_path)
        if p["TYPE"] != "Indeterminate" and p["NAME"] not in SKIP
    ]
    provinces = features(provinces_path)
    usa = [row(p, p["name"], p["latitude"], p["longitude"], TOP_TIER) for p in provinces if p["adm0_a3"] == "USA" and p["name"] != "District of Columbia"]
    canada = [row(p, p["name"], p["latitude"], p["longitude"], TOP_TIER) for p in provinces if p["adm0_a3"] == "CAN"]
    packs = {name: [r["row"] for r in sorted(rows, key=lambda r: (r["row"][3], -r["area"]))] for name, rows in (("world", world), ("usa", usa), ("canada", canada))}
    data = {
        "source": "Natural Earth 1:50m admin 0 countries and admin 1 states/provinces (public domain). Rows: [name, lat, lng, min zoom], in the order the map places them. Built by scripts/build-pindrop-labels.py.",
        **packs,
    }
    text = "{\n" + ",\n".join(
        f'  {json.dumps(key)}: ' + (json.dumps(value, ensure_ascii=False) if key == "source" else "[\n" + ",\n".join("    " + json.dumps(r, ensure_ascii=False) for r in value) + "\n  ]")
        for key, value in data.items()
    ) + "\n}\n"
    OUT.write_text(text, encoding="utf-8")
    print(f"{OUT.name}: " + ", ".join(f"{k} {len(v)}" for k, v in packs.items()))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
