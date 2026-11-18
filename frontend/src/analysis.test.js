import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cellToLatLng, latLngToCell } from 'h3-js'
import { cellsForMode, EMPTY_FILTERS, hotspotCollection, insideBounds, matchesFilters } from './analysis.js'

const a = latLngToCell(33.75, -84.39, 7)
const b = latLngToCell(34.05, -118.25, 7)
const cells = [
  { h3: a, ranks: { grid: 1, kde: 2, hdbscan: 1 }, agreement: 3, previous_rank: 1, temporal: 'persistent' },
  { h3: b, ranks: { grid: null, kde: 1, hdbscan: null }, agreement: 1, previous_rank: null, temporal: 'new' },
]

test('viewport checks handle longitudes across the date line', () => {
  assert.equal(insideBounds([-170, 60], [160, 50, 200, 70]), true)
  assert.equal(insideBounds([-120, 60], [160, 50, 200, 70]), false)
  assert.equal(insideBounds([-84, 90], [-130, 20, -60, 60]), false)
})

test('crash filters combine dimensions while chart facets omit their own dimension', () => {
  const row = [-84.39, 33.75, 1, 2021, 7, 22, 'Georgia', 'Urban', 'Clear', 'Dark', 'Angle']
  const filters = { ...EMPTY_FILTERS, state: 'Georgia', months: [8], hour: 22 }
  assert.equal(matchesFilters(row, filters), false)
  assert.equal(matchesFilters(row, filters, 'month'), true)
  assert.equal(matchesFilters(row, { ...filters, state: 'Alaska' }, 'month'), false)
  assert.equal(matchesFilters(row, { ...EMPTY_FILTERS, year: '2020' }), false)
  assert.equal(matchesFilters(row, { ...EMPTY_FILTERS, year: '2021' }), true)
  assert.equal(matchesFilters(row, { ...EMPTY_FILTERS, weather: 'Rain' }, 'weather'), true)
})

test('in-view rank rescales hotspots without changing their national rank', () => {
  const collection = hotspotCollection(cells, { mode: 'hotspots', method: 'kde', encoding: 'color', rankScope: 'visible', bounds: [-85, 33, -83, 35], selected: a })
  const feature = collection.features.find((f) => f.properties.h3 === a)
  assert.equal(feature.properties.local_rank, 1)
  assert.equal(feature.properties.national_rank, 2)
  assert.equal(feature.properties.selected, true)
  assert.deepEqual(feature.geometry.coordinates[0][0], feature.geometry.coordinates[0].at(-1))
})

test('size encoding changes display geometry while retaining the full cell identity', () => {
  const options = { mode: 'hotspots', method: 'kde', rankScope: 'national', bounds: null, selected: null }
  const full = hotspotCollection(cells, { ...options, encoding: 'color' }).features[0]
  const small = hotspotCollection(cells, { ...options, encoding: 'size' }).features[0]
  const [lat, lng] = cellToLatLng(a)
  const distance = (feature) => Math.hypot(feature.geometry.coordinates[0][0][0] - lng, feature.geometry.coordinates[0][0][1] - lat)
  assert.ok(distance(small) < distance(full))
  assert.equal(small.properties.h3, a)
  assert.equal(cellsForMode(cells, 'hotspots', 'grid').length, 1)
  assert.equal(cellsForMode(cells, 'agreement', 'grid').length, 2)
})

test('worker links filters, cell selection, coverage, and time charts using held-out records', async () => {
  let result
  globalThis.self = { postMessage: (data) => { result = data } }
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ rows: [
    [-84.39, 33.75, 1, 2020, 1, 12, 'Georgia', 'Urban', 'Clear', 'Daylight', 'Angle'],
    [-84.39, 33.75, 2, 2021, 7, 22, 'Georgia', 'Urban', 'Clear', 'Dark', 'Angle'],
    [-118.25, 34.05, 1, 2021, 8, 12, 'California', 'Urban', 'Rain', 'Daylight', 'Angle'],
  ] }) })
  await import('./analytics.worker.js')
  const request = { id: 1, analysisKey: 'test', window: '2018-2020', resolution: 7, filters: { ...EMPTY_FILTERS }, crashSet: 'test', cells, method: 'grid', bounds: [-130, 20, -60, 60], selected: null }
  await self.onmessage({ data: request })
  assert.equal(result.total, 2)
  assert.equal(result.fatalities, 3)
  assert.equal(result.hitRate, 0.5)
  assert.equal(result.points.features.length, 2)
  assert.equal(result.monthly[6], 1)
  assert.equal(result.annual.find(([year]) => year === 2020)[1], 1)
  const pointsKey = result.pointsKey
  await self.onmessage({ data: { ...request, id: 2, pointsKey, selected: a } })
  assert.equal(result.chartTotal, 1)
  assert.equal(result.total, 2)
  assert.equal(result.monthly[7], 0)
  assert.equal(result.points, undefined)
  await self.onmessage({ data: { ...request, id: 3 } })
  assert.equal(result.points.features.length, 2)
  await self.onmessage({ data: { ...request, id: 4, filters: { ...EMPTY_FILTERS, months: [7] } } })
  assert.equal(result.total, 1)
  assert.equal(result.hitRate, 1)
  assert.equal(result.monthly[7], 1)
  assert.equal(result.points.features.length, 1)
})
