import { MONTHS } from '../analysis.js'

function Bars({ values, labels, active, onSelect, label }) {
  const max = Math.max(1, ...values)
  return (
    <div className="bar-chart" role="group" aria-label={label}>
      {values.map((value, i) => (
        <button key={labels[i]} className={`bar-column ${active?.(i) ? 'is-active' : ''}`} onClick={() => onSelect?.(i)} disabled={!onSelect} aria-pressed={onSelect ? Boolean(active?.(i)) : undefined} aria-label={`${labels[i]}: ${value.toLocaleString()} crashes`} title={`${labels[i]}: ${value.toLocaleString()} crashes`}>
          <span className="bar-track"><span className="bar-fill" style={{ height: `${value ? Math.max(3, 100 * value / max) : 0}%` }} /></span>
          <span className="bar-label">{labels[i]}</span>
        </button>
      ))}
    </div>
  )
}

export default function Charts({ stats, filters, onFilter, selected, crashSet, window }) {
  const monthly = stats?.monthly || Array(12).fill(0)
  const hourly = stats?.hourly || Array(24).fill(0)
  const toggleMonth = (index) => onFilter('months', filters.months.includes(index + 1) ? filters.months.filter((month) => month !== index + 1) : [...filters.months, index + 1])
  return (
    <section className="charts-panel" aria-label="Linked crash charts">
      <div className="charts-heading"><div><span className="eyebrow">Linked exploration</span><h2>{selected ? 'Inside the selected cell' : 'Crashes in the map view'}</h2></div><span className="quiet">{(stats?.chartTotal || 0).toLocaleString()} crashes · click bars to filter</span></div>
      <div className="charts-grid">
        <div className="chart"><div className="chart-title"><h3>Month of year</h3>{filters.months.length > 0 && <button className="text-button" onClick={() => onFilter('months', [])}>Clear</button>}</div><Bars values={monthly} labels={MONTHS} active={(i) => filters.months.includes(i + 1)} onSelect={toggleMonth} label="Filter by crash month" /></div>
        <div className="chart"><div className="chart-title"><h3>Hour of day</h3>{filters.hour !== null && <button className="text-button" onClick={() => onFilter('hour', null)}>Clear</button>}</div><Bars values={hourly} labels={Array.from({ length: 24 }, (_, i) => String(i))} active={(i) => filters.hour === i} onSelect={(i) => onFilter('hour', filters.hour === i ? null : i)} label="Filter by crash hour" />{stats?.unknownHours > 0 && <small>{stats.unknownHours.toLocaleString()} crashes have an unknown hour.</small>}</div>
      </div>
      <div className="chart-footnote">{crashSet === 'test' ? `Held-out ${Number(window.slice(-4)) + 1} crashes` : `Training crashes from ${window.replace('-', '–')}`} · month and hour charts retain their own unfiltered distributions.</div>
    </section>
  )
}
