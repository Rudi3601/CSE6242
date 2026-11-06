"""Serve cleaned FARS summaries and precomputed H3 hotspot results."""

from enum import Enum
from functools import lru_cache
import os
from pathlib import Path

import pandas as pd
from fastapi import FastAPI, HTTPException, Query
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


@lru_cache(maxsize=len(YEARS))
def load_data(year: int) -> pd.DataFrame:
    if year not in YEARS:
<<<<<<< HEAD
        raise ValueError(f"Choose a year from {YEARS[0]} to {YEARS[-1]}")
    path = DATA_DIRECTORY / f"accident - {year}_cleaned.csv.gz"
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


=======
        raise ValueError(f"Choose a year in the years that we have data for: {YEARS[0]} to {YEARS[-1]}")
    path = DATA_DIRECTORY/ f"accident - {year}_cleaned.csv.gz"
    if not path.exists():
        return None
    df = pd.read_csv(path, usecols=lambda c: c.strip().upper() in {"ST_CASE", "FATALS"}, encoding='latin-1')
    df.columns = [c.strip().upper() for c in df.columns]
    return df
>>>>>>> a455898 (Added hotspot.py)
@app.get("/api/health", response_model=Health)
def health() -> Health:
    return Health(status="ok", data_mode="live")


@app.get("/api/meta", response_model=Meta)
def meta() -> Meta:
    return Meta(years=YEARS, windows=WINDOWS, methods=list(Method))


@app.get("/api/crashes/summary", response_model=CrashSummary)
def crash_summary(year: int = Query(ge=YEARS[0], le=YEARS[-1])) -> CrashSummary:
<<<<<<< HEAD
    data = load_data(year).drop_duplicates(subset="CRASH_ID")
    # Coordinate eligibility affects hotspot analysis, not national crash totals.
    fatalities = data["FATALS"].sum(min_count=1) if not data.empty else 0
    return CrashSummary(
        year=year,
        crashes=len(data),
        fatalities=None if pd.isna(fatalities) else int(fatalities),
    )
=======
    df=load_data(year)
    if df is None:
        return CrashSummary(year=year, crashes=None, fatalities=None)
    else:
        if len({"ST_CASE", "FATALS"} - set(df.columns)) > 0:
            missing_cols = {"ST_CASE", "FATALS"} - set(df.columns)
            raise HTTPException(status_code=404, detail=f"Cleaned data for year {year} is missing the columns {missing_cols}")
        crashes = 
>>>>>>> a455898 (Added hotspot.py)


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
