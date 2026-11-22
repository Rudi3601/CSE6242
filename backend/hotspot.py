"""Precompute comparable H3 hotspot scores from three-year FARS windows.

Run from the repository root with ``python -m backend.hotspot``.
Only training-year crashes are read; the following year stays held out.
"""

import argparse
from dataclasses import asdict, dataclass
from functools import lru_cache
from importlib.metadata import version
import json
import logging
import math
import os
from pathlib import Path
import tempfile
from time import perf_counter

import h3
import numpy as np
import pandas as pd
from hdbscan import HDBSCAN
from pyproj import Transformer
from sklearn.neighbors import KernelDensity

YEARS = list(range(2015, 2025))
DATA_DIRECTORY = Path(os.environ.get("DATA_D", Path(__file__).parent / "data"))
WINDOWS = [f"{year}-{year + 2}" for year in YEARS[:-3]]
OUTPUT_DIRECTORY = DATA_DIRECTORY / "hotspots"
METHODS = ("grid", "kde", "hdbscan")
H3_RESOLUTION = 7
HOTSPOT_THRESHOLD = 0.05
PROJECTED_CRS = "EPSG:2163"  # US National Atlas Equal Area, in metres.
PROJECT = Transformer.from_crs("EPSG:4326", PROJECTED_CRS, always_xy=True)
LOGGER = logging.getLogger(__name__)


@dataclass(frozen=True)
class HotspotConfig:
    resolution: int = H3_RESOLUTION
    hotspot_fraction: float = HOTSPOT_THRESHOLD
    bandwidth_km: float = 5.0
    min_cluster_size: int = 20
    min_samples: int = 5
    cluster_selection_epsilon_km: float = 0.0

    def __post_init__(self):
        if not 0 <= self.resolution <= 15:
            raise ValueError("H3 resolution must be between 0 and 15")
        if not 0 < self.hotspot_fraction <= 1:
            raise ValueError("Hotspot fraction must be greater than 0 and at most 1")
        if not math.isfinite(self.bandwidth_km) or self.bandwidth_km <= 0:
            raise ValueError("KDE bandwidth must be finite and positive")
        if self.min_cluster_size < 2 or self.min_samples < 1:
            raise ValueError("min_cluster_size must be at least 2 and min_samples at least 1")
        if not math.isfinite(self.cluster_selection_epsilon_km) or self.cluster_selection_epsilon_km < 0:
            raise ValueError("Cluster selection epsilon must be finite and nonnegative")


def accident_path(year: int, data_directory: Path = DATA_DIRECTORY) -> Path:
    path = data_directory / f"accident - {year}_cleaned.csv.gz"
    fallback = Path(__file__).resolve().parent.parent / path.name
    return fallback if not path.exists() and data_directory == Path(__file__).parent / "data" and "DATA_D" not in os.environ else path


@lru_cache(maxsize=3)
def load_crashes(year: int, data_directory: Path, resolution: int) -> pd.DataFrame:
    """Load, validate, index, and project each year's eligible crashes once."""
    columns = {
        "CRASH_ID", "YEAR", "LATITUDE_CLEAN", "LONGITUDE_CLEAN",
        "COORDINATES_VALID", "HOTSPOT_ELIGIBLE",
    }
    path = accident_path(year, data_directory)
    data = pd.read_csv(
        path, encoding="latin-1", usecols=lambda column: column in columns,
        dtype={"CRASH_ID": "string"},
    )
    missing = columns - set(data.columns)
    if missing:
        raise ValueError(f"{path.name} is missing columns: {', '.join(sorted(missing))}")
    if not pd.to_numeric(data["YEAR"], errors="coerce").eq(year).all():
        raise ValueError(f"{path.name} contains missing or inconsistent YEAR values")

    original_count = len(data)
    data = data.dropna(subset=["CRASH_ID"]).drop_duplicates(subset="CRASH_ID").copy()
    latitude = pd.to_numeric(data["LATITUDE_CLEAN"], errors="coerce")
    longitude = pd.to_numeric(data["LONGITUDE_CLEAN"], errors="coerce")
    valid = (
        latitude.between(-90, 90) & longitude.between(-180, 180)
        & data["CRASH_ID"].str.strip().ne("")
    )
    for column in ("COORDINATES_VALID", "HOTSPOT_ELIGIBLE"):
        valid &= data[column].astype(str).str.strip().str.lower().isin(("true", "1"))
    latitude = latitude[valid].to_numpy(dtype=float)
    longitude = longitude[valid].to_numpy(dtype=float)
    x, y = PROJECT.transform(longitude, latitude)
    result = pd.DataFrame({
        "CRASH_ID": data.loc[valid, "CRASH_ID"].to_numpy(),
        "h3": [h3.latlng_to_cell(lat, lon, resolution) for lat, lon in zip(latitude, longitude)],
        "x": x,
        "y": y,
    })
    if not np.isfinite(result[["x", "y"]].to_numpy()).all():
        raise ValueError(f"{path.name} contains coordinates outside the projection domain")
    LOGGER.info("%s: retained %s of %s crashes", year, len(result), original_count)
    return result


def rank_cells(cells: np.ndarray, scores: np.ndarray, fraction: float) -> pd.DataFrame:
    """Rank deterministically; noise-only cells can never become hotspots."""
    if not np.isfinite(scores).all() or (scores < 0).any():
        raise ValueError("Hotspot scores must be finite and nonnegative")
    order = np.lexsort((cells, -scores))
    count = min(math.ceil(len(cells) * fraction), int(np.count_nonzero(scores > 0)))
    return pd.DataFrame({
        "h3": cells[order],
        "score": scores[order],
        "rank": np.arange(1, len(cells) + 1),
        "is_hotspot": np.arange(len(cells)) < count,
    })


def compute_hotspots(
    crashes: pd.DataFrame, config: HotspotConfig, methods: tuple[str, ...] = METHODS,
) -> dict[str, pd.DataFrame]:
    """Score the same training-occupied cells for every requested method."""
    unknown = set(methods) - set(METHODS)
    if unknown:
        raise ValueError(f"Unknown methods: {', '.join(sorted(unknown))}")
    cells, inverse = np.unique(crashes["h3"].to_numpy(dtype=str), return_inverse=True)
    xy = np.ascontiguousarray(crashes[["x", "y"]].to_numpy(dtype=float))
    results = {}
    for method in methods:
        started = perf_counter()
        scores = np.zeros(len(cells), dtype=float)
        if len(crashes) and method == "grid":
            scores = np.bincount(inverse, minlength=len(cells)).astype(float)
        elif len(crashes) and method == "kde":
            centers = np.array([h3.cell_to_latlng(cell) for cell in cells])
            x, y = PROJECT.transform(centers[:, 1], centers[:, 0])
            model = KernelDensity(
                bandwidth=config.bandwidth_km * 1000, kernel="gaussian",
                algorithm="kd_tree", rtol=1e-4,
            ).fit(xy)
            # Convert probability per m² to estimated crash count per km².
            scores = np.exp(model.score_samples(np.column_stack((x, y)))) * len(xy) * 1e6
        elif method == "hdbscan" and len(crashes) >= max(config.min_cluster_size, config.min_samples + 1):
            model = HDBSCAN(
                min_cluster_size=config.min_cluster_size,
                min_samples=config.min_samples,
                cluster_selection_epsilon=config.cluster_selection_epsilon_km * 1000,
                metric="euclidean", algorithm="boruvka_kdtree",
                approx_min_span_tree=False, core_dist_n_jobs=1,
            ).fit(xy)
            # Aggregate membership strength, assigning zero weight to noise.
            weights = np.where(model.labels_ >= 0, model.probabilities_, 0.0)
            scores = np.bincount(inverse, weights=weights, minlength=len(cells))
        results[method] = rank_cells(cells, scores, config.hotspot_fraction)
        LOGGER.info("%s: %s cells scored in %.2fs", method, len(cells), perf_counter() - started)
    return results


def write_output(data: pd.DataFrame, path: Path) -> None:
    """Replace each CSV atomically so API requests never see a partial file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, suffix=".tmp", delete=False) as file:
        temporary = Path(file.name)
        try:
            data.to_csv(file, index=False)
        except BaseException:
            temporary.unlink(missing_ok=True)
            raise
    try:
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def precompute(
    data_directory: Path = DATA_DIRECTORY,
    output_directory: Path | None = None,
    windows: tuple[str, ...] = tuple(WINDOWS),
    methods: tuple[str, ...] = METHODS,
    config: HotspotConfig = HotspotConfig(),
) -> list[Path]:
    """Generate method/window files without reading any held-out test year."""
    unknown_windows = set(windows) - set(WINDOWS)
    if unknown_windows:
        raise ValueError(f"Unknown windows: {', '.join(sorted(unknown_windows))}")
    if set(methods) - set(METHODS):
        raise ValueError("Methods must be grid, kde, or hdbscan")
    output_directory = output_directory if output_directory is not None else data_directory / "hotspots"
    written = []
    # Sliding windows reuse the previous two years and retain at most three frames.
    load_crashes.cache_clear()
    try:
        for window in sorted(set(windows)):
            start, end = map(int, window.split("-"))
            training = pd.concat([
                load_crashes(year, data_directory, config.resolution)
                for year in range(start, end + 1)
            ], ignore_index=True).drop_duplicates(subset="CRASH_ID")
            LOGGER.info("Window %s: %s training crashes; test year %s", window, len(training), end + 1)
            for method, result in compute_hotspots(training, config, methods).items():
                path = output_directory / method / f"{window}.csv"
                write_output(result, path)
                metadata = {
                    "method": method, "window": window, "test_year": end + 1,
                    "training_crashes": len(training), "candidate_cells": len(result),
                    "hotspot_cells": int(result["is_hotspot"].sum()),
                    "projected_crs": PROJECTED_CRS, "parameters": asdict(config),
                    "versions": {name: version(name) for name in ("h3", "hdbscan", "scikit-learn", "pyproj", "numpy", "pandas")},
                }
                path.with_suffix(".json").write_text(json.dumps(metadata, indent=2) + "\n")
                written.append(path)
                LOGGER.info("Wrote %s", path)
    finally:
        load_crashes.cache_clear()
    return written


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-directory", type=Path, default=DATA_DIRECTORY)
    parser.add_argument("--output-directory", type=Path)
    parser.add_argument("--windows", nargs="+", choices=WINDOWS, default=WINDOWS)
    parser.add_argument("--methods", nargs="+", choices=METHODS, default=METHODS)
    parser.add_argument("--resolution", type=int, default=H3_RESOLUTION)
    parser.add_argument("--hotspot-fraction", type=float, default=HOTSPOT_THRESHOLD)
    parser.add_argument("--bandwidth-km", type=float, default=5.0)
    parser.add_argument("--min-cluster-size", type=int, default=20)
    parser.add_argument("--min-samples", type=int, default=5)
    parser.add_argument("--cluster-selection-epsilon-km", type=float, default=0.0)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    try:
        config = HotspotConfig(
            resolution=args.resolution, hotspot_fraction=args.hotspot_fraction,
            bandwidth_km=args.bandwidth_km, min_cluster_size=args.min_cluster_size,
            min_samples=args.min_samples,
            cluster_selection_epsilon_km=args.cluster_selection_epsilon_km,
        )
        precompute(args.data_directory, args.output_directory, tuple(args.windows), tuple(args.methods), config)
    except (ValueError, OSError) as exc:
        parser.exit(1, f"Hotspot generation failed: {exc}\n")


if __name__ == "__main__":
    main()
