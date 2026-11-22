import { DEFAULT_PARAMETERS, METHODS, WINDOWS } from '../analysis.js'
import { REGIONS } from '../mapConfig.js'
import CitySearch from './CitySearch.jsx'

export default function ControlPanel({ settings, onSettings, draft, onDraft, onApply, onReset, busy, filters, onFilter, stats, city, onCity, region, onRegion, crashSet, onCrashSet, layers, onLayer, encoding, onEncoding, rankScope, onRankScope }) {
  const index = WINDOWS.indexOf(settings.window)
  const dirty = Object.keys(DEFAULT_PARAMETERS).some((key) => draft[key] !== settings[key])
  return (
    <aside className="panel" aria-label="Analysis controls">
      <section className="panel-section"><div className="section-heading"><span className="section-number">01</span><h2>Time & method</h2></div>
        <label className="field-label" htmlFor="training-window">Training window</label><div className="window-picker"><button aria-label="Previous training window" disabled={index === 0} onClick={() => onSettings({ window: WINDOWS[index - 1] })}>‹</button><select id="training-window" value={settings.window} onChange={(e) => onSettings({ window: e.target.value })}>{WINDOWS.map((window) => <option key={window} value={window}>{window.replace('-', ' – ')}</option>)}</select><button aria-label="Next training window" disabled={index === WINDOWS.length - 1} onClick={() => onSettings({ window: WINDOWS[index + 1] })}>›</button></div>
        <p className="field-hint">Three years of training → test on {Number(settings.window.slice(-4)) + 1}</p>
        <fieldset className="method-options"><legend className="field-label">Detection method</legend>{METHODS.map(({ id, label, description }) => <label key={id} className={`method-option ${settings.method === id ? 'active' : ''}`}><input type="radio" name="method" value={id} checked={settings.method === id} onChange={() => onSettings({ method: id })} /><span><strong>{label}</strong><small>{description}</small></span></label>)}</fieldset>
        <label className="field-label" htmlFor="fraction">Flag highest-scoring cells</label><select id="fraction" value={settings.fraction} onChange={(e) => onSettings({ fraction: Number(e.target.value) })}>{[1, 2, 5].map((n) => <option key={n} value={n}>Top {n}% of training-occupied cells</option>)}</select>
      </section>
      <section className="panel-section"><div className="section-heading"><span className="section-number">02</span><h2>Crash exploration</h2></div>
        <div className="segmented" aria-label="Crash period">{['test', 'training'].map((value) => <button key={value} className={crashSet === value ? 'active' : ''} onClick={() => onCrashSet(value)}>{value === 'test' ? 'Held-out year' : 'Training years'}</button>)}</div>
        {crashSet === 'training' && <label className="select-field"><span className="field-label">Crash year</span><select id="crash-year" value={filters.year} onChange={(e) => onFilter('year', e.target.value)}><option value="">All training years</option>{Array.from({ length: 3 }, (_, i) => Number(settings.window.slice(0, 4)) + i).map((year) => <option key={year} value={year}>{year}</option>)}</select></label>}
        <div className="region-chips">{REGIONS.map(({ id, label }) => <button key={id} className={region === id ? 'active' : ''} onClick={() => onRegion(id)}>{id === 'contiguous' ? 'Lower 48' : label}</button>)}</div>
        <label className="field-label" htmlFor="state">State</label><select id="state" value={filters.state} onChange={(e) => onFilter('state', e.target.value)}><option value="">All states</option>{stats?.states.map(([name]) => <option key={name}>{name}</option>)}</select>
        <CitySearch state={filters.state} city={city} onCity={onCity} />
        {[['area', 'Urban / rural'], ['weather', 'Weather'], ['light', 'Lighting'], ['type', 'Collision type']].map(([key, label]) => <label className="select-field" key={key}><span className="field-label">{label}</span><select value={filters[key]} onChange={(e) => onFilter(key, e.target.value)}><option value="">All {label.toLowerCase()}</option>{stats?.options[key].map((value) => <option key={value}>{value}</option>)}</select></label>)}
        <button className="text-button reset-filters" onClick={onReset}>Reset crash filters</button><p className="field-hint">Filters affect crashes and linked charts. Hotspot models use all eligible training crashes.</p>
      </section>
      <section className="panel-section"><div className="section-heading"><span className="section-number">03</span><h2>Model parameters</h2></div>
        <label className="select-field"><span className="field-label">H3 resolution</span><select value={draft.resolution} onChange={(e) => onDraft({ resolution: Number(e.target.value) })}>{[7, 8, 9].map((n) => <option key={n} value={n}>{n} · {n === 7 ? 'Neighborhood' : n === 8 ? 'Street cluster' : 'Street detail'}</option>)}</select></label>
        {[['bandwidth', 'KDE bandwidth', 0.5, 10, 0.5, 'km'], ['min_cluster', 'HDBSCAN minimum cluster', 5, 100, 5, 'crashes'], ['epsilon', 'HDBSCAN selection epsilon', 0, 5, 0.5, 'km']].map(([key, label, min, max, step, unit]) => <label className="range-field" key={key}><span>{label}<output>{draft[key]} {unit}</output></span><input aria-label={label} type="range" min={min} max={max} step={step} value={draft[key]} onChange={(e) => onDraft({ [key]: Number(e.target.value) })} /></label>)}
        <button className="primary-button" disabled={!dirty || busy} onClick={onApply}>{busy ? 'Computing analysis…' : dirty ? 'Apply parameters' : 'Parameters applied'}</button><button className="text-button reset-filters" onClick={() => onDraft(DEFAULT_PARAMETERS)}>Restore defaults</button><p className="field-hint">Parameter changes recompute all methods and the previous window. National runs can take time.</p>
      </section>
      <section className="panel-section"><div className="section-heading"><span className="section-number">04</span><h2>Map appearance</h2></div>
        {Object.entries({ hotspots: 'Hotspot cells', crashes: 'Crash points & clusters', heatmap: 'Crash density', roads: 'Road network' }).map(([key, label]) => <label className="toggle" key={key}><span>{label}</span><input type="checkbox" checked={layers[key]} onChange={(e) => onLayer(key, e.target.checked)} /></label>)}
        <label className="select-field"><span className="field-label">Rank encoding</span><select value={encoding} onChange={(e) => onEncoding(e.target.value)}><option value="color">Color intensity</option><option value="size">Hexagon size</option></select></label><label className="select-field"><span className="field-label">Rank scale</span><select value={rankScope} onChange={(e) => onRankScope(e.target.value)}><option value="visible">Hotspots in view</option><option value="national">National hotspots</option></select></label><p className="field-hint">Local ranking rescales the nationally selected hotspots already in view.</p>
      </section>
    </aside>
  )
}
