import json
import h3
import pandas as pd 
from pathlib import Path

YEARS = list(range(2015, 2025))

METHODS = ["grid", "kde", "hdbscan"]
SRC=Path("data/hotspots_r8")
DEST=Path("../frontend/public/data/hotspots")

for csv_path in sorted(SRC.glob("*/*.csv")):
    df = pd.read_csv(csv_path)
    df = df[df["is_hotspot"]==True]
    n=len(df)
    features = []
    for i, row in df.iterrows():
        ring = [[lng, lat] for lat, lng in h3.cell_to_boundary(row["h3"])]
        ring.append(ring[0])
        features.append({
            "type": "Feature",
            "geometry": {
                "type": "Polygon",
                "coordinates": [ring]
            },
            "properties": {
                "h3": row["h3"],
                "score": row["score"],
                "rank": row["rank"]
            }
        })
    out_path = DEST / csv_path.parent.name / f"{csv_path.stem}.geojson"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "w") as f:
        json.dump({
            "type": "FeatureCollection",
            "features": features
        }, f)
    f.close()
