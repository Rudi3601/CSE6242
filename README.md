# Fatal Crash Atlas

CSE 6242 Team 9. An interactive visual analysis of US fatal crash concentrations using NHTSA FARS records from 2015–2024. Compare grid counts, Gaussian KDE, and HDBSCAN on a shared H3 grid, with three-year training windows and a held-out following year.

## Run locally

Requires Node 20 or newer and Python 3.10 or newer. From the repository root, start the backend:

```sh
python3 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt
backend/.venv/bin/uvicorn backend.main:app --reload --port 8001
```

In a second terminal, start the frontend:

```sh
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. API documentation is available at http://127.0.0.1:8001/docs. The project uses port 8001 to avoid the homework file server on port 8000. Restart an existing backend after updating the code. Internet access is needed for OpenFreeMap tiles and the optional web fonts.

To use a different backend port:

```sh
API_TARGET=http://127.0.0.1:8002 npm run dev
```

## Explore

- Select any of the seven training windows from 2015–2017 through 2021–2023. The following year is always held out.
- Switch between grid counts, KDE, and HDBSCAN. Choose the top 1%, 2%, or 5% of training-occupied cells with positive scores.
- Use **Method agreement** to display cells flagged by one, two, or all three methods. The inspector reports pairwise national Jaccard overlap.
- Use **Changes over time** to compare the selected method with the preceding training window.
- Switch between training and held-out crash records. Choose individual training years and filter by state, urban/rural classification, weather, lighting, and collision type.
- After choosing a state, type a city in **City** to zoom to it. City search only moves the map; crash filters stay at the state level.
- Click month, hour, or weather bars to filter crashes. Multiple months may be selected. Each chart retains its own unfiltered distribution while respecting the other filters.
- Click a hotspot or an entry in the inspector to view its method ranks, temporal classification, annual crash counts, and linked charts. Clear the selection to return charts to the map view.
- Zoom out to see crash clusters, and click a cluster to expand it. Toggle crash points, crash-density heatmap, hotspot cells, and roads independently.
- Choose color or size encoding and national or in-view hotspot ranking.
- Adjust H3 resolution, KDE bandwidth, HDBSCAN minimum cluster size, and cluster-selection epsilon, then choose **Apply parameters**. The API recomputes real results in the background. Analysis progress and errors appear on the map. National recomputation can take time.
- Export the current national hotspot comparison as CSV, including ranks, scores, method membership, temporal labels, and model parameters. **Share analysis** copies a URL containing model settings and view mode; viewport, selections, and crash filters are not included.

Crash filtering changes overlays, charts, and viewport coverage statistics. It does not refit the hotspot models. Local ranking rescales already selected national hotspots; it does not select a fresh local top percentage. Size encoding changes drawn geometry only; crash coverage always uses complete H3 cells.

## Temporal labels

Labels are descriptive comparisons of consecutive training windows for the selected method:

- **New:** flagged now and not in the preceding window.
- **Diminishing:** no longer flagged, or its rank percentile among flagged cells fell by more than 10 percentage points.
- **Intensifying:** continuing hotspot whose rank percentile among flagged cells improved by more than 10 percentage points.
- **Persistent:** flagged in both windows with a percentile change of at most 10 percentage points.
- **No prior window:** the earliest training window has no preceding comparison.

These labels are not statistical significance tests. The cutoff is a share of occupied cells, not an exact share of geographic area. Coverage uses eligible geocoded crashes. Results describe crash concentrations, not causal or exposure-adjusted risk.

## Data and computation

Keep cleaned annual files named `accident - YEAR_cleaned.csv.gz` in `backend/data` or the repository root. Set `DATA_D` to explicitly choose another directory. An explicit directory does not fall back to the repository root.

Default precomputed outputs belong in `backend/data/hotspots/METHOD/START-END.csv`, with the adjacent JSON metadata written by the generator. Methods are `grid`, `kde`, and `hdbscan`. CSV fields are `h3`, `score`, `rank`, and `is_hotspot`. Dashboard reuse requires matching metadata; missing or different parameter settings are computed from the cleaned training records. Test-year data is never used to fit a model.

Generate all default method/window outputs:

```sh
backend/.venv/bin/python -m backend.hotspot
```

Generate a specific configuration:

```sh
backend/.venv/bin/python -m backend.hotspot --windows 2021-2023 --resolution 8 --bandwidth-km 2 --min-cluster-size 10 --output-directory backend/data/experiments
```

The city search reads `frontend/public/data/places.json`, which lists each state's cities with at least 10 fatal crashes and a bounding box from their crash coordinates. Rebuild it after the cleaned data changes:

```sh
cd frontend && python3 scripts/build_places.py ../backend/data public/data/places.json
```

Custom interactive analyses are cached in process memory and recomputed after a backend restart. The API runs at most one computation at a time and bounds its job queue and caches. CPU work and frontend crash aggregation run separately from interactive rendering. Default model parameters are H3 resolution 7, KDE bandwidth 5 km, HDBSCAN minimum cluster size 20, minimum samples 5, and selection epsilon 0 km. KDE and HDBSCAN use EPSG:2163 projected coordinates in metres.

## Validation

```sh
backend/.venv/bin/pip install -r backend/requirements-dev.txt
backend/.venv/bin/python -m unittest discover -s backend/tests -v
cd frontend
npm test
npm run build
```

The tests cover crash eligibility and deduplication, held-out year separation, algorithm outputs, API validation, temporal labels, agreement metrics, job reuse/retry, viewport ranking, and linked filtering/coverage.

## Structure

- `backend/hotspot.py`: reproducible hotspot computation and exports
- `backend/main.py`: annual summaries, crash points, and stored hotspot endpoints
- `backend/dashboard.py`: attributed crash records and background comparison analyses
- `frontend/src/analytics.worker.js`: crash filtering, coverage, and chart aggregation
- `frontend/src/analysis.js`: H3 map geometry and shared analysis helpers
- `frontend/src/components`: map, controls, charts, and hotspot inspection

Map tiles use OpenFreeMap/OpenStreetMap, with the national road overview from Natural Earth. The full research evaluation and user study described in the progress report are separate from the interactive dashboard.
