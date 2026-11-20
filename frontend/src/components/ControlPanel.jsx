import {
  CRASH_SETS, HOTSPOT_ENCODINGS, HOTSPOT_METHODS, HOTSPOT_WINDOW, RANK_SCOPES, REGIONS, ROAD_CLASSES,
} from '../mapConfig.js'
import AreaSearch from './AreaSearch.jsx'

function ButtonGroup({ label, options, value, onChange, inline = false }) {
  return (
    <div className={`region-buttons${inline ? ' inline' : ''}`} role="group" aria-label={label}>
      {options.map(({ id, label: optionLabel }) => (
        <button
          key={id}
          type="button"
          className={id === value ? 'active' : ''}
          aria-pressed={id === value}
          onClick={() => onChange(id)}
        >
          {optionLabel}
        </button>
      ))}
    </div>
  )
}

const hintFor = (options, value) => options.find(({ id }) => id === value)?.hint

export default function ControlPanel({
  regionId, onRegionChange, area, onAreaChange, onPlacesError, showRoads, onShowRoadsChange, hotspotMethod, onHotspotMethodChange,
  hotspotEncoding, onHotspotEncodingChange, rankScope, onRankScopeChange, crashSet, onCrashSetChange,
  crashStats,
}) {
  const activeMethod = HOTSPOT_METHODS.find(({ id }) => id === hotspotMethod)
  return (
    <aside className="panel">
      <section>
        <h2>Search area</h2>
        <AreaSearch area={area} onAreaChange={onAreaChange} onError={onPlacesError} />
      </section>

      <section>
        <h2>Region</h2>
        <ButtonGroup label="Region" options={REGIONS} value={regionId} onChange={onRegionChange} />
      </section>

      <section>
        <h2>Hotspot method</h2>
        <ButtonGroup
          label="Hotspot method"
          options={HOTSPOT_METHODS}
          value={hotspotMethod}
          onChange={onHotspotMethodChange}
        />
        {activeMethod && <p className="hint">{activeMethod.description}</p>}
        <p className="hint">
          Top 5% of cells, trained on {HOTSPOT_WINDOW.replace('-', '–')}. Zoom into a city to see hotspots; click one for its rank.
        </p>
      </section>

      <section>
        <h2>Show rank by</h2>
        <ButtonGroup
          label="Show rank by"
          options={HOTSPOT_ENCODINGS}
          value={hotspotEncoding}
          onChange={onHotspotEncodingChange}
          inline
        />
        <p className="hint">{hintFor(HOTSPOT_ENCODINGS, hotspotEncoding)}</p>
        <h2 className="subheading">Rank hotspots</h2>
        <ButtonGroup
          label="Rank hotspots"
          options={RANK_SCOPES}
          value={rankScope}
          onChange={onRankScopeChange}
          inline
        />
        <p className="hint">{hintFor(RANK_SCOPES, rankScope)}</p>
      </section>

      <section>
        <h2>Crashes</h2>
        <ButtonGroup label="Crashes" options={CRASH_SETS} value={crashSet} onChange={onCrashSetChange} />
        {crashStats && (
          <p className="hint">
            {crashStats.total.toLocaleString()} crashes in view;{' '}
            {crashStats.total ? Math.round((100 * crashStats.inside) / crashStats.total) : 0}% fall
            inside hotspot cells.
          </p>
        )}
      </section>

      <section>
        <h2>Layers</h2>
        <label className="toggle">
          <input
            type="checkbox"
            checked={showRoads}
            onChange={(event) => onShowRoadsChange(event.target.checked)}
          />
          Roads
        </label>
        <ul className="legend">
          {ROAD_CLASSES.map(({ id, label, color }) => (
            <li key={id}>
              <span className="swatch" style={{ background: color }} />
              {label}
            </li>
          ))}
        </ul>
        <p className="hint">Smaller roads appear as you zoom in.</p>
      </section>
    </aside>
  )
}
