"""Build the state and city list for the area search from the FARS crash files.

Each state lists the cities that had fatal crashes, and every state and city gets a
bounding box drawn from its own crash coordinates, so the map can zoom to it.
2015-2017 files only have the numeric CITY code, so cities are keyed by
(STATE, CITY) and named from the years that also have CITYNAME.

Usage: python3 scripts/build_places.py ../backend/data public/data/places.json
"""

import csv
import gzip
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

YEARS = range(2015, 2025)
# FARS reserves these city codes for "not in a city", "other" and "unknown".
EXCLUDED_CITY_CODES = {0, 9997, 9998, 9999}
EXCLUDED_CITY_NAMES = {"NOT APPLICABLE", "NOT REPORTED", "OTHER", "UNKNOWN"}
# Cities with fewer crashes than this cannot hold a hotspot worth focusing on.
MIN_CITY_CRASHES = 10
# Trim this share of crashes from each edge so a few mislocated records
# do not stretch a box across the state.
CITY_TRIM = 0.05
STATE_TRIM = 0.002
MIN_CITY_SPAN = 0.04
PAD_FRACTION = 0.1
COORDINATE_DECIMALS = 3


def quantile(sorted_values, q):
    return sorted_values[min(len(sorted_values) - 1, max(0, round(q * (len(sorted_values) - 1))))]


def bounds(points, trim, min_span=0.0):
    lngs = sorted(lng for lng, _ in points)
    lats = sorted(lat for _, lat in points)
    west, east = quantile(lngs, trim), quantile(lngs, 1 - trim)
    south, north = quantile(lats, trim), quantile(lats, 1 - trim)
    pad_x = max((east - west) * PAD_FRACTION, (min_span - (east - west)) / 2, 0)
    pad_y = max((north - south) * PAD_FRACTION, (min_span - (north - south)) / 2, 0)
    box = [[west - pad_x, south - pad_y], [east + pad_x, north + pad_y]]
    return [[round(value, COORDINATE_DECIMALS) for value in corner] for corner in box]


def display_name(name):
    return name.title() if name.isupper() else name


def main(data_dir, output_path):
    state_points = defaultdict(list)
    city_points = defaultdict(list)
    city_names = defaultdict(Counter)

    for year in YEARS:
        with gzip.open(Path(data_dir) / f"accident - {year}_cleaned.csv.gz", "rt", encoding="utf-8") as file:
            for row in csv.DictReader(file):
                if row["COORDINATES_VALID"] != "True":
                    continue
                state = row["STATENAME"]
                point = (float(row["LONGITUDE_CLEAN"]), float(row["LATITUDE_CLEAN"]))
                state_points[state].append(point)
                code = int(row["CITY"])
                if code in EXCLUDED_CITY_CODES:
                    continue
                city_points[(state, code)].append(point)
                if row.get("CITYNAME"):
                    city_names[(state, code)][row["CITYNAME"].strip()] += 1

    cities_by_state = defaultdict(list)
    for key, points in city_points.items():
        names = city_names.get(key)
        if len(points) < MIN_CITY_CRASHES or not names:
            continue
        name = names.most_common(1)[0][0]
        if name.upper() in EXCLUDED_CITY_NAMES:
            continue
        cities_by_state[key[0]].append({
            "name": display_name(name),
            "crashes": len(points),
            "bounds": bounds(points, CITY_TRIM, MIN_CITY_SPAN),
        })

    states = []
    for state in sorted(state_points):
        cities = sorted(cities_by_state[state], key=lambda city: city["name"])
        # Two city codes can share a spelling; keep the one with more crashes.
        unique = {}
        for city in cities:
            if city["name"] not in unique or city["crashes"] > unique[city["name"]]["crashes"]:
                unique[city["name"]] = city
        states.append({
            "name": state,
            "bounds": bounds(state_points[state], STATE_TRIM),
            "cities": list(unique.values()),
        })

    with open(output_path, "w", encoding="utf-8") as output_file:
        json.dump({"states": states}, output_file, separators=(",", ":"))
    print(f"Wrote {len(states)} states and {sum(len(s['cities']) for s in states)} cities to {output_path}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
