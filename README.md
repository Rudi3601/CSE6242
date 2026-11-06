# US Fatal Traffic Crash Hotspot Analysis

CSE 6242 Team 9. The dashboard currently has a US road map and an API for annual
FARS summaries and precomputed hotspot results. The frontend does not display
crash data yet.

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
Hotspot outputs are not included in this repository and must be supplied by the
analysis pipeline. The API serves the method's stored scores and hotspot labels.

To run backend checks, install `httpx` in the backend environment and run
`backend/.venv/bin/python -m unittest discover -s backend/tests -v`.

Map tiles come from [OpenFreeMap](https://openfreemap.org/) (OpenStreetMap data) and need no API key.
Those tiles have no roads below zoom 4, so the national view uses
`frontend/public/data/us-major-roads.geojson`, built from [Natural Earth](https://www.naturalearthdata.com/)
by `frontend/scripts/build_overview_roads.py`.
