# US Fatal Traffic Crash Hotspot Analysis

CSE 6242 Team 9. The dashboard shows a US road map with H3 hotspot cells for each
method, ranked by color or size either nationwide or among the cells in view.
Crash locations for the training years or the held-out test year can be overlaid,
along with the share of on-screen crashes that fall inside hotspot cells. Crash
points come from `/api/crashes/points`, so they need the backend running.

## Run locally

Requires Node 20 or newer and Python 3.10 or newer.

Backend, from the repo root:

```sh
python3 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt
backend/.venv/bin/uvicorn main:app --app-dir backend --reload --port 8000
```

Frontend, in a second terminal:

```sh
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. API docs are at http://127.0.0.1:8000/docs.

The map still works if the backend is off; the header shows `Backend: offline`.

## Structure

- `frontend/src/mapConfig.js`: basemap, region bounds, and road styling
- `frontend/src/components/MapView.jsx`: MapLibre map
- `frontend/src/api/client.js`: API calls
- `backend/main.py`: annual FARS summaries and precomputed H3 hotspot endpoints

## Backend data

The backend defaults to `backend/data`, independent of the working directory.
Set `DATA_D` to use another data directory. Annual summaries read
`accident - YEAR_cleaned.csv.gz`, count unique `CRASH_ID` values, and sum `FATALS`
once per crash. Crashes without valid coordinates still count in annual totals.
Missing files return HTTP 404; unavailable fatality counts return `null`.

Hotspot detection runs offline. Export one CSV (optionally gzip-compressed) per
method and three-year training window to
`backend/data/hotspots/METHOD/START-END.csv` or `.csv.gz`. Methods are `grid`,
`kde`, and `hdbscan`; windows range from `2015-2017` to `2021-2023`. The following
year is the test year and must not be included in training. Each CSV must have
these columns:

| Column | Contents |
| --- | --- |
| `h3` | Unique H3 cell identifier from the shared comparison grid |
| `score` | Finite numeric score produced by that method |
| `rank` | Positive integer rank, with 1 highest |
| `is_hotspot` | `true` or `false`, assigned by the offline method |

For example, `/api/hotspots?method=kde&window=2018-2020` reads
`hotspots/kde/2018-2020.csv` and reports `test_year: 2021`. Results are returned
in rank order. Updated hotspot files are reloaded automatically; annual data
is cached until the backend restarts. A header-only CSV represents an empty
result; missing outputs return HTTP 404 and malformed outputs return HTTP 500.
Hotspot outputs are generated locally by `backend/hotspot.py` and ignored by Git.
The API serves the method's stored scores and hotspot labels.

## Generate hotspots

After installing `backend/requirements.txt`, generate all three methods for all
seven training windows from the repository root:

```sh
backend/.venv/bin/python -m backend.hotspot
```

This writes 21 CSV files under `backend/data/hotspots`, plus a JSON file beside
each CSV recording its parameters, library versions, and training/test years.
Only eligible crashes with valid cleaned coordinates are used; crash IDs are
deduplicated. Overlapping windows reuse the loaded yearly data. Test-year data
is never read during generation.

All methods score the same cells occupied in the training window, at H3 resolution
7 by default. KDE and HDBSCAN use US National Atlas Equal Area coordinates
(EPSG:2163) in metres. The default parameters are starting values for analysis;
they have not been tuned or evaluated on future crashes.

| Method | Score | Defaults |
| --- | --- | --- |
| Grid | Number of training crashes in the cell | H3 resolution 7 |
| Gaussian KDE | Estimated crashes per square kilometre at the cell centre | 5 km bandwidth; KD-tree with relative tolerance `1e-4` |
| HDBSCAN | Sum of cluster membership strengths of crashes in the cell; noise contributes zero | Minimum cluster size 20, minimum samples 5, selection epsilon 0 km; Boruvka KD-tree |

The highest-scoring `ceil(0.05 * number_of_cells)` cells are flagged as hotspots,
excluding zero-score cells. Ties are broken by H3 identifier for reproducibility.
Ranks support comparisons across methods; raw scores have different meanings.
Cells unseen in training are absent from the CSV and should count as non-hotspots
when evaluating held-out crashes. These outputs describe crash concentrations,
not exposure-adjusted risk. The HDBSCAN score is a membership-weighted count
chosen to map its clusters onto the shared grid.

To select a window or change parameters:

```sh
backend/.venv/bin/python -m backend.hotspot --windows 2021-2023 --methods grid kde hdbscan --bandwidth-km 10 --min-cluster-size 30 --cluster-selection-epsilon-km 0.5
```

Other options include `--resolution`, `--hotspot-fraction`, `--min-samples`,
`--data-directory`, and `--output-directory`. Regeneration atomically replaces
the corresponding CSVs. Use separate output directories for parameter sweeps
so they do not replace the dashboard's default results.

To run backend checks, install `httpx` in the backend environment and run
`backend/.venv/bin/python -m unittest discover -s backend/tests -v`.

Map tiles come from [OpenFreeMap](https://openfreemap.org/) (OpenStreetMap data) and need no API key.
Those tiles have no roads below zoom 4, so the national view uses
`frontend/public/data/us-major-roads.geojson`, built from [Natural Earth](https://www.naturalearthdata.com/)
by `frontend/scripts/build_overview_roads.py`.

The state and city search reads `frontend/public/data/places.json`, which lists each state's cities
with at least 10 fatal crashes and a bounding box from their crash coordinates. Rebuild it with
`cd frontend && python3 scripts/build_places.py ../backend/data public/data/places.json`.
