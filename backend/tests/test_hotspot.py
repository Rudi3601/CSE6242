import json
import math
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
import h3
import numpy as np
import pandas as pd

from backend import hotspot, main


class HotspotTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.data = Path(self.directory.name)
        hotspot.load_crashes.cache_clear()

    def tearDown(self):
        hotspot.load_crashes.cache_clear()
        main.load_hotspot_cells.cache_clear()
        self.directory.cleanup()

    def write_year(self, year, rows=None):
        if rows is None:
            rng = np.random.default_rng(year)
            rows = []
            for latitude, longitude in ((37.7749, -122.4194), (34.0522, -118.2437)):
                for offset in rng.normal(0, 0.001, size=(12, 2)):
                    rows.append({
                        "CRASH_ID": f"{year}_{len(rows)}", "YEAR": year,
                        "LATITUDE_CLEAN": latitude + offset[0],
                        "LONGITUDE_CLEAN": longitude + offset[1],
                        "COORDINATES_VALID": True, "HOTSPOT_ELIGIBLE": True,
                    })
        pd.DataFrame(rows).to_csv(hotspot.accident_path(year, self.data), index=False)

    def test_cleaning_excludes_invalid_coordinates_flags_and_duplicates(self):
        row = {
            "CRASH_ID": "2015_good", "YEAR": 2015,
            "LATITUDE_CLEAN": 37.7749, "LONGITUDE_CLEAN": -122.4194,
            "COORDINATES_VALID": True, "HOTSPOT_ELIGIBLE": True,
        }
        self.write_year(2015, [
            row, row.copy(),
            {**row, "CRASH_ID": "bad_latitude", "LATITUDE_CLEAN": 91},
            {**row, "CRASH_ID": "bad_longitude", "LONGITUDE_CLEAN": float("inf")},
            {**row, "CRASH_ID": "ineligible", "HOTSPOT_ELIGIBLE": False},
            {**row, "CRASH_ID": "invalid", "COORDINATES_VALID": False},
            {**row, "CRASH_ID": None},
        ])
        crashes = hotspot.load_crashes(2015, self.data, 7)
        self.assertEqual(crashes["CRASH_ID"].tolist(), ["2015_good"])
        self.assertEqual(crashes.iloc[0]["h3"], h3.latlng_to_cell(37.7749, -122.4194, 7))
        self.assertTrue(np.isfinite(crashes[["x", "y"]]).all().all())

    def test_inconsistent_year_cannot_enter_training(self):
        self.write_year(2015, [{
            "CRASH_ID": "future", "YEAR": 2018, "LATITUDE_CLEAN": 37.7,
            "LONGITUDE_CLEAN": -122.4, "COORDINATES_VALID": True, "HOTSPOT_ELIGIBLE": True,
        }])
        with self.assertRaisesRegex(ValueError, "YEAR"):
            hotspot.load_crashes(2015, self.data, 7)

    def test_all_methods_export_shared_cells_without_reading_test_year(self):
        for year in (2015, 2016, 2017):
            self.write_year(year)
        # No 2018 file is supplied: it must remain held out.
        config = hotspot.HotspotConfig(min_cluster_size=5, min_samples=2)
        paths = hotspot.precompute(self.data, windows=("2015-2017",), config=config)
        self.assertEqual(len(paths), 3)
        outputs = {path.parent.name: pd.read_csv(path) for path in paths}
        support = set(outputs["grid"]["h3"])
        self.assertEqual(outputs["grid"]["score"].sum(), 72)
        self.assertGreater(outputs["hdbscan"]["score"].sum(), 0)
        self.assertLessEqual(outputs["hdbscan"]["score"].sum(), 72)
        for path in paths:
            result = outputs[path.parent.name]
            self.assertEqual(set(result["h3"]), support)
            self.assertEqual(result["rank"].tolist(), list(range(1, len(result) + 1)))
            self.assertTrue(np.isfinite(result["score"]).all())
            metadata = json.loads(path.with_suffix(".json").read_text())
            self.assertEqual(metadata["test_year"], 2018)
            self.assertEqual(metadata["training_crashes"], 72)
        with patch.object(main, "DATA_DIRECTORY", self.data), TestClient(main.app) as client:
            for method in hotspot.METHODS:
                response = client.get(f"/api/hotspots?method={method}&window=2015-2017")
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(len(response.json()["cells"]), len(support))

    def test_kde_density_has_expected_units_at_a_single_crash(self):
        cell = h3.latlng_to_cell(37.7749, -122.4194, 7)
        latitude, longitude = h3.cell_to_latlng(cell)
        x, y = hotspot.PROJECT.transform(longitude, latitude)
        crashes = pd.DataFrame({"h3": [cell], "x": [x], "y": [y]})
        result = hotspot.compute_hotspots(crashes, hotspot.HotspotConfig(bandwidth_km=5), ("kde",))
        self.assertAlmostEqual(result["kde"]["score"].iloc[0], 1 / (2 * math.pi * 5 ** 2))

    def test_ranking_breaks_ties_by_h3_and_does_not_flag_zero_scores(self):
        result = hotspot.rank_cells(np.array(["c", "b", "a"]), np.array([0.0, 2.0, 2.0]), 1.0)
        self.assertEqual(result["h3"].tolist(), ["a", "b", "c"])
        self.assertEqual(result["is_hotspot"].tolist(), [True, True, False])
        result = hotspot.rank_cells(np.array(["b", "a"]), np.array([1.0, 1.0]), 0.05)
        self.assertEqual(result.loc[result["is_hotspot"], "h3"].tolist(), ["a"])

    def test_empty_data_and_too_few_crashes_for_clustering(self):
        empty = pd.DataFrame(columns=["h3", "x", "y"])
        for output in hotspot.compute_hotspots(empty, hotspot.HotspotConfig()).values():
            self.assertTrue(output.empty)
            self.assertEqual(output.columns.tolist(), ["h3", "score", "rank", "is_hotspot"])
        one = pd.DataFrame({"h3": ["one"], "x": [0.0], "y": [0.0]})
        output = hotspot.compute_hotspots(one, hotspot.HotspotConfig(), ("hdbscan",))["hdbscan"]
        self.assertEqual(output["score"].tolist(), [0])
        self.assertFalse(output["is_hotspot"].any())

    def test_sliding_windows_read_each_year_only_once(self):
        for year in (2015, 2016, 2017, 2018):
            self.write_year(year)
        with patch.object(hotspot.pd, "read_csv", wraps=pd.read_csv) as reader:
            paths = hotspot.precompute(
                self.data, windows=("2015-2017", "2016-2018"), methods=("grid",),
            )
        self.assertEqual(len(paths), 2)
        self.assertEqual(reader.call_count, 4)

    def test_invalid_parameters(self):
        for options in (
            {"resolution": -1}, {"resolution": 16}, {"hotspot_fraction": 0},
            {"hotspot_fraction": 1.1}, {"bandwidth_km": 0}, {"bandwidth_km": float("nan")},
            {"min_cluster_size": 1}, {"min_samples": 0}, {"cluster_selection_epsilon_km": -1},
        ):
            with self.subTest(options=options), self.assertRaises(ValueError):
                hotspot.HotspotConfig(**options)


if __name__ == "__main__":
    unittest.main()
