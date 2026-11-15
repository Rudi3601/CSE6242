import { useEffect, useRef } from 'react'
import { Map as MapLibreMap, NavigationControl, ScaleControl, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import {
  BASEMAP_STYLE,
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

export default function MapView({ regionView, showRoads, hotspotMethod, onMapError }) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const showRoadsRef = useRef(showRoads)
  showRoadsRef.current = showRoads
  // Read on load, so a method picked before the map finishes loading is still used.
  const hotspotMethodRef = useRef(hotspotMethod)
  hotspotMethodRef.current = hotspotMethod

  useEffect(() => {
    const map = new MapLibreMap({
      container: containerRef.current,
      style: BASEMAP_STYLE,
      bounds: REGIONS[0].bounds,
      fitBoundsOptions: FIT_OPTIONS,
    })
    map.addControl(new NavigationControl(), 'top-right')
    map.addControl(new ScaleControl({ unit: 'imperial' }), 'bottom-left')
    map.on('load', () => {
      // Keep place names and route shields above the road lines.
      const beforeLayerId = firstSymbolLayerId(map)
      map.addSource(OVERVIEW_ROAD_SOURCE_ID, OVERVIEW_ROAD_SOURCE)
      map.addLayer(OVERVIEW_ROAD_LAYER, beforeLayerId)
      map.addLayer(ROAD_LAYER, beforeLayerId)
      setRoadVisibility(map, showRoadsRef.current)
      mapRef.current = map

      //Code for hotspots
      map.addSource(HOTSPOT_SOURCE_ID, {
        type: 'geojson',
        data: hotspotUrl(hotspotMethodRef.current),
    })
    map.addLayer({
        id:'hotspots',
        type:'fill',
        source:HOTSPOT_SOURCE_ID,
        paint:{
            'fill-color' : ['interpolate',  ['linear'], ['get', 'rank'], 
            1, '#D63F38', 
            100, '#CC5F21',
            3700, '#F1C21B',],
            'fill-opacity': 0.6
        }
    }, OVERVIEW_ROAD_LAYER.id)

        })
    map.on('error', (event) => onMapError(event.error?.message ?? 'Map failed to load'))

    return () => {
      mapRef.current = null
      map.remove()
    }
  }, [onMapError])

  useEffect(() => {
    const map = mapRef.current
    if (map?.getLayer(ROAD_LAYER_ID)) setRoadVisibility(map, showRoads)
  }, [showRoads])

  useEffect(() => {
    mapRef.current?.getSource(HOTSPOT_SOURCE_ID)?.setData(hotspotUrl(hotspotMethod))
  }, [hotspotMethod])

  useEffect(() => {
    const region = REGIONS.find(({ id }) => id === regionView.id)
    if (region) mapRef.current?.fitBounds(region.bounds, FIT_OPTIONS)
  }, [regionView])

  return <div ref={containerRef} className="map" />
}
