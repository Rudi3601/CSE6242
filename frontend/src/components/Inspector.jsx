import { cellToLatLng } from 'h3-js'
import { METHODS, TEMPORAL, TEMPORAL_LABELS } from '../analysis.js'

const percent = (value) => value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)}%`

export default function Inspector({ analysis, stats, selected, onSelect, onClear, method, onExport, filters, onFilter }) {
  const cell = analysis?.cells.find((entry) => entry.h3 === selected)
  const location = cell ? cellToLatLng(cell.h3) : null
  const annual = stats?.annual || []
  const annualMax = Math.max(1, ...annual.map(([, value]) => value))
  return (
    <aside className="inspector" aria-label="Hotspot details and comparison">
      <div className="inspector-heading"><span className="eyebrow">Inspection</span>{cell && <button className="text-button" onClick={onClear}>Clear selection ×</button>}</div>
      {cell ? <>
        <h2>Hotspot details</h2><p className="cell-id">{cell.h3}</p><p className="quiet">{location[0].toFixed(4)}°, {location[1].toFixed(4)}°</p>
        <div className="classification"><span className="dot" style={{ background: TEMPORAL[cell.temporal] }} />{TEMPORAL_LABELS[cell.temporal]}</div>
        <dl className="detail-list">{METHODS.map(({ id, short }) => <div key={id}><dt>{short}</dt><dd>{cell.ranks[id] ? `#${cell.ranks[id].toLocaleString()}` : 'Not flagged'}</dd></div>)}</dl>
        <p className="quiet">Ranks are national. {cell.agreement} of 3 methods flag this cell.</p>
        <div className="prior-window"><span>Previous window</span><strong>{analysis.previous_window || 'None'}</strong><span>Previous {METHODS.find((m) => m.id === method).short} rank</span><strong>{cell.previous_rank ? `#${cell.previous_rank.toLocaleString()}` : 'Not flagged'}</strong></div>
      </> : <>
        <h2>A closer look</h2><p className="inspector-intro">Select a hexagon to inspect its ranks, method agreement, and crash history.</p>
        <div className="selection-symbol" aria-hidden="true">⬡<span>+</span></div>
      </>}
      <section className="inspector-section"><h3>{cell ? 'Cell crash history' : 'Crashes by year in view'}</h3><div className="annual-chart">{annual.map(([year, count]) => <div key={year}><span className="annual-value">{count.toLocaleString()}</span><span className={`annual-bar ${year === analysis?.test_year ? 'test-year' : ''}`} style={{ height: `${Math.max(2, count / annualMax * 65)}px` }} /><span>{year}</span></div>)}</div><p className="quiet">{analysis?.test_year} is held out from model training.</p></section>
      <section className="inspector-section"><h3>Crash coverage by method</h3><p className="quiet">Share of the filtered crashes in view inside each method’s full cells.</p><div className="coverage-list">{METHODS.map(({ id, short }) => {
        const coverage = stats?.total ? stats.hits[id] / stats.total : null
        return <div key={id}><span>{short}</span><div className="meter"><span style={{ width: `${(coverage || 0) * 100}%` }} /></div><strong>{percent(coverage)}</strong></div>
      })}</div></section>
      <section className="inspector-section"><h3>Method agreement</h3><p className="quiet">National Jaccard overlap of flagged cells.</p>{analysis?.comparison.map((pair) => <div className="comparison-row" key={pair.a + pair.b}><span>{METHODS.find((m) => m.id === pair.a).short} / {METHODS.find((m) => m.id === pair.b).short}</span><strong>{percent(pair.jaccard)}</strong></div>)}</section>
      {stats?.weather.length > 0 && <section className="inspector-section"><div className="chart-title"><h3>Weather at crash time</h3>{filters.weather && <button className="text-button" onClick={() => onFilter('weather', '')}>Clear</button>}</div><p className="quiet">Click a condition to filter crashes.</p>{stats.weather.map(([label, count]) => <button className={`weather-row ${filters.weather === label ? 'active' : ''}`} aria-pressed={filters.weather === label} key={label} onClick={() => onFilter('weather', filters.weather === label ? '' : label)}><span>{label}</span><strong>{count.toLocaleString()}</strong><span className="weather-bar" style={{ width: `${count / Math.max(1, stats.weather[0][1]) * 100}%` }} /></button>)}</section>}
      <section className="inspector-section"><div className="chart-title"><h3>Top occupied hotspots in view</h3></div><p className="quiet">Ordered by national {METHODS.find((m) => m.id === method).short} rank.</p><div className="hotspot-list">{stats?.topCells.map((entry) => <button key={entry.h3} className={selected === entry.h3 ? 'active' : ''} onClick={() => onSelect(entry.h3, true)}><span className="list-rank">#{entry.rank}</span><span>{entry.h3.slice(-9)}<small>{entry.crashes} filtered crashes</small></span><span aria-hidden="true">↗</span></button>)}{!stats?.topCells.length && <p className="quiet">No occupied hotspots in this view.</p>}</div></section>
      <button className="secondary-button export-button" disabled={!analysis} onClick={onExport}>↓ Export hotspot comparison</button>
    </aside>
  )
}
