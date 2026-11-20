import { useEffect, useRef, useState } from 'react'
import { cellToLatLng, getResolution, latLngToCell } from 'h3-js'
import { Map as MapLibreMap, NavigationControl, Popup, ScaleControl, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { fetchCrashPoints } from '../api/client.js'
import {
  BASEMAP_STYLE,
  CRASH_SETS,
  HOTSPOT_COLOR_RAMP,
  HOTSPOT_SIZE_COLOR,
  hotspotUrl,
  OVERVIEW_ROAD_LAYER,
  OVERVIEW_ROAD_SOURCE,
  OVERVIEW_ROAD_SOURCE_ID,
  REGIONS,
  ROAD_LAYER,
  ROAD_LAYER_ID,
} from '../mapConfig.js'

// Vite does not copy MapLibre's worker file on its own, in dev or in builds.
setWorkerUrl(workerUrl)

const FIT_OPTIONS = { padding: 32 }
const HOTSPOT_SOURCE_ID = 'hotspots'
const HOTSPOT_LAYER_ID = 'hotspots'
const CRASH_SOURCE_ID = 'crashes'
const EMPTY_COLLECTION = { type: 'FeatureCollection', features: [] }
const ROAD_SOURCE_LAYERS = ['transportation', 'transportation_name']

function firstSymbolLayerId(map) {
  return map.getStyle().layers.find((layer) => layer.type === 'symbol')?.id
}

function setRoadVisibility(map, visible) {
  const visibility = visible ? 'visible' : 'none'
  map.getStyle().layers
    .filter((layer) => layer.source === OVERVIEW_ROAD_SOURCE_ID
      || ROAD_SOURCE_LAYERS.includes(layer['source-layer']))
    .forEach((layer) => map.setLayoutProperty(layer.id, 'visibility', visibility))
}

async function loadHotspotCells(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} returned ${response.status}`)
  const { features } = await response.json()
  return features
    .map(({ geometry, properties }) => {
      const [lat, lng] = cellToLatLng(properties.h3)
      return { ...properties, center: [lng, lat], ring: geometry.coordinates[0] }
    })
    .sort((a, b) => a.rank - b.rank)
}

// Cells are in national rank order, so filtering keeps them ranked. Off-screen
// cells keep their national position until the view changes.
function hotspotCollection(cells, bounds, encoding, scope) {
  const ranked = scope === 'visible' ? cells.filter(({ center }) => bounds.contains(center)) : cells
  const position = new Map(ranked.map((cell, i) => [cell, i]))
  const fraction = (index, count) => (count > 1 ? index / (count - 1) : 0)
  return {
    type: 'FeatureCollection',
    features: cells.map((cell, i) => {
      const index = position.get(cell)
      const t = index === undefined ? fraction(i, cells.length) : fraction(index, ranked.length)
      const scale = encoding === 'size' ? Math.sqrt(1 - 0.9 * t) : 1
      const [cx, cy] = cell.center
      const ring = cell.ring.map(([x, y]) => [cx + (x - cx) * scale, cy + (y - cy) * scale])
      const label = scope === 'visible' && index !== undefined
        ? `#${index + 1} of ${ranked.length} in view · #${cell.rank} nationally`
        : `#${cell.rank} of ${cells.length} nationally`
      return {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [ring] },
        properties: { t, label },
      }
    }),
  }
}

function loadCrashes(years) {
  return Promise.all(years.map(fetchCrashPoints)).then((results) => results.flatMap(({ points }) => (
    points.map(([lng, lat, fatals]) => ({ coordinates: [lng, lat], fatals }))
  )))
}

export default function MapView({
  regionView, showRoads, hotspotMethod, hotspotEncoding, rankScope, crashSet, onCrashStats, onMapError,
}) {
  const containerRef = useRef(null)
  const [map, setMap] = useState(null)
  const [hotspotCells, setHotspotCells] = useState([])
  const [crashes, setCrashes] = useState([])

  useEffect(() => {
    const instance = new MapLibreMap({
      container: containerRef.current,
      style: BASEMAP_STYLE,
      bounds: REGIONS[0].bounds,
      fitBoundsOptions: FIT_OPTIONS,
    })
    instance.addControl(new NavigationControl(), 'top-right')
    instance.addControl(new ScaleControl({ unit: 'imperial' }), 'bottom-left')
    instance.on('load', () => {
      // Keep place names and route shields above the road lines and crashes.
      const beforeLayerId = firstSymbolLayerId(instance)
      instance.addSource(OVERVIEW_ROAD_SOURCE_ID, OVERVIEW_ROAD_SOURCE)
      instance.addLayer(OVERVIEW_ROAD_LAYER, beforeLayerId)
      instance.addLayer(ROAD_LAYER, beforeLayerId)
      instance.addSource(HOTSPOT_SOURCE_ID, { type: 'geojson', data: EMPTY_COLLECTION })
      instance.addLayer({
        id: HOTSPOT_LAYER_ID,
        type: 'fill',
        source: HOTSPOT_SOURCE_ID,
        paint: { 'fill-color': HOTSPOT_COLOR_RAMP, 'fill-opacity': 0.65 },
      }, OVERVIEW_ROAD_LAYER.id)
      instance.addSource(CRASH_SOURCE_ID, { type: 'geojson', data: EMPTY_COLLECTION })
      instance.addLayer({
        id: 'crashes',
        type: 'circle',
        source: CRASH_SOURCE_ID,
        paint: {
          'circle-color': '#111',
          'circle-radius': ['interpolate', ['linear'], ['zoom'],
            4, 1, 10, ['+', 2, ['min', ['get', 'fatals'], 4]], 15, ['+', 4, ['min', ['get', 'fatals'], 4]]],
          'circle-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0.35, 10, 0.85],
          'circle-stroke-color': '#fff',
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 8, 0, 10, 1],
        },
      }, beforeLayerId)
      instance.on('click', HOTSPOT_LAYER_ID, (event) => {
        new Popup({ closeButton: false })
          .setLngLat(event.lngLat)
          .setText(event.features[0].properties.label)
          .addTo(instance)
      })
      instance.on('mouseenter', HOTSPOT_LAYER_ID, () => { instance.getCanvas().style.cursor = 'pointer' })
      instance.on('mouseleave', HOTSPOT_LAYER_ID, () => { instance.getCanvas().style.cursor = '' })
      setMap(instance)
    })
    instance.on('error', (event) => onMapError(event.error?.message ?? 'Map failed to load'))

    return () => instance.remove()
  }, [onMapError])

  useEffect(() => {
    if (map) setRoadVisibility(map, showRoads)
  }, [map, showRoads])

  useEffect(() => {
    let cancelled = false
    loadHotspotCells(hotspotUrl(hotspotMethod))
      .then((cells) => !cancelled && setHotspotCells(cells))
      .catch((error) => !cancelled && onMapError(`Could not load hotspots: ${error.message}`))
    return () => { cancelled = true }
  }, [hotspotMethod, onMapError])

  useEffect(() => {
    let cancelled = false
    const { years } = CRASH_SETS.find(({ id }) => id === crashSet)
    loadCrashes(years)
      .then((records) => !cancelled && setCrashes(records))
      .catch((error) => !cancelled && onMapError(`Could not load crashes: ${error.message}`))
    return () => { cancelled = true }
  }, [crashSet, onMapError])

  useEffect(() => {
    if (!map) return undefined
    map.setPaintProperty(HOTSPOT_LAYER_ID, 'fill-color',
      hotspotEncoding === 'size' ? HOTSPOT_SIZE_COLOR : HOTSPOT_COLOR_RAMP)
    const update = () => map.getSource(HOTSPOT_SOURCE_ID).setData(
      hotspotCollection(hotspotCells, map.getBounds(), hotspotEncoding, rankScope),
    )
    update()
    if (rankScope !== 'visible') return undefined
    map.on('moveend', update)
    return () => map.off('moveend', update)
  }, [map, hotspotCells, hotspotEncoding, rankScope])

  useEffect(() => {
    map?.getSource(CRASH_SOURCE_ID).setData({
      type: 'FeatureCollection',
      features: crashes.map(({ coordinates, fatals }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates },
        properties: { fatals },
      })),
    })
  }, [map, crashes])

  // Share of on-screen crashes that fall inside a flagged hotspot cell (the hit rate).
  useEffect(() => {
    if (!map || !crashes.length || !hotspotCells.length) {
      onCrashStats(null)
      return undefined
    }
    const resolution = getResolution(hotspotCells[0].h3)
    const flagged = new Set(hotspotCells.map(({ h3 }) => h3))
    const update = () => {
      const bounds = map.getBounds()
      let total = 0
      let inside = 0
      for (const crash of crashes) {
        if (!bounds.contains(crash.coordinates)) continue
        total += 1
        crash.cell ??= latLngToCell(crash.coordinates[1], crash.coordinates[0], resolution)
        if (flagged.has(crash.cell)) inside += 1
      }
      onCrashStats({ total, inside })
    }
    update()
    map.on('moveend', update)
    return () => map.off('moveend', update)
  }, [map, crashes, hotspotCells, onCrashStats])

  useEffect(() => {
    const bounds = regionView.bounds ?? REGIONS.find(({ id }) => id === regionView.id)?.bounds
    if (bounds) map?.fitBounds(bounds, FIT_OPTIONS)
  }, [map, regionView])

  return <div ref={containerRef} className="map" />
}
