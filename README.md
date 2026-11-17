# US Fatal Traffic Crash Hotspot Analysis

CSE 6242 Team 9. The dashboard currently has a US road map and a placeholder API.
It does not show crash data yet.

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
- `backend/main.py`: placeholder endpoints; replace the `TODO`s with real data

Map tiles come from [OpenFreeMap](https://openfreemap.org/) (OpenStreetMap data) and need no API key.
Those tiles have no roads below zoom 4, so the national view uses
`frontend/public/data/us-major-roads.geojson`, built from [Natural Earth](https://www.naturalearthdata.com/)
by `frontend/scripts/build_overview_roads.py`.
