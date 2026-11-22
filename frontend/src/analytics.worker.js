import { latLngToCell } from 'h3-js'
import { EMPTY_COLLECTION, insideBounds, matchesFilters, METHODS } from './analysis.js'

const datasets = new Map()
let latest = 0

async function dataset(window, resolution) {
  if (!datasets.has(window)) {
    const request = fetch(`/api/crashes/records?window=${window}`).then(async (response) => {
      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        throw new Error(error.detail || 'Could not load crash records')
      }
      const data = await response.json()
      return { rows: data.rows, indices: new Map() }
    }).catch((error) => {
      datasets.delete(window)
      throw error
    })
    datasets.set(window, request)
    if (datasets.size > 2) datasets.delete(datasets.keys().next().value)
  }
  const data = await datasets.get(window)
  if (!data.indices.has(resolution)) {
    data.indices.clear()
    data.indices.set(resolution, data.rows.map((row) => latLngToCell(row[1], row[0], resolution)))
  }
  return { rows: data.rows, indices: data.indices.get(resolution) }
}

self.onmessage = async ({ data: request }) => {
  const version = ++latest
  const { id, window, resolution, filters, crashSet, cells, method, bounds, selected } = request
  try {
    const { rows, indices } = await dataset(window, resolution)
    if (version !== latest) return
    const end = Number(window.slice(-4))
    const sets = Object.fromEntries(METHODS.map(({ id: name }) => [name, new Set(cells.filter((cell) => cell.ranks[name] !== null).map((cell) => cell.h3))]))
    const states = new Map()
    const options = { area: new Set(), weather: new Set(), light: new Set(), type: new Set() }
    const nextPointKey = JSON.stringify({ window, filters, crashSet, analysisKey: request.analysisKey })
    const updatePoints = request.pointsKey !== nextPointKey
    const points = []
    const monthly = Array(12).fill(0)
    const hourly = Array(24).fill(0)
    const annual = new Map(Array.from({ length: 4 }, (_, i) => [end - 2 + i, 0]))
    const weather = new Map()
    const hits = { grid: 0, kde: 0, hdbscan: 0 }
    const cellCounts = new Map()
    let total = 0
    let fatalities = 0
    let chartTotal = 0
    let allFiltered = 0
    let unknownHours = 0
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i]
      if (!states.has(row[6])) states.set(row[6], [row[0], row[1], row[0], row[1]])
      const extent = states.get(row[6])
      extent[0] = Math.min(extent[0], row[0])
      extent[1] = Math.min(extent[1], row[1])
      extent[2] = Math.max(extent[2], row[0])
      extent[3] = Math.max(extent[3], row[1])
      Object.entries({ area: 7, weather: 8, light: 9, type: 10 }).forEach(([name, column]) => options[name].add(row[column]))
      const inPeriod = crashSet === 'training' ? row[3] <= end : row[3] === end + 1
      const inView = insideBounds(row, bounds)
      const inSelection = selected ? indices[i] === selected : inView
      if (inSelection && matchesFilters(row, filters)) annual.set(row[3], annual.get(row[3]) + 1)
      if (!inPeriod) continue
      if (inSelection && matchesFilters(row, filters, 'month') && row[4] >= 1 && row[4] <= 12) monthly[row[4] - 1] += 1
      if (inSelection && matchesFilters(row, filters, 'hour')) {
        if (row[5] >= 0 && row[5] < 24) hourly[row[5]] += 1
        else unknownHours += 1
      }
      if (inSelection && matchesFilters(row, filters, 'weather')) weather.set(row[8], (weather.get(row[8]) || 0) + 1)
      if (!matchesFilters(row, filters)) continue
      allFiltered += 1
      if (updatePoints) points.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [row[0], row[1]] }, properties: { fatals: row[2] } })
      if (inSelection) {
        chartTotal += 1
      }
      if (!inView) continue
      total += 1
      fatalities += row[2]
      cellCounts.set(indices[i], (cellCounts.get(indices[i]) || 0) + 1)
      for (const { id: name } of METHODS) if (sets[name].has(indices[i])) hits[name] += 1
    }
    const result = {
      id, pointsKey: nextPointKey, total, fatalities, allFiltered, chartTotal, hits,
      hitRate: total ? hits[method] / total : null,
      monthly, hourly, annual: [...annual], unknownHours,
      weather: [...weather].sort((a, b) => b[1] - a[1]).slice(0, 5),
      topCells: cells.filter((cell) => cell.ranks[method] !== null && (cellCounts.has(cell.h3) || !filters.state))
        .map((cell) => ({ h3: cell.h3, rank: cell.ranks[method], crashes: cellCounts.get(cell.h3) || 0 }))
        .filter((cell) => cell.crashes > 0).sort((a, b) => a.rank - b.rank).slice(0, 8),
      states: [...states].sort(([a], [b]) => a.localeCompare(b)),
      options: Object.fromEntries(Object.entries(options).map(([name, values]) => [name, [...values].sort()])),
    }
    if (updatePoints) {
      result.points = points.length ? { type: 'FeatureCollection', features: points } : EMPTY_COLLECTION
    }
    if (version === latest) self.postMessage(result)
  } catch (error) {
    if (version === latest) self.postMessage({ id, error: error.message })
  }
}
