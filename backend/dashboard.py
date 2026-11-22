from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
import hashlib
import json
from importlib import import_module
from threading import Lock
from typing import Literal

import numpy as np
import pandas as pd
from fastapi import APIRouter, HTTPException, Query

if __package__:
    from . import hotspot
else:
    import hotspot


router = APIRouter(prefix="/api")
executor = ThreadPoolExecutor(max_workers=1)
jobs = {}
job_lock = Lock()
FIELDS = ["longitude", "latitude", "fatalities", "year", "month", "hour", "state", "area", "weather", "light", "type"]


def data_path(year):
    main = import_module(f"{__package__}.main" if __package__ else "main")
    return main.accident_file(year)


@lru_cache(maxsize=7)
def records_for_year(year):
    columns = ["CRASH_ID", "FATALS", "LATITUDE_CLEAN", "LONGITUDE_CLEAN", "HOTSPOT_ELIGIBLE", "COORDINATES_VALID", "MONTH", "HOUR_CLEAN", "STATENAME", "RUR_URB_LABEL_CLEAN", "WEATHER_LABEL_CLEAN", "LGT_COND_LABEL_CLEAN", "MAN_COLL_LABEL_CLEAN"]
    try:
        data = pd.read_csv(data_path(year), encoding="latin-1", usecols=lambda c: c in columns)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=f"No cleaned FARS data for {year}") from exc
    required = {"CRASH_ID", "LATITUDE_CLEAN", "LONGITUDE_CLEAN", "HOTSPOT_ELIGIBLE"}
    if required - set(data.columns):
        raise HTTPException(status_code=422, detail=f"Missing crash fields for {year}")
    data = data.dropna(subset=["CRASH_ID"]).drop_duplicates("CRASH_ID").copy()
    lat = pd.to_numeric(data.LATITUDE_CLEAN, errors="coerce")
    lng = pd.to_numeric(data.LONGITUDE_CLEAN, errors="coerce")
    valid = lat.between(-90, 90) & lng.between(-180, 180)
    valid &= data.HOTSPOT_ELIGIBLE.astype(str).str.lower().isin(["true", "1"])
    if "COORDINATES_VALID" in data:
        valid &= data.COORDINATES_VALID.astype(str).str.lower().isin(["true", "1"])
    data = data.loc[valid].copy()
    result = pd.DataFrame({"longitude": lng[valid], "latitude": lat[valid]})
    for target, source, default in [("fatalities", "FATALS", 0), ("month", "MONTH", 0), ("hour", "HOUR_CLEAN", -1)]:
        result[target] = pd.to_numeric(data[source], errors="coerce").fillna(default).astype(int) if source in data else default
    result["year"] = year
    for target, source in [("state", "STATENAME"), ("area", "RUR_URB_LABEL_CLEAN"), ("weather", "WEATHER_LABEL_CLEAN"), ("light", "LGT_COND_LABEL_CLEAN"), ("type", "MAN_COLL_LABEL_CLEAN")]:
        result[target] = data[source].fillna("Unknown").astype(str) if source in data else "Unknown"
    return result[FIELDS].values.tolist()


@router.get("/crashes/records")
def crash_records(window: str):
    if window not in hotspot.WINDOWS:
        raise HTTPException(status_code=422, detail="Unknown training window")
    start, end = map(int, window.split("-"))
    return {"fields": FIELDS, "window": window, "rows": [row for year in range(start, end + 2) for row in records_for_year(year)]}


def load_training(window, resolution):
    start, end = map(int, window.split("-"))
    years = []
    for year in range(start, end + 1):
        directory = data_path(year).parent
        years.append(hotspot.load_crashes(year, directory, resolution))
    return pd.concat(years, ignore_index=True).drop_duplicates("CRASH_ID")


@lru_cache(maxsize=5)
def window_scores(window, resolution, bandwidth, min_cluster, epsilon):
    main = import_module(f"{__package__}.main" if __package__ else "main")
    config = hotspot.HotspotConfig(resolution=resolution, bandwidth_km=bandwidth, min_cluster_size=min_cluster, cluster_selection_epsilon_km=epsilon)
    defaults = config == hotspot.HotspotConfig()
    outputs = {}
    if defaults:
        for method in hotspot.METHODS:
            path = main.DATA_DIRECTORY / "hotspots" / method / f"{window}.csv"
            metadata_path = path.with_suffix(".json")
            if path.exists() and metadata_path.exists():
                metadata = json.loads(metadata_path.read_text())
                if metadata.get("parameters") == config.__dict__ and metadata.get("window") == window:
                    outputs[method] = pd.read_csv(path).sort_values(["rank", "h3"])
    missing = tuple(method for method in hotspot.METHODS if method not in outputs)
    if missing:
        outputs.update(hotspot.compute_hotspots(load_training(window, resolution), config, missing))
    return outputs


def flagged(frame, fraction):
    n = int(np.ceil(len(frame) * fraction / 100))
    return frame.loc[(frame["rank"] <= n) & (frame["score"] > 0)]


def temporal_label(current, previous, current_total, previous_total, has_previous):
    if not has_previous:
        return "unavailable"
    if current is None and previous is None:
        return "not_flagged"
    if current is None:
        return "diminishing"
    if previous is None:
        return "new"
    change = previous / max(previous_total, 1) - current / max(current_total, 1)
    return "intensifying" if change > 0.1 else "diminishing" if change < -0.1 else "persistent"


def build_analysis(window, method, resolution, bandwidth, min_cluster, epsilon, fraction, progress=None):
    if progress:
        progress("Scoring the three methods on the training window")
    scores = window_scores(window, resolution, bandwidth, min_cluster, epsilon)
    selected = {name: flagged(frame, fraction).set_index("h3") for name, frame in scores.items()}
    index = hotspot.WINDOWS.index(window)
    previous_window = hotspot.WINDOWS[index - 1] if index else None
    previous = None
    previous_total = 0
    if previous_window:
        if progress:
            progress("Comparing the previous training window")
        prior_scores = window_scores(previous_window, resolution, bandwidth, min_cluster, epsilon)
        previous = flagged(prior_scores[method], fraction).set_index("h3")
        previous_total = len(previous)
    support = set().union(*(set(frame.index) for frame in selected.values()))
    if previous is not None:
        support.update(previous.index)
    cells = []
    for cell in sorted(support):
        ranks = {name: int(frame.loc[cell, "rank"]) if cell in frame.index else None for name, frame in selected.items()}
        values = {name: float(frame.loc[cell, "score"]) if cell in frame.index else None for name, frame in selected.items()}
        prior_rank = int(previous.loc[cell, "rank"]) if previous is not None and cell in previous.index else None
        cells.append({"h3": cell, "ranks": ranks, "scores": values, "agreement": sum(rank is not None for rank in ranks.values()), "previous_rank": prior_rank, "temporal": temporal_label(ranks[method], prior_rank, len(selected[method]), previous_total, previous_window is not None)})
    comparison = []
    for a, b in [("grid", "kde"), ("grid", "hdbscan"), ("kde", "hdbscan")]:
        sa, sb = set(selected[a].index), set(selected[b].index)
        comparison.append({"a": a, "b": b, "jaccard": len(sa & sb) / len(sa | sb) if sa | sb else None, "dice": 2 * len(sa & sb) / (len(sa) + len(sb)) if sa or sb else None})
    return {"window": window, "test_year": int(window[-4:]) + 1, "previous_window": previous_window, "method": method, "resolution": resolution, "fraction": fraction, "parameters": {"bandwidth": bandwidth, "min_cluster": min_cluster, "epsilon": epsilon}, "candidate_cells": len(scores[method]), "counts": {name: len(frame) for name, frame in selected.items()}, "comparison": comparison, "cells": cells}


def execute_job(key, arguments):
    def progress(message):
        with job_lock:
            jobs[key].update(status="running", message=message)
    try:
        result = build_analysis(*arguments, progress=progress)
        with job_lock:
            jobs[key].update(status="complete", message="Analysis ready", result=result)
    except Exception as exc:
        with job_lock:
            jobs[key].update(status="failed", message=str(exc))


@router.get("/analysis")
def analysis(window: str, method: Literal["grid", "kde", "hdbscan"] = "kde", resolution: int = Query(7, ge=7, le=9), bandwidth: float = Query(5, ge=0.5, le=10), min_cluster: int = Query(20, ge=5, le=100), epsilon: float = Query(0, ge=0, le=5), fraction: int = Query(5, ge=1, le=5), retry_failed: bool = False):
    if window not in hotspot.WINDOWS:
        raise HTTPException(status_code=422, detail="Unknown training window")
    if fraction not in (1, 2, 5):
        raise HTTPException(status_code=422, detail="Hotspot cutoff must be 1, 2, or 5 percent")
    arguments = (window, method, resolution, bandwidth, min_cluster, epsilon, fraction)
    key = hashlib.sha256(json.dumps(arguments).encode()).hexdigest()[:20]
    with job_lock:
        if retry_failed and key in jobs and jobs[key]["status"] == "failed":
            jobs.pop(key)
        if key not in jobs:
            if sum(job["status"] in ("queued", "running") for job in jobs.values()) >= 4:
                raise HTTPException(status_code=429, detail="Analysis queue is full. Try again shortly.")
            finished = [k for k, job in jobs.items() if job["status"] in ("complete", "failed")]
            while len(jobs) >= 10 and finished:
                jobs.pop(finished.pop(0))
            jobs[key] = {"id": key, "status": "queued", "message": "Waiting to start analysis"}
            executor.submit(execute_job, key, arguments)
        return dict(jobs[key])
