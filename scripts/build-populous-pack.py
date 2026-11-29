"""Build Populous's pack: countries, cities, US states and Canadian provinces, each with its population.

Usage:  python -I scripts/build-populous-pack.py CACHE_DIR [--refresh]
Writes: public/data/populous-pack.json

Sources (downloaded once into CACHE_DIR; --refresh fetches them again):
- Countries: the World Bank's "Population, total" (SP.POP.TOTL) for the latest year it has, from its API
  (https://data.worldbank.org, CC BY 4.0). Regional and income-group aggregates are left out.
- Cities: GeoNames' cities15000 dump (https://www.geonames.org, CC BY 4.0): every populated place over 15,000 people.
  GeoNames counts a city within its official limits ("city proper"), not its metro area: Tokyo is about 9.7 million
  here, not the 37 million of greater Tokyo. The game says so on screen. Only towns and cities themselves are kept
  (feature codes PPL, PPLA-PPLA4, PPLC, PPLG), not sections of a city (PPLX) or places that no longer exist.
- US states and Canadian provinces: the ADM1 entries of GeoNames' US and CA files, which carry a population.
- Country names for the cities: GeoNames' countryInfo.txt.

File format: {"built", "sources", "places": [[id, name, kind, countryCode, countryName, region, population]]}
kind: "country", "city" or "region" (a state or province). region: a city's state or province code for the US and
Canada ("CA" for California, "08" for Ontario), else "".
"""
import argparse
import io
import json
import sys
import urllib.request
import zipfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data" / "populous-pack.json"
USER_AGENT = "GameNight-Populous-pack/1.0 (https://github.com/Raagna/game-night)"
FILES = {
    "wb-population.json": "https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL?format=json&per_page=20000&mrnev=1",
    "wb-countries.json": "https://api.worldbank.org/v2/country?format=json&per_page=400",
    "cities15000.zip": "https://download.geonames.org/export/dump/cities15000.zip",
    "countryInfo.txt": "https://download.geonames.org/export/dump/countryInfo.txt",
    "US.zip": "https://download.geonames.org/export/dump/US.zip",
    "CA.zip": "https://download.geonames.org/export/dump/CA.zip",
}
CITY_CODES = {"PPL", "PPLA", "PPLA2", "PPLA3", "PPLA4", "PPLC", "PPLG"}
# Cities this small are kept only for the US and Canada packs; the world packs start at MIN_WORLD_CITY.
MIN_CITY = 50000
MIN_WORLD_CITY = 300000
# Canada's provinces by their GeoNames code, so a city can say which province it's in.
CA_PROVINCES = {"01": "AB", "02": "BC", "03": "MB", "04": "NB", "05": "NL", "07": "NS", "08": "ON", "09": "PE", "10": "QC", "11": "SK", "12": "YT", "13": "NT", "14": "NU"}


def fetch(cache, refresh):
    cache.mkdir(parents=True, exist_ok=True)
    for name, url in FILES.items():
        path = cache / name
        if refresh or not path.exists():
            print(f"Downloading {name}", file=sys.stderr)
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": USER_AGENT}), timeout=600) as response:
                path.write_bytes(response.read())


def geonames_rows(path, member):
    with zipfile.ZipFile(path) as z, z.open(member) as f:
        for line in io.TextIOWrapper(f, encoding="utf-8"):
            yield line.rstrip("\n").split("\t")


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("cache", type=Path)
    parser.add_argument("--refresh", action="store_true")
    args = parser.parse_args(argv)
    fetch(args.cache, args.refresh)

    # Countries: real ones only (aggregates have the region "Aggregates").
    meta = json.loads((args.cache / "wb-countries.json").read_text(encoding="utf-8"))[1]
    real = {c["id"]: c for c in meta if c["region"]["value"] != "Aggregates"}
    rows = json.loads((args.cache / "wb-population.json").read_text(encoding="utf-8"))[1]
    names = {}
    for line in (args.cache / "countryInfo.txt").read_text(encoding="utf-8").splitlines():
        if line and not line.startswith("#"):
            cols = line.split("\t")
            names[cols[0]] = cols[4]
    places, years = [], set()
    for row in rows:
        country = real.get(row["countryiso3code"]) or next((c for c in real.values() if c.get("iso2Code") and c["id"] == row["countryiso3code"]), None)
        if not country or not row.get("value"):
            continue
        iso2 = country["iso2Code"]
        name = names.get(iso2) or country["name"]
        places.append([f"c-{iso2}", name, "country", iso2, name, "", int(row["value"])])
        years.add(row["date"])

    # Cities.
    for r in geonames_rows(args.cache / "cities15000.zip", "cities15000.txt"):
        code, country, admin1, population = r[7], r[8], r[10], int(r[14] or 0)
        local = country in ("US", "CA")
        if code not in CITY_CODES or population < (MIN_CITY if local else MIN_WORLD_CITY):
            continue
        region = admin1 if country == "US" else CA_PROVINCES.get(admin1, "") if country == "CA" else ""
        places.append([f"g-{r[0]}", r[1], "city", country, names.get(country, country), region, population])

    # States and provinces.
    for country in ("US", "CA"):
        for r in geonames_rows(args.cache / f"{country}.zip", f"{country}.txt"):
            if r[7] == "ADM1" and int(r[14] or 0) > 0:
                region = r[10] if country == "US" else CA_PROVINCES.get(r[10], "")
                places.append([f"g-{r[0]}", r[1], "region", country, names[country], region, int(r[14])])

    places.sort(key=lambda p: -p[6])
    pack = {
        "built": date.today().isoformat(),
        "sources": {
            "countries": f"World Bank, Population, total (SP.POP.TOTL), {max(years)} figures, CC BY 4.0",
            "cities": "GeoNames (geonames.org), city proper, CC BY 4.0",
        },
        "places": places,
    }
    OUT.write_text(json.dumps(pack, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    kinds = {k: sum(p[2] == k for p in places) for k in ("country", "city", "region")}
    print(f"{len(places)} places: {kinds}; countries from {sorted(years)}", file=sys.stderr)


if __name__ == "__main__":
    main(sys.argv[1:])
