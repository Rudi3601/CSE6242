import os 
from pathlib import Path
import h3
import numpy as np
import pandas as pd

YEARS = list(range(2015, 2025))
DATA_DIRECTORY = Path(os.environ.get("DATA_D", "data"))
# Each method is fit on three years and tested on the following year.
WINDOWS = [f"{year}-{year + 2}" for year in YEARS[:-3]]

OUTPUT_DIRECTORY = DATA_DIRECTORY / "hotspots"

h3.set_h3_resolution(7) 
HOTSPOT_THRESHOLD = 0.05

def accident_path(year: int) -> Path:
    return DATA_DIRECTORY / f"accident - {year}_cleaned.csv.gz"

#Need code to define hotspots and push them into files in the OUTPUT_directory. Use h3