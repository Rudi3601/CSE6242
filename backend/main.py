"""Serve cleaned FARS summaries and precomputed H3 hotspot results."""

from enum import Enum
from functools import lru_cache
import os
from pathlib import Path

import pandas as pd
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.gzip import GZipMiddleware
from pydantic import BaseModel, Field

YEARS = list(range(2015, 2025))
DATA_DIRECTORY = Path(os.environ.get("DATA_D", Path(__file__).parent / "data"))
# Each method is fit on three years and tested on the following year.
WINDOWS = [f"{year}-{year + 2}" for year in YEARS[:-3]]


class Method(str, Enum):
    grid = "grid"
    kde = "kde"
    hdbscan = "hdbscan"


class Health(BaseModel):
    status: str
    data_mode: str


class Meta(BaseModel):
    years: list[int]
    windows: list[str]
    methods: list[Method]


class CrashSummary(BaseModel):
    year: int
    crashes: int | None
    fatalities: int | None


class CrashPoints(BaseModel):
    year: int
    # One [longitude, latitude, fatalities] entry per hotspot-eligible crash.
    points: list[tuple[float, float, int]]


class HotspotCell(BaseModel):
    h3: str = Field(min_length=1)
    score: float = Field(allow_inf_nan=False)
    rank: int = Field(ge=1)
    is_hotspot: bool


class HotspotResponse(BaseModel):
    method: Method
    window: str
    test_year: int
    cells: list[HotspotCell]


app = FastAPI(title="US Fatal Crash Hotspot API", version="0.1.0")
app.add_middleware(GZipMiddleware, minimum_size=1000)


def accident_file(year: int) -> Path:
    path = DATA_DIRECTORY / f"accident - {year}_cleaned.csv.gz"
    fallback = Path(__file__).resolve().parent.parent / path.name
    default_directory = Path(__file__).parent / "data"
    return fallback if not path.exists() and DATA_DIRECTORY == default_directory and "DATA_D" not in os.environ else path


@lru_cache(maxsize=len(YEARS))
def load_data(year: int) -> pd.DataFrame:
    if year not in YEARS:
        raise ValueError(f"Choose a year from {YEARS[0]} to {YEARS[-1]}")
    path = accident_file(year)
    try:
        # Parse only the columns needed by the annual summary.
        return pd.read_csv(
            path,
            encoding="latin-1",
            usecols=["CRASH_ID", "FATALS"],
            dtype={"CRASH_ID": str, "FATALS": "Int64"},
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=f"No cleaned FARS data for {year}") from exc


@lru_cache(maxsize=len(YEARS))
def load_points(year: int) -> CrashPoints:
    path = accident_file(year)
    try:
        data = pd.read_csv(
            path,
            encoding="latin-1",
            usecols=["CRASH_ID", "FATALS", "LATITUDE_CLEAN", "LONGITUDE_CLEAN", "HOTSPOT_ELIGIBLE"],
            dtype={"CRASH_ID": str, "HOTSPOT_ELIGIBLE": str},
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=f"No cleaned FARS data for {year}") from exc
    data = data.dropna(subset=["CRASH_ID"]).drop_duplicates(subset="CRASH_ID")
    latitude = pd.to_numeric(data["LATITUDE_CLEAN"], errors="coerce").round(5)
    longitude = pd.to_numeric(data["LONGITUDE_CLEAN"], errors="coerce").round(5)
    fatalities = pd.to_numeric(data["FATALS"], errors="coerce").fillna(0).astype(int)
    valid = (
        latitude.between(-90, 90) & longitude.between(-180, 180)
        & data["HOTSPOT_ELIGIBLE"].str.strip().str.lower().isin(("true", "1"))
    )
    points = list(zip(longitude[valid], latitude[valid], fatalities[valid]))
    return CrashPoints(year=year, points=points)


@lru_cache(maxsize=len(Method) * len(WINDOWS))
def load_hotspot_cells(path: Path, modified_ns: int) -> list[HotspotCell]:
    """Cache validated outputs; the modification time invalidates replaced files."""
    try:
        data = pd.read_csv(
            path,
            usecols=["h3", "score", "rank", "is_hotspot"],
            dtype={"h3": str},
        )
        if data["h3"].duplicated().any():
            raise ValueError("Each H3 cell must occur only once")
        cells = [HotspotCell.model_validate(row) for row in data.to_dict("records")]
        return sorted(cells, key=lambda cell: (cell.rank, cell.h3))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Hotspot output no longer exists") from exc
    except (ValueError, OSError, pd.errors.ParserError) as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Invalid hotspot output {path.name}: expected h3, score, rank, is_hotspot columns with valid values",
        ) from exc


@app.get("/api/health", response_model=Health)
def health() -> Health:
    return Health(status="ok", data_mode="live")


@app.get("/api/meta", response_model=Meta)
def meta() -> Meta:
    return Meta(years=YEARS, windows=WINDOWS, methods=list(Method))


@app.get("/api/crashes/summary", response_model=CrashSummary)
def crash_summary(year: int = Query(ge=YEARS[0], le=YEARS[-1])) -> CrashSummary:
    data = load_data(year).drop_duplicates(subset="CRASH_ID")
    # Coordinate eligibility affects hotspot analysis, not national crash totals.
    fatalities = data["FATALS"].sum(min_count=1) if not data.empty else 0
    return CrashSummary(
        year=year,
        crashes=len(data),
        fatalities=None if pd.isna(fatalities) else int(fatalities),
    )


@app.get("/api/crashes/points", response_model=CrashPoints)
def crash_points(year: int = Query(ge=YEARS[0], le=YEARS[-1])) -> CrashPoints:
    return load_points(year)


@app.get("/api/hotspots", response_model=HotspotResponse)
def hotspots(method: Method, window: str) -> HotspotResponse:
    if window not in WINDOWS:
        raise HTTPException(status_code=404, detail=f"Unknown window: {window}")

    test_year = int(window.split("-")[1]) + 1
    for suffix in (".csv", ".csv.gz"):
        path = DATA_DIRECTORY / "hotspots" / method.value / f"{window}{suffix}"
        try:
            modified_ns = path.stat().st_mtime_ns
        except FileNotFoundError:
            continue
        return HotspotResponse(
            method=method,
            window=window,
            test_year=test_year,
            cells=load_hotspot_cells(path, modified_ns),
        )
    raise HTTPException(
        status_code=404,
        detail=f"No precomputed hotspot output for {method.value}, {window}; expected hotspots/{method.value}/{window}.csv or .csv.gz in DATA_D",
    )


if __package__:
    from .dashboard import router
else:
    from dashboard import router

app.include_router(router)
