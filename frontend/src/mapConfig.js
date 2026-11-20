export const BASEMAP_STYLE = 'https://tiles.openfreemap.org/styles/positron'

// Alaska and Hawaii are far from the default view, so each gets its own bounds.
export const REGIONS = [
  { id: 'contiguous', label: 'Contiguous US', bounds: [[-125, 24.4], [-66.9, 49.4]] },
  { id: 'alaska', label: 'Alaska', bounds: [[-170, 51.2], [-129.9, 71.5]] },
  { id: 'hawaii', label: 'Hawaii', bounds: [[-160.3, 18.9], [-154.8, 22.3]] },
]

// Each method flags the same share of cells (top 5%), so switching shows where they disagree.
export const HOTSPOT_METHODS = [
  { id: 'grid', label: 'Grid counts', description: 'Ranks cells by how many fatal crashes fall inside them.' },
  { id: 'kde', label: 'KDE', description: 'Smooths crashes over a 5 km radius, so nearby crashes raise a cell’s score.' },
  { id: 'hdbscan', label: 'HDBSCAN', description: 'Counts only crashes that belong to dense clusters, ignoring isolated ones.' },
]
export const DEFAULT_HOTSPOT_METHOD = 'kde'
export const HOTSPOT_WINDOW = '2018-2020'

// Built by scripts/build_places.py from the FARS crash files.
export const PLACES_URL = '/data/places.json'

export const hotspotUrl = (method, window = HOTSPOT_WINDOW) => `/data/hotspots/${method}/${window}.geojson`

export const HOTSPOT_ENCODINGS = [
  { id: 'color', label: 'Color', hint: 'Red cells rank highest, yellow lowest.' },
  { id: 'size', label: 'Size', hint: 'Larger hexagons rank higher; area falls linearly with rank.' },
]

export const RANK_SCOPES = [
  { id: 'visible', label: 'In view', hint: 'Ranks only the hotspots on screen, so each city has its own top cells.' },
  { id: 'national', label: 'Nationwide', hint: 'Ranks every hotspot in the US.' },
]

// t runs from 0 (top-ranked) to 1 (lowest-ranked).
export const HOTSPOT_COLOR_RAMP = ['interpolate', ['linear'], ['get', 't'], 0, '#D63F38', 0.3, '#E8822A', 1, '#F1C21B']
export const HOTSPOT_SIZE_COLOR = '#D63F38'

const [windowStart, windowEnd] = HOTSPOT_WINDOW.split('-').map(Number)
export const CRASH_SETS = [
  { id: 'off', label: 'Hidden', years: [] },
  {
    id: 'training',
    label: `Training years (${windowStart}–${windowEnd})`,
    years: Array.from({ length: windowEnd - windowStart + 1 }, (_, i) => windowStart + i),
  },
  { id: 'test', label: `Test year (${windowEnd + 1})`, years: [windowEnd + 1] },
]

export const ROAD_LAYER_ID = 'us-roads'

export const ROAD_CLASSES = [
  { id: 'motorway', label: 'Interstate / motorway', color: '#1f4e79' },
  { id: 'trunk', label: 'Trunk highway', color: '#2f6f9f' },
  { id: 'primary', label: 'Primary road', color: '#5b8db8' },
  { id: 'secondary', label: 'Secondary road', color: '#8aa9c2' },
  { id: 'tertiary', label: 'Tertiary road', color: '#a9bccb' },
  { id: 'minor', label: 'Local road', color: '#c3cfd9' },
]

const roadClassValue = (values, fallback) => [
  'match',
  ['get', 'class'],
  ...ROAD_CLASSES.flatMap((roadClass, i) => [roadClass.id, values[i]]),
  fallback,
]

const ROAD_STYLE = {
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: {
    'line-color': roadClassValue(ROAD_CLASSES.map((roadClass) => roadClass.color), '#c3cfd9'),
    'line-width': [
      'interpolate',
      ['exponential', 1.5],
      ['zoom'],
      4, roadClassValue([0.7, 0.5, 0.35, 0.25, 0.2, 0.15], 0.15),
      8, roadClassValue([1.6, 1.3, 1, 0.7, 0.5, 0.3], 0.3),
      12, roadClassValue([4, 3.2, 2.6, 2, 1.5, 1], 1),
      16, roadClassValue([12, 10, 8, 6.5, 5, 4], 4),
    ],
  },
}

// OpenFreeMap tiles have no roads below this zoom, which includes the default US view.
const TILE_ROADS_MIN_ZOOM = 4

export const OVERVIEW_ROAD_SOURCE_ID = 'us-major-roads'

export const OVERVIEW_ROAD_SOURCE = {
  type: 'geojson',
  data: '/data/us-major-roads.geojson',
  attribution: 'Natural Earth',
}

export const OVERVIEW_ROAD_LAYER = {
  id: 'us-roads-overview',
  type: 'line',
  source: OVERVIEW_ROAD_SOURCE_ID,
  maxzoom: TILE_ROADS_MIN_ZOOM,
  ...ROAD_STYLE,
}

// The basemap's own roads are too faint, so this draws the same OpenStreetMap
// road data with stronger styling. Tiles add detail as zoom increases.
export const ROAD_LAYER = {
  id: ROAD_LAYER_ID,
  type: 'line',
  source: 'openmaptiles',
  'source-layer': 'transportation',
  minzoom: TILE_ROADS_MIN_ZOOM,
  filter: ['in', ['get', 'class'], ['literal', ROAD_CLASSES.map((roadClass) => roadClass.id)]],
  ...ROAD_STYLE,
}
