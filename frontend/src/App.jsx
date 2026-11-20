import { useCallback, useEffect, useState } from 'react'
import { fetchHealth } from './api/client.js'
import ControlPanel from './components/ControlPanel.jsx'
import MapView from './components/MapView.jsx'
import { DEFAULT_HOTSPOT_METHOD } from './mapConfig.js'

const BACKEND_LABELS = {
  checking: 'Backend: checking…',
  stub: 'Backend: connected (stub data)',
  live: 'Backend: connected',
  offline: 'Backend: offline',
}

export default function App() {
  // A new object per click, so reselecting a region still moves the map back to it.
  const [regionView, setRegionView] = useState({ id: 'contiguous' })
  // The state, and optionally city, picked in the area search; null shows the whole region.
  const [area, setArea] = useState(null)
  const [showRoads, setShowRoads] = useState(true)
  const [hotspotMethod, setHotspotMethod] = useState(DEFAULT_HOTSPOT_METHOD)
  const [hotspotEncoding, setHotspotEncoding] = useState('color')
  const [rankScope, setRankScope] = useState('visible')
  const [crashSet, setCrashSet] = useState('off')
  const [crashStats, setCrashStats] = useState(null)
  const [backendStatus, setBackendStatus] = useState('checking')
  const [mapError, setMapError] = useState(null)

  const changeRegion = (id) => {
    setArea(null)
    setRegionView({ id })
  }

  const changeArea = useCallback((next) => {
    setArea(next)
    const focused = next?.city ?? next?.state
    setRegionView(focused ? { id: null, bounds: focused.bounds } : { id: 'contiguous' })
  }, [])

  useEffect(() => {
    fetchHealth()
      .then(({ data_mode }) => setBackendStatus(data_mode))
      .catch(() => setBackendStatus('offline'))
  }, [])

  return (
    <div className="app">
      <header className="header">
        <h1>US Fatal Traffic Crash Hotspot Analysis</h1>
        <span className={`status status-${backendStatus}`}>{BACKEND_LABELS[backendStatus]}</span>
      </header>
      <main className="content">
        <ControlPanel
          regionId={regionView.id}
          onRegionChange={changeRegion}
          area={area}
          onAreaChange={changeArea}
          onPlacesError={setMapError}
          showRoads={showRoads}
          onShowRoadsChange={setShowRoads}
          hotspotMethod={hotspotMethod}
          onHotspotMethodChange={setHotspotMethod}
          hotspotEncoding={hotspotEncoding}
          onHotspotEncodingChange={setHotspotEncoding}
          rankScope={rankScope}
          onRankScopeChange={setRankScope}
          crashSet={crashSet}
          onCrashSetChange={setCrashSet}
          crashStats={crashStats}
        />
        <div className="map-wrap">
          <MapView
            regionView={regionView}
            showRoads={showRoads}
            hotspotMethod={hotspotMethod}
            hotspotEncoding={hotspotEncoding}
            rankScope={rankScope}
            crashSet={crashSet}
            onCrashStats={setCrashStats}
            onMapError={setMapError}
          />
          {mapError && <p className="map-error" role="alert">Map error: {mapError}</p>}
        </div>
      </main>
    </div>
  )
}
