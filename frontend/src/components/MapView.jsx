import { useEffect, useRef, useState } from 'react'
import { Map as MapLibreMap, NavigationControl, ScaleControl,Popup, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { AGREEMENT_COLORS, EMPTY_COLLECTION, hotspotCollection, TEMPORAL ,METHODS} from '../analysis.js'
import { BASEMAP_STYLE, OVERVIEW_ROAD_LAYER, OVERVIEW_ROAD_SOURCE, OVERVIEW_ROAD_SOURCE_ID, REGIONS, ROAD_LAYER } from '../mapConfig.js'

setWorkerUrl(workerUrl)

const ROAD_SOURCES = ['transportation', 'transportation_name']
const COLOR_RAMP = ['interpolate', ['linear'], ['get', 't'], 0, '#bd453c', 0.45, '#e39552', 1, '#efd39a']
function tooltipRow(label, value) {
    return `<div><span>${label}</span><strong>${value}</strong></div>`
  }
export default function MapView({ regionView, layers, analysis, points, mode, method, encoding, rankScope, selected, onSelect, onBoundsChange, onMapError }) {
  const container = useRef(null)
  const [map, setMap] = useState(null)
  const callbacks = useRef({ onSelect, onBoundsChange, onMapError })
  callbacks.current = { onSelect, onBoundsChange, onMapError }
  const analysisRef = useRef(analysis)
  analysisRef.current=analysis

  useEffect(() => {
    let instance
    try {
      instance = new MapLibreMap({ container: container.current, style: BASEMAP_STYLE, bounds: REGIONS[0].bounds, fitBoundsOptions: { padding: 32 }, maxZoom: 17, attributionControl: { compact: true } })
    } catch (error) {
      callbacks.current.onMapError(error.message)
      return undefined
    }
    instance.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    instance.addControl(new ScaleControl({ unit: 'imperial' }), 'bottom-left')
    const publishBounds = () => {
      const bounds = instance.getBounds()
      callbacks.current.onBoundsChange([bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()])
    }
    instance.on('load', () => {

      const symbol = instance.getStyle().layers.find((layer) => layer.type === 'symbol')?.id
      instance.addSource(OVERVIEW_ROAD_SOURCE_ID, OVERVIEW_ROAD_SOURCE)
      const tooltip = new Popup({closeOnClick: false, closeButton: false, offset: 20, className: 'map-tooltip', maxWidth: '150px'})
        
      
      function tooltip_hotspot(properties) {
        const analysis = analysisRef.current
        let cell = null
        if (analysis != null) {
          cell = analysis.cells.find((entry) => entry.h3 === properties.h3) || null
        }
        let html = ''
        for (const { id, short } of METHODS) {
          const rank = cell?.ranks[id]
          let rankText = 'Not flagged'
          if (rank) {
            rankText = '#' + rank.toLocaleString()
          }
          html += tooltipRow(short, rankText)
          
        }
        html += tooltipRow('Methods agreeing', `${properties.agreement} of 3`)
        return html

      }
      function tooltip_fatalities(properties) {
        return tooltipRow('Fatalities', properties.fatals)

      }
      function tooltip_crashes(properties) {
        return tooltipRow('Crashes in cluster', properties.point_count.toLocaleString())

      }

      function tooltipshow(layer, build) {
        instance.on('mousemove', layer, (event) => {
          console.log('hover', layer, event.features?.length)

          const feature = event.features?.[0]
          if (!feature) return
          tooltip.setLngLat(event.lngLat).setHTML(build(feature.properties)).addTo(instance)
        })
        instance.on('mouseleave', layer, () => tooltip.remove())

      }
      tooltipshow('hotspot-fill', tooltip_hotspot)
      tooltipshow('crash-points', tooltip_fatalities)
      tooltipshow('crash-clusters', tooltip_crashes)

      instance.addLayer(OVERVIEW_ROAD_LAYER, symbol)
      instance.addLayer(ROAD_LAYER, symbol)
      instance.addSource('hotspots', { type: 'geojson', data: EMPTY_COLLECTION })
      instance.addLayer({ id: 'hotspot-fill', type: 'fill', source: 'hotspots', paint: { 'fill-color': COLOR_RAMP, 'fill-opacity': 0.68 } }, OVERVIEW_ROAD_LAYER.id)
      instance.addLayer({ id: 'hotspot-outline', type: 'line', source: 'hotspots', paint: { 'line-color': '#fff', 'line-width': 0.6, 'line-opacity': 0.55 } }, OVERVIEW_ROAD_LAYER.id)
      instance.addLayer({ id: 'hotspot-selection', type: 'line', source: 'hotspots', filter: ['==', ['get', 'selected'], true], paint: { 'line-color': '#103b40', 'line-width': 3 } }, symbol)
      instance.addSource('crashes', { type: 'geojson', data: EMPTY_COLLECTION, cluster: true, clusterMaxZoom: 8, clusterRadius: 40 })
      instance.addLayer({ id: 'crash-clusters', type: 'circle', source: 'crashes', filter: ['has', 'point_count'], paint: { 'circle-color': '#225b62', 'circle-radius': ['step', ['get', 'point_count'], 13, 100, 18, 1000, 23], 'circle-opacity': 0.88, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } }, symbol)
      instance.addLayer({ id: 'crash-cluster-labels', type: 'symbol', source: 'crashes', filter: ['has', 'point_count'], layout: { 'text-field': '{point_count_abbreviated}', 'text-size': 11, 'text-font': ['Noto Sans Regular'] }, paint: { 'text-color': '#fff' } })
      instance.addLayer({ id: 'crash-points', type: 'circle', source: 'crashes', filter: ['!', ['has', 'point_count']], paint: { 'circle-color': '#183b44', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 2, 12, ['+', 2, ['min', ['get', 'fatals'], 4]]], 'circle-opacity': 0.8, 'circle-stroke-color': '#fff', 'circle-stroke-width': 0.7 } }, symbol)
      instance.addSource('density', { type: 'geojson', data: EMPTY_COLLECTION })
      instance.addLayer({ id: 'crash-density', type: 'heatmap', source: 'density', paint: { 'heatmap-weight': ['interpolate', ['linear'], ['get', 'fatals'], 0, 0.2, 5, 1], 'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 0.7, 12, 2], 'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 3, 12, 12, 30], 'heatmap-opacity': 0.6, 'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(20,139,130,0)', 0.25, '#a0cebe', 0.5, '#ebce85', 0.75, '#dc8254', 1, '#b83e35'] } }, OVERVIEW_ROAD_LAYER.id)
      instance.on('click', 'hotspot-fill', (event) => {
        const cell = event.features?.[0]?.properties.h3
        if (cell) callbacks.current.onSelect(cell)
      })
      instance.on('click', 'crash-clusters', async (event) => {
        const feature = event.features?.[0]
        if (!feature) return
        try {
          const zoom = await instance.getSource('crashes').getClusterExpansionZoom(feature.properties.cluster_id)
          instance.easeTo({ center: feature.geometry.coordinates, zoom })
        } catch (error) {
          callbacks.current.onMapError(error.message)
        }
      })
      for (const layer of ['hotspot-fill', 'crash-clusters']) {
        instance.on('mouseenter', layer, () => { instance.getCanvas().style.cursor = 'pointer' })
        instance.on('mouseleave', layer, () => { instance.getCanvas().style.cursor = '' })
      }
      instance.on('moveend', publishBounds)
      publishBounds()
      callbacks.current.onMapError(null)
      setMap(instance)
    })
    instance.on('error', (event) => callbacks.current.onMapError(event.error?.message || 'A map resource could not load'))
    const observer = new ResizeObserver(() => instance.resize())
    observer.observe(container.current)
    return () => {
      observer.disconnect()
      instance.remove()
    }
  }, [])

  useEffect(() => {
    if (!map) return undefined
    const update = () => {
      const b = map.getBounds()
      map.getSource('hotspots').setData(hotspotCollection(analysis?.cells || [], { mode, method, encoding, rankScope, bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], selected }))
    }
    const color = mode === 'agreement' ? ['match', ['get', 'agreement'], ...Object.entries(AGREEMENT_COLORS).flatMap(([key, value]) => [Number(key), value]), '#aaa'] : mode === 'temporal' ? ['match', ['get', 'temporal'], ...Object.entries(TEMPORAL).flat(), '#aaa'] : encoding === 'size' ? '#c15a44' : COLOR_RAMP
    map.setPaintProperty('hotspot-fill', 'fill-color', color)
    update()
    map.on('moveend', update)
    return () => map.off('moveend', update)
  }, [map, analysis, mode, method, encoding, rankScope, selected])

  useEffect(() => {
    if (!map) return
    map.getSource('crashes').setData(points)
    map.getSource('density').setData(layers.heatmap ? points : EMPTY_COLLECTION)
  }, [map, points, layers.heatmap])

  useEffect(() => {
    if (!map) return
    for (const layer of map.getStyle().layers) {
      if (layer.source === OVERVIEW_ROAD_SOURCE_ID || ROAD_SOURCES.includes(layer['source-layer'])) map.setLayoutProperty(layer.id, 'visibility', layers.roads ? 'visible' : 'none')
    }
    for (const id of ['hotspot-fill', 'hotspot-outline', 'hotspot-selection']) map.setLayoutProperty(id, 'visibility', layers.hotspots ? 'visible' : 'none')
    for (const id of ['crash-clusters', 'crash-cluster-labels', 'crash-points']) map.setLayoutProperty(id, 'visibility', layers.crashes ? 'visible' : 'none')
    map.setLayoutProperty('crash-density', 'visibility', layers.heatmap ? 'visible' : 'none')
  }, [map, layers])

  useEffect(() => {
    if (!map) return
    if (regionView.center) map.flyTo({ center: regionView.center, zoom: 11, essential: true })
    else {
      const bounds = regionView.bounds || REGIONS.find((region) => region.id === regionView.id)?.bounds
      if (bounds) map.fitBounds(bounds, { padding: 35, duration: 800, maxZoom: 12 })
    }
  }, [map, regionView])

  return <div ref={container} className="map" aria-busy={!map} />
}
