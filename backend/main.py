"""Placeholder API for the crash hotspot dashboard.

Every response is empty or static. Replace each TODO with a read from the
precomputed outputs; keep the response models so the frontend keeps working.
"""

from enum import Enum
import os
from functools import lru_cache
import pandas as pd
from pathlib import Path
from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel

YEARS = list(range(2015, 2025))
DATA_DIRECTORY = Path(os.environ.get("DATA_D", "data"))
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
    h3: str
    score: float
    rank: int
    is_hotspot: bool


class HotspotResponse(BaseModel):
    method: Method
    window: str
    test_year: int
    cells: list[HotspotCell]


app = FastAPI(title="US Fatal Crash Hotspot API", version="0.1.0")

@lru_cache
def load_data(year:int) -> pd.DataFrame | None:
    if year not in YEARS:
        return ValueError(f"Choose a year in the years that we have data for: {YEARS[0]} to {YEARS[-1]}")
    path = f"{DATA_DIRECTORY}/accident - {year}_cleaned.csv.gz"
    if not path.exists():
        return None
    return pd.read_csv(path, encoding='latin-1')
    
@app.get("/api/health", response_model=Health)
def health() -> Health:
    return Health(status="ok", data_mode="stub")


@app.get("/api/meta", response_model=Meta)
def meta() -> Meta:
    return Meta(years=YEARS, windows=WINDOWS, methods=list(Method))


@app.get("/api/crashes/summary", response_model=CrashSummary)
def crash_summary(year: int = Query(ge=YEARS[0], le=YEARS[-1])) -> CrashSummary:
    # TODO: aggregate the cleaned FARS files for this year.
    return CrashSummary(year=year, crashes=None, fatalities=None)


@app.get("/api/hotspots", response_model=HotspotResponse)
def hotspots(method: Method, window: str) -> HotspotResponse:
    if window not in WINDOWS:
        raise HTTPException(status_code=404, detail=f"Unknown window: {window}")

    # TODO: load this method and window from the precomputed hotspot output.
    test_year = int(window.split("-")[1]) + 1
    return HotspotResponse(method=method, window=window, test_year=test_year, cells=[])
