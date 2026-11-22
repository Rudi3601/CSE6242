import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cellToLatLng } from 'h3-js'
import { fetchHealth, loadAnalysis } from './api/client.js'
import { AGREEMENT_COLORS, csvDownload, DEFAULT_PARAMETERS, EMPTY_COLLECTION, EMPTY_FILTERS, METHODS, MONTHS, TEMPORAL, TEMPORAL_LABELS, WINDOWS } from './analysis.js'
import ControlPanel from './components/ControlPanel.jsx'
import Charts from './components/Charts.jsx'
import Inspector from './components/Inspector.jsx'

const MapView = lazy(() => import('./components/MapView.jsx'))

function initialSettings() {
  const query = new URLSearchParams(location.search)
  const parameters = { ...DEFAULT_PARAMETERS }
  for (const key of Object.keys(parameters)) {
    const value = Number(query.get(key))
    if (query.has(key) && Number.isFinite(value)) parameters[key] = value
  }
  if (![7, 8, 9].includes(parameters.resolution)) parameters.resolution = 7
  if (parameters.bandwidth < 0.5 || parameters.bandwidth > 10) parameters.bandwidth = 5
  if (parameters.min_cluster < 5 || parameters.min_cluster > 100 || !Number.isInteger(parameters.min_cluster)) parameters.min_cluster = 20
  if (parameters.epsilon < 0 || parameters.epsilon > 5) parameters.epsilon = 0
  return {
    ...parameters,
    window: WINDOWS.includes(query.get('window')) ? query.get('window') : '2018-2020',
    method: METHODS.some((method) => method.id === query.get('method')) ? query.get('method') : 'kde',
    fraction: [1, 2, 5].includes(Number(query.get('fraction'))) ? Number(query.get('fraction')) : 5,
  }
}
function PanelToggle({open, name, arrow, onToggle}){
  const action = open ? 'Hide':'Show'
  const label = action + ' ' + name + ' panel'
  return <button className="panel-toggle" aria-label={label} aria-expanded={open} onClick={onToggle}>{arrow}</button>

  
}

export default function App() {
  const [settings, setSettings] = useState(initialSettings)
  const [draft, setDraft] = useState(() => ({ ...settings }))
  const [mode, setMode] = useState(() => ['hotspots', 'agreement', 'temporal'].includes(new URLSearchParams(location.search).get('mode')) ? new URLSearchParams(location.search).get('mode') : 'hotspots')
  const [regionView, setRegionView] = useState({ id: 'contiguous' })
  const [filters, setFilters] = useState({ ...EMPTY_FILTERS })
  // A city within the state filter; it only moves the map and never filters crashes.
  const [city, setCity] = useState(null)
  const [layers, setLayers] = useState({ hotspots: true, crashes: true, heatmap: false, roads: true })
  const [encoding, setEncoding] = useState('color')
  const [rankScope, setRankScope] = useState('visible')
  const [crashSet, setCrashSet] = useState('test')
  const [analysis, setAnalysis] = useState(null)
  const [stats, setStats] = useState(null)
  const [points, setPoints] = useState(EMPTY_COLLECTION)
  const [panels, setPanels] = useState({controls: true, inspector: true, charts: true})
  function toggleControls() {
    setPanels((current) => ({ ...current, controls: !current.controls }))
  }
  function toggleInspector() {
    setPanels((current) => ({ ...current, inspector: !current.inspector }))
  }
  function toggleCharts() {
    setPanels((current) => ({ ...current, charts: !current.charts }))
  }
  const [selected, setSelected] = useState(null)
  const [bounds, setBounds] = useState(null)
  const [loading, setLoading] = useState('Loading analysis')
  const [recordsBusy, setRecordsBusy] = useState(false)
  const [error, setError] = useState(null)
  const [backendStatus, setBackendStatus] = useState('checking')
  const [mapError, setMapError] = useState(null)
  const [retry, setRetry] = useState(0)
  const [mapVersion, setMapVersion] = useState(0)
  const [notice, setNotice] = useState('')
  const [help, setHelp] = useState(false)
  const workerRef = useRef(null)
  const requestId = useRef(0)
  const pointsKey = useRef('')

  useEffect(() => {
    const controller = new AbortController()
    fetchHealth().then(({ data_mode }) => setBackendStatus(data_mode))
      .catch(() => setBackendStatus('offline'))
    setLoading('Loading analysis')
    setError(null)
    setAnalysis(null)
    setStats(null)
    setPoints(EMPTY_COLLECTION)
    pointsKey.current = ''
    setSelected(null)
    setFilters((current) => current.year ? { ...current, year: '' } : current)
    requestId.current += 1
    loadAnalysis(settings, controller.signal, setLoading)
      .then((result) => {
        setAnalysis(result)
        setLoading('')
        setBackendStatus('live')
      }).catch((reason) => {
        if (reason.name !== 'AbortError') {
          setError(reason.message)
          setLoading('')
        }
      })
    return () => controller.abort()
  }, [settings, retry])

  useEffect(() => {
    const worker = new Worker(new URL('./analytics.worker.js', import.meta.url), { type: 'module' })
    workerRef.current = worker
    worker.onmessage = ({ data }) => {
      if (data.id !== requestId.current) return
      setRecordsBusy(false)
      if (data.error) {
        setError(data.error)
        return
      }
      setStats(data)
      setError(null)
      if (data.points) {
        setPoints(data.points)
        pointsKey.current = data.pointsKey
      }
    }
    worker.onerror = () => {
      setError('Crash analysis could not finish. Reload the page to retry.')
      setRecordsBusy(false)
    }
    return () => worker.terminate()
  }, [])

  useEffect(() => {
    if (!analysis) return undefined
    setRecordsBusy(true)
    requestId.current += 1
    const timer = setTimeout(() => workerRef.current?.postMessage({ id: requestId.current, pointsKey: pointsKey.current, analysisKey: JSON.stringify(settings) + retry, window: analysis.window, resolution: analysis.resolution, filters, crashSet, cells: analysis.cells, method: settings.method, bounds, selected }), 100)
    return () => clearTimeout(timer)
  }, [analysis, filters, crashSet, bounds, selected, settings, retry])

  useEffect(() => {
    const query = new URLSearchParams({ ...settings, mode })
    history.replaceState(null, '', `${location.pathname}?${query}`)
  }, [settings, mode])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!help) return undefined
    const previous = document.activeElement
    const dialog = document.querySelector('.about-dialog')
    dialog.querySelector('button').focus()
    const onKey = (event) => {
      if (event.key === 'Escape') setHelp(false)
      if (event.key !== 'Tab') return
      const buttons = [...dialog.querySelectorAll('button')]
      const first = buttons[0]
      const last = buttons.at(-1)
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [help])

  const onBoundsChange = useCallback((next) => setBounds(next), [])
  const zoomToState = (name) => {
    const extent = stats?.states.find(([state]) => state === name)?.[1]
    if (extent) setRegionView({ id: 'state', bounds: [[extent[0], extent[1]], [extent[2], extent[3]]] })
  }
  const onFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }))
    if (key === 'state') setCity(null)
    if (key === 'state' && value) zoomToState(value)
  }
  const onCity = (next) => {
    setCity(next)
    if (next) setRegionView({ id: 'city', bounds: next.bounds })
    else if (filters.state) zoomToState(filters.state)
  }
  const onSelect = useCallback((cell, fly = false) => {
    setSelected(cell)
    if (fly) setRegionView({ id: 'cell', center: cellToLatLng(cell).reverse() })
  }, [])
  const activeFilters = useMemo(() => [
    ...['year', 'state', 'area', 'weather', 'light', 'type'].filter((key) => filters[key]).map((key) => ({ key, label: filters[key] })),
    ...filters.months.map((month) => ({ key: `month-${month}`, label: MONTHS[month - 1] })),
    ...(filters.hour !== null ? [{ key: 'hour', label: `${filters.hour}:00` }] : []),
  ], [filters])
  const removeFilter = (key) => key.startsWith('month-') ? onFilter('months', filters.months.filter((month) => month !== Number(key.slice(6)))) : onFilter(key, key === 'hour' ? null : '')
  const exportData = () => csvDownload(`hotspots-${settings.window}-${settings.method}.csv`, [
    ['h3', 'training_window', 'resolution', 'top_percent', 'grid_rank', 'kde_rank', 'hdbscan_rank', 'grid_score', 'kde_score', 'hdbscan_score', 'method_count', 'temporal_method', 'temporal_label', 'previous_window', 'previous_rank', 'bandwidth_km', 'min_cluster_size', 'epsilon_km'],
    ...analysis.cells.map((cell) => [cell.h3, analysis.window, analysis.resolution, analysis.fraction, cell.ranks.grid, cell.ranks.kde, cell.ranks.hdbscan, cell.scores.grid, cell.scores.kde, cell.scores.hdbscan, cell.agreement, settings.method, cell.temporal, analysis.previous_window, cell.previous_rank, settings.bandwidth, settings.min_cluster, settings.epsilon]),
  ])
  const share = async () => {
    try {
      await navigator.clipboard.writeText(location.href)
      setNotice('Analysis link copied. Includes model settings and view mode.')
    } catch {
      setNotice('Copy the address bar to share these model settings.')
    }
  }
  const currentMethod = METHODS.find((entry) => entry.id === settings.method)
  const legend = mode === 'agreement' ? Object.entries(AGREEMENT_COLORS).map(([count, color]) => [color, `${count} method${count === '1' ? '' : 's'}`]) : mode === 'temporal' ? Object.entries(TEMPORAL).map(([key, color]) => [color, TEMPORAL_LABELS[key]]) : null

  return (
    <div className="app">
      <header className="header">
        <div className="brand"><div className="brand-mark" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M16 2 28 9v14l-12 7L4 23V9Z" /><path d="m10 21 5-11 4 12 4-8" /></svg></div><div><span className="eyebrow">CSE 6242 · Team 9</span><h1>Fatal Crash Atlas<span>United States · 2015—2024</span></h1></div></div>
        <div className="header-actions"><span className={`connection ${backendStatus}`}><span />{backendStatus === 'live' ? 'FARS data connected' : backendStatus === 'checking' ? 'Connecting' : backendStatus === 'stub' ? 'API needs updating' : 'Backend offline'}</span><button className="header-button" onClick={() => setHelp(true)}>About the data</button><button className="header-button" onClick={share}>↗ Share analysis</button></div>
      </header>
      <section className="summary-strip" aria-label="Analysis summary"><div className="summary-context"><span className="eyebrow">{currentMethod.label}</span><strong>{settings.window.replace('-', ' – ')}</strong><span>Testing on {Number(settings.window.slice(-4)) + 1}</span></div>{[
        ['Crashes in view', stats ? stats.total.toLocaleString() : '—', `${crashSet === 'test' ? 'Held-out' : 'Training'} · current crash filters`],
        ['Crash coverage', stats?.hitRate != null ? `${(stats.hitRate * 100).toFixed(1)}%` : '—', 'Inside full hotspot cells'],
        ['Flagged cells', analysis ? analysis.counts[settings.method].toLocaleString() : '—', `National top ${settings.fraction}% · H3 resolution ${settings.resolution}`],
        ['Three-method consensus', analysis ? analysis.cells.filter((cell) => cell.agreement === 3).length.toLocaleString() : '—', 'Cells all methods flag'],
      ].map(([label, value, hint]) => <div className="summary-metric" key={label}><span>{label}</span><strong>{value}</strong><small>{hint}</small></div>)}</section>
      <main className={`workspace ${panels.controls ? '' : 'controls-closed'} ${panels.inspector ? '' : 'inspector-closed'}`}>
        <ControlPanel
          settings={settings} onSettings={(patch) => setSettings((current) => ({ ...current, ...patch }))}
          draft={draft} onDraft={(patch) => setDraft((current) => ({ ...current, ...patch }))} onApply={() => setSettings((current) => ({ ...current, ...Object.fromEntries(Object.keys(DEFAULT_PARAMETERS).map((key) => [key, draft[key]])) }))}
          busy={Boolean(loading)} filters={filters} onFilter={onFilter} onReset={() => { setFilters({ ...EMPTY_FILTERS }); setCity(null) }} stats={stats}
          city={city} onCity={onCity}
          region={regionView.id} onRegion={(id) => { setRegionView({ id }); onFilter('state', '') }} crashSet={crashSet} onCrashSet={(value) => { setCrashSet(value); onFilter('year', '') }}
          layers={layers} onLayer={(key, value) => setLayers((current) => ({ ...current, [key]: value }))} encoding={encoding} onEncoding={setEncoding} rankScope={rankScope} onRankScope={setRankScope}
        />
        <div className={`exploration ${panels.charts ? '' : 'charts-closed'}`}>
          <div className="view-toolbar"><PanelToggle open={panels.controls} name="controls" arrow={panels.controls ? '‹' : '›'} onToggle={toggleControls} /><PanelToggle open={panels.charts} name="charts" arrow={panels.charts ? '⌄' : '⌃'} onToggle={toggleCharts}/><div className="view-tabs" role="group" aria-label="Map analysis view">{[['hotspots', 'Explore hotspots'], ['agreement', 'Method agreement'], ['temporal', 'Changes over time']].map(([id, label]) => <button key={id} aria-pressed={mode === id} className={mode === id ? 'active' : ''} onClick={() => setMode(id)}>{label}</button>)}</div><span className="view-status" role="status">{loading ? 'Computing…' : recordsBusy ? 'Updating crashes…' : analysis ? 'Analysis ready' : 'Awaiting data'}</span><PanelToggle open={panels.inspector} name="inspection" arrow={panels.inspector ? '›' : '‹'} onToggle={toggleInspector} /></div>
          {activeFilters.length > 0 && <div className="filter-chips"><span>Crash filters</span>{activeFilters.map(({ key, label }) => <button key={key} onClick={() => removeFilter(key)} title={`Remove ${label} filter`}>{label} ×</button>)}</div>}
          <div className="map-wrap" aria-label="Interactive US fatal crash map">
            <Suspense fallback={<div className="loading-card" role="status">Loading map…</div>}><MapView key={mapVersion} regionView={regionView} layers={layers} analysis={analysis} points={points} mode={mode} method={settings.method} encoding={encoding} rankScope={rankScope} selected={selected} onSelect={onSelect} onBoundsChange={onBoundsChange} onMapError={setMapError} /></Suspense>
            <div className="map-caption"><span className="live-dot" /><span>{mode === 'agreement' ? 'Where the methods agree — and differ' : mode === 'temporal' ? 'How hotspot rankings change between windows' : 'Every hexagon tells a story'}</span></div>
            <div className="map-legend">{legend ? legend.map(([color, label]) => <span key={label}><i style={{ background: color }} />{label}</span>) : <><strong>{encoding === 'size' ? 'Larger = higher rank' : 'Hotspot rank'}</strong><span className="color-ramp" /><span>Highest → lowest</span></>}<small>{mode === 'hotspots' ? rankScope === 'visible' ? 'Scaled among visible national hotspots' : 'Scaled among national hotspots' : mode === 'agreement' ? `Same top ${settings.fraction}% cutoff for each method` : analysis?.previous_window ? `${analysis.previous_window} → ${analysis.window}` : 'Select a later window for temporal comparison'}</small></div>
            {(loading || (!stats && recordsBusy)) && <div className="loading-card" role="status"><span className="spinner" /><div><strong>{loading || 'Loading crash records'}</strong><small>The map remains available while data loads.</small></div></div>}
            {error && <div className="error-card" role="alert"><strong>Could not load analysis</strong><p>{error}</p><button className="secondary-button" onClick={() => setRetry((value) => value + 1)}>Retry analysis</button></div>}
            {mapError && <div className="map-error" role="alert"><span>Map tiles: {mapError}</span><button onClick={() => { setMapError(null); setMapVersion((value) => value + 1) }}>Retry map</button></div>}
          </div>
          <Charts stats={stats} filters={filters} onFilter={onFilter} selected={selected} crashSet={crashSet} window={settings.window} />
        </div>
        <Inspector analysis={analysis} stats={stats} selected={selected} onSelect={onSelect} onClear={() => setSelected(null)} method={settings.method} onExport={exportData} filters={filters} onFilter={onFilter} />
      </main>
      <footer className="footer"><span>NHTSA Fatality Analysis Reporting System · Fatal crash concentrations, without traffic-exposure adjustment</span><span>OpenStreetMap · Natural Earth · H3</span></footer>
      {notice && <div className="toast" role="status">{notice}</div>}
      {help && <div className="modal-backdrop" onClick={() => setHelp(false)}><section className="about-dialog" role="dialog" aria-modal="true" aria-labelledby="about-title" onClick={(e) => e.stopPropagation()}><button className="dialog-close" aria-label="Close data information" onClick={() => setHelp(false)}>×</button><span className="eyebrow">Reading the atlas</span><h2 id="about-title">Patterns, methods, and time</h2><p>The atlas compares grid counts, Gaussian kernel density estimation, and HDBSCAN using cleaned FARS fatal-crash records from 2015–2024.</p><p>Models train on three years and hold out the next year. Each method flags the selected top percentage of training-occupied H3 cells with positive scores. This is a cell-count cutoff; actual flagged area can vary.</p><p>Crash filters change the overlays, coverage statistics, and charts. They do not refit hotspot models. Click a hexagon to link the charts to that full cell. Size encoding changes the drawn hexagon, not the area used to calculate coverage.</p><p>Temporal labels compare consecutive windows for the selected method. Newly flagged cells are new; cells no longer flagged are diminishing. Continuing hotspots are intensifying or diminishing when their rank percentile among flagged cells improves or falls by more than 10 percentage points; otherwise they are persistent. These are descriptive labels, not statistical significance tests.</p><p>Crash points cluster when zoomed out. Click a cluster to expand it. Coverage uses eligible geocoded crashes only. These concentrations do not measure exposure-adjusted risk or establish causes.</p><button className="primary-button" onClick={() => setHelp(false)}>Continue exploring</button></section></div>}
    </div>
  )
}
