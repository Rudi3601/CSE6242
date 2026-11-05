import { REGIONS, ROAD_CLASSES } from '../mapConfig.js'

export default function ControlPanel({ regionId, onRegionChange, showRoads, onShowRoadsChange }) {
  return (
    <aside className="panel">
      <section>
        <h2>Region</h2>
        <div className="region-buttons">
          {REGIONS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={id === regionId ? 'active' : ''}
              aria-pressed={id === regionId}
              onClick={() => onRegionChange(id)}
            >
              {label}
            </button>
          ))}
        </div>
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
