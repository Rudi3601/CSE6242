import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pandas as pd
from fastapi.testclient import TestClient

from backend import main


class BackendTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.data = Path(self.directory.name)
        self.patch = patch.object(main, "DATA_DIRECTORY", self.data)
        self.patch.start()
        main.load_data.cache_clear()
        main.load_points.cache_clear()
        main.load_hotspot_cells.cache_clear()
        self.client = TestClient(main.app)

    def tearDown(self):
        self.client.close()
        self.patch.stop()
        main.load_data.cache_clear()
        main.load_points.cache_clear()
        main.load_hotspot_cells.cache_clear()
        self.directory.cleanup()

    def write_crashes(self, rows):
        pd.DataFrame(rows, columns=["CRASH_ID", "FATALS", "HOTSPOT_ELIGIBLE"]).to_csv(
            self.data / "accident - 2015_cleaned.csv.gz", index=False
        )

    def write_hotspots(self, method="grid", window="2015-2017", suffix=".csv", rows=None):
        path = self.data / "hotspots" / method / f"{window}{suffix}"
        path.parent.mkdir(parents=True, exist_ok=True)
        if rows is None:
            rows = [
                {"h3": "8928308280bffff", "score": 0.1, "rank": 2, "is_hotspot": False},
                {"h3": "89283082803ffff", "score": 0.8, "rank": 1, "is_hotspot": True},
            ]
        pd.DataFrame(rows, columns=["h3", "score", "rank", "is_hotspot"]).to_csv(path, index=False)
        return path

    def test_summary_counts_unique_crashes_including_ineligible_coordinates(self):
        self.write_crashes([
            ["2015_010001", 2, True],
            ["2015_010001", 2, True],
            ["2015_010002", 1, False],
        ])
        response = self.client.get("/api/crashes/summary", params={"year": 2015})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"year": 2015, "crashes": 2, "fatalities": 3})

    def test_summary_distinguishes_empty_data_from_unknown_fatalities(self):
        self.write_crashes([])
        self.assertEqual(self.client.get("/api/crashes/summary?year=2015").json()["fatalities"], 0)
        main.load_data.cache_clear()
        self.write_crashes([["2015_010001", None, True]])
        self.assertIsNone(self.client.get("/api/crashes/summary?year=2015").json()["fatalities"])

    def test_missing_annual_file_is_not_cached(self):
        self.assertEqual(self.client.get("/api/crashes/summary?year=2015").status_code, 404)
        self.write_crashes([["2015_010001", 1, True]])
        self.assertEqual(self.client.get("/api/crashes/summary?year=2015").status_code, 200)

    def test_points_keep_unique_eligible_crashes_with_coordinates(self):
        pd.DataFrame(
            [
                ["2015_010001", 2, 33.7, -84.4, True],
                ["2015_010001", 2, 33.7, -84.4, True],
                ["2015_010002", 1, 33.8, -84.3, False],
                ["2015_010003", 1, None, None, True],
            ],
            columns=["CRASH_ID", "FATALS", "LATITUDE_CLEAN", "LONGITUDE_CLEAN", "HOTSPOT_ELIGIBLE"],
        ).to_csv(self.data / "accident - 2015_cleaned.csv.gz", index=False)
        response = self.client.get("/api/crashes/points", params={"year": 2015})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"year": 2015, "points": [[-84.4, 33.7, 2]]})
        self.assertEqual(self.client.get("/api/crashes/points?year=2016").status_code, 404)

    def test_method_window_selection_and_test_year(self):
        for method in main.Method:
            with self.subTest(method=method):
                self.write_hotspots(method.value, "2021-2023")
                response = self.client.get(
                    "/api/hotspots", params={"method": method.value, "window": "2021-2023"}
                )
                self.assertEqual(response.status_code, 200)
                result = response.json()
                self.assertEqual(result["method"], method.value)
                self.assertEqual(result["window"], "2021-2023")
                self.assertEqual(result["test_year"], 2024)
                self.assertEqual([cell["rank"] for cell in result["cells"]], [1, 2])
                self.assertEqual([cell["is_hotspot"] for cell in result["cells"]], [True, False])

    def test_gzipped_hotspot_output(self):
        self.write_hotspots(suffix=".csv.gz")
        response = self.client.get("/api/hotspots?method=grid&window=2015-2017")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()["cells"]), 2)

    def test_missing_hotspot_output_is_distinct_from_empty_result(self):
        url = "/api/hotspots?method=grid&window=2015-2017"
        self.assertEqual(self.client.get(url).status_code, 404)
        self.write_hotspots(rows=[])
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["cells"], [])

    def test_updated_hotspot_output_is_reloaded(self):
        self.write_hotspots()
        url = "/api/hotspots?method=grid&window=2015-2017"
        self.assertEqual(len(self.client.get(url).json()["cells"]), 2)
        self.write_hotspots(rows=[])
        self.assertEqual(self.client.get(url).json()["cells"], [])

    def test_invalid_hotspot_outputs_return_server_error(self):
        cases = [
            [{"h3": "89283082803ffff", "score": float("inf"), "rank": 1, "is_hotspot": True}],
            [{"h3": "89283082803ffff", "score": 1, "rank": 0, "is_hotspot": True}],
            [{"h3": "89283082803ffff", "score": 1, "rank": 1, "is_hotspot": "invalid"}],
            [{"h3": "89283082803ffff", "score": 1, "rank": 1, "is_hotspot": True}] * 2,
        ]
        for rows in cases:
            with self.subTest(rows=rows):
                self.write_hotspots(rows=rows)
                response = self.client.get("/api/hotspots?method=grid&window=2015-2017")
                self.assertEqual(response.status_code, 500)

    def test_request_validation(self):
        for year in (2014, 2025, "invalid"):
            self.assertEqual(self.client.get(f"/api/crashes/summary?year={year}").status_code, 422)
        self.assertEqual(self.client.get("/api/hotspots?method=unknown&window=2015-2017").status_code, 422)
        self.assertEqual(self.client.get("/api/hotspots?method=grid&window=2015-2018").status_code, 404)
        with self.assertRaises(ValueError):
            main.load_data(2014)


if __name__ == "__main__":
    unittest.main()
