"""Build the national-zoom road layer from Natural Earth's ne_10m_roads.geojson.

OpenFreeMap has no road data below zoom 4, so the default US view needs its own file.

Usage: python3 scripts/build_overview_roads.py ne_10m_roads.geojson public/data/us-major-roads.geojson
Source: https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_roads.geojson
"""

import json
import sys

COORDINATE_DECIMALS = 3
ROAD_CLASS_BY_TYPE = {"Major Highway": "motorway", "Beltway": "motorway"}
DEFAULT_ROAD_CLASS = "trunk"
EXCLUDED_TYPES = {"Ferry", "Ferry Route", "Unknown"}


def round_coordinates(value):
    if isinstance(value[0], (int, float)):
        return [round(coordinate, COORDINATE_DECIMALS) for coordinate in value[:2]]
    return [round_coordinates(item) for item in value]


def main(source_path, output_path):
    with open(source_path, encoding="utf-8") as source_file:
        source = json.load(source_file)

    features = []
    for feature in source["features"]:
        properties = feature["properties"]
        if properties["sov_a3"] != "USA" or properties["type"] in EXCLUDED_TYPES:
            continue
        geometry = feature["geometry"]
        features.append({
            "type": "Feature",
            "properties": {
                "class": ROAD_CLASS_BY_TYPE.get(properties["type"], DEFAULT_ROAD_CLASS),
            },
            "geometry": {
                "type": geometry["type"],
                "coordinates": round_coordinates(geometry["coordinates"]),
            },
        })

    with open(output_path, "w", encoding="utf-8") as output_file:
        json.dump({"type": "FeatureCollection", "features": features}, output_file, separators=(",", ":"))
    print(f"Wrote {len(features)} roads to {output_path}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
