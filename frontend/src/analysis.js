import { cellToBoundary, cellToLatLng } from 'h3-js'

export const METHODS = [
  { id: 'grid', label: 'Grid counts', short: 'Grid', description: 'A baseline that ranks cells by training crash count.' },
  { id: 'kde', label: 'Gaussian KDE', short: 'KDE', description: 'Smooths nearby crashes to estimate spatial concentration.' },
  { id: 'hdbscan', label: 'HDBSCAN', short: 'HDBSCAN', description: 'Ranks the summed membership strength of clustered crashes.' },
]
export const WINDOWS = Array.from({ length: 7 }, (_, i) => `${2015 + i}-${2017 + i}`)
export const DEFAULT_PARAMETERS = { resolution: 7, bandwidth: 5, min_cluster: 20, epsilon: 0 }
export const EMPTY_FILTERS = { year: '', state: '', area: '', weather: '', light: '', type: '', months: [], hour: null }
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const TEMPORAL = { new: '#20a58c', persistent: '#4c78a8', intensifying: '#d35445', diminishing: '#c39136', unavailable: '#8a969e' }
export const TEMPORAL_LABELS = { new: 'New', persistent: 'Persistent', intensifying: 'Intensifying', diminishing: 'Diminishing', unavailable: 'No prior window', not_flagged: 'Not flagged by this method' }
export const AGREEMENT_COLORS = { 1: '#dca24b', 2: '#658cc2', 3: '#148b82' }
export const EMPTY_COLLECTION = { type: 'FeatureCollection', features: [] }

export function insideBounds(coordinates, bounds) {
  if (!bounds) return true
  const [west, south, east, north] = bounds
  let longitude = coordinates[0]
  while (longitude < west) longitude += 360
  while (longitude > west + 360) longitude -= 360
  return longitude >= west && longitude <= east && coordinates[1] >= south && coordinates[1] <= north
}

export function matchesFilters(row, filters, omit = '') {
  return (!filters.year || row[3] === Number(filters.year))
    && (!filters.state || row[6] === filters.state)
    && (!filters.area || row[7] === filters.area)
    && (omit === 'weather' || !filters.weather || row[8] === filters.weather)
    && (!filters.light || row[9] === filters.light)
    && (!filters.type || row[10] === filters.type)
    && (omit === 'month' || !filters.months.length || filters.months.includes(row[4]))
    && (omit === 'hour' || filters.hour === null || row[5] === filters.hour)
}

export function cellsForMode(cells, mode, method) {
  if (mode === 'agreement') return cells.filter((cell) => cell.agreement > 0)
  if (mode === 'temporal') return cells.filter((cell) => cell.ranks[method] !== null || cell.previous_rank !== null)
  return cells.filter((cell) => cell.ranks[method] !== null)
}

export function hotspotCollection(cells, { mode, method, encoding, rankScope, bounds, selected }) {
  const visible = cellsForMode(cells, mode, method)
  const ranked = visible.filter((cell) => cell.ranks[method] !== null && (rankScope !== 'visible' || insideBounds(cellToLatLng(cell.h3).reverse(), bounds)))
    .sort((a, b) => a.ranks[method] - b.ranks[method])
  const ranks = new Map(ranked.map((cell, i) => [cell.h3, i + 1]))
  return {
    type: 'FeatureCollection',
    features: visible.map((cell) => {
      const center = cellToLatLng(cell.h3).reverse()
      const local = ranks.get(cell.h3)
      const t = ranked.length > 1 && local ? (local - 1) / (ranked.length - 1) : 0
      const scale = mode === 'hotspots' && encoding === 'size' ? Math.sqrt(1 - 0.85 * t) : 1
      const ring = cellToBoundary(cell.h3).map(([lat, lng]) => [center[0] + (lng - center[0]) * scale, center[1] + (lat - center[1]) * scale])
      ring.push(ring[0])
      return {
        type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] },
        properties: { h3: cell.h3, t, local_rank: local || 0, national_rank: cell.ranks[method] || 0, agreement: cell.agreement, temporal: cell.temporal, selected: cell.h3 === selected },
      }
    }),
  }
}

export function csvDownload(filename, rows) {
  const encode = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`
  const blob = new Blob([rows.map((row) => row.map(encode).join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
