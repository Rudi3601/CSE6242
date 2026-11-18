from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
import h3
import pandas as pd

from backend import dashboard, main


class DashboardTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)
        dashboard.records_for_year.cache_clear()

    def tearDown(self):
        self.client.close()
        dashboard.records_for_year.cache_clear()

    def test_temporal_categories_use_relative_ranks_and_prior_membership(self):
        self.assertEqual(dashboard.temporal_label(5, None, 100, 100, True), "new")
        self.assertEqual(dashboard.temporal_label(None, 5, 100, 100, True), "diminishing")
        self.assertEqual(dashboard.temporal_label(5, 30, 100, 100, True), "intensifying")
        self.assertEqual(dashboard.temporal_label(30, 5, 100, 100, True), "diminishing")
        self.assertEqual(dashboard.temporal_label(5, 10, 100, 100, True), "persistent")
        self.assertEqual(dashboard.temporal_label(5, None, 100, 0, False), "unavailable")
        self.assertEqual(dashboard.temporal_label(None, None, 100, 100, True), "not_flagged")

    def test_analysis_agreement_and_previous_window_are_computed_from_shared_cells(self):
        cells = sorted(h3.grid_disk(h3.latlng_to_cell(33.75, -84.39, 7), 4))[:40]
        def frame(first):
            order = first + [cell for cell in cells if cell not in first]
            return pd.DataFrame({"h3": order, "score": list(range(40, 0, -1)), "rank": list(range(1, 41))})
        current = {"grid": frame(cells[:2]), "kde": frame(cells[1:3]), "hdbscan": frame([cells[1], cells[3]])}
        previous = {"grid": frame(cells[:2]), "kde": frame(cells[:2]), "hdbscan": frame(cells[:2])}
        with patch.object(dashboard, "window_scores", side_effect=[current, previous]) as scorer:
            result = dashboard.build_analysis("2018-2020", "kde", 7, 5, 20, 0, 5)
        self.assertEqual(result["counts"], {"grid": 2, "kde": 2, "hdbscan": 2})
        self.assertEqual(result["test_year"], 2021)
        self.assertEqual(scorer.call_args_list[1].args[0], "2017-2019")
        self.assertAlmostEqual(result["comparison"][0]["jaccard"], 1 / 3)
        by_id = {cell["h3"]: cell for cell in result["cells"]}
        self.assertEqual(by_id[cells[1]]["agreement"], 3)
        self.assertEqual(by_id[cells[2]]["temporal"], "new")
        self.assertEqual(by_id[cells[0]]["temporal"], "diminishing")

    def test_first_window_does_not_compare_with_a_future_or_missing_window(self):
        empty = pd.DataFrame(columns=["h3", "score", "rank"])
        with patch.object(dashboard, "window_scores", return_value={method: empty for method in ("grid", "kde", "hdbscan")}) as scorer:
            result = dashboard.build_analysis("2015-2017", "grid", 7, 5, 20, 0, 5)
        self.assertEqual(scorer.call_count, 1)
        self.assertIsNone(result["previous_window"])
        self.assertEqual(result["cells"], [])
        self.assertIsNone(result["comparison"][0]["jaccard"])

    def test_records_exclude_duplicates_invalid_coordinates_and_ineligible_crashes(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "records.csv.gz"
            good = {"CRASH_ID": "2021_1", "FATALS": 2, "LATITUDE_CLEAN": 33.75, "LONGITUDE_CLEAN": -84.39, "HOTSPOT_ELIGIBLE": True, "MONTH": 7, "HOUR_CLEAN": 22, "STATENAME": "Georgia"}
            pd.DataFrame([good, good, {**good, "CRASH_ID": "bad", "LATITUDE_CLEAN": 99}, {**good, "CRASH_ID": "excluded", "HOTSPOT_ELIGIBLE": False}]).to_csv(path, index=False)
            with patch.object(dashboard, "data_path", return_value=path):
                rows = dashboard.records_for_year(2021)
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0][:7], [-84.39, 33.75, 2, 2021, 7, 22, "Georgia"])
            self.assertEqual(rows[0][7], "Unknown")

    def test_window_records_include_training_and_held_out_year_only(self):
        with patch.object(dashboard, "records_for_year", side_effect=lambda year: [[year]]) as loader:
            response = self.client.get("/api/crashes/records?window=2018-2020")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([call.args[0] for call in loader.call_args_list], [2018, 2019, 2020, 2021])

    def test_invalid_analysis_parameters_are_rejected(self):
        for params in [{"fraction": 3}, {"resolution": 10}, {"bandwidth": 0}, {"min_cluster": 2}, {"epsilon": -1}, {"method": "unknown"}]:
            with self.subTest(params=params):
                response = self.client.get("/api/analysis", params={"window": "2018-2020", **params})
                self.assertEqual(response.status_code, 422)
        self.assertEqual(self.client.get("/api/crashes/records?window=2021-2024").status_code, 422)

    def test_analysis_jobs_reuse_identical_requests_and_allow_failed_retries(self):
        with patch.dict(dashboard.jobs, {}, clear=True), patch.object(dashboard.executor, "submit") as submit:
            first = self.client.get("/api/analysis?window=2018-2020&fraction=5").json()
            second = self.client.get("/api/analysis?window=2018-2020&fraction=5").json()
            self.assertEqual(first["id"], second["id"])
            self.assertEqual(submit.call_count, 1)
            dashboard.jobs[first["id"]]["status"] = "failed"
            retry = self.client.get("/api/analysis?window=2018-2020&fraction=5&retry_failed=true").json()
            self.assertEqual(retry["status"], "queued")
            self.assertEqual(submit.call_count, 2)


if __name__ == "__main__":
    unittest.main()
