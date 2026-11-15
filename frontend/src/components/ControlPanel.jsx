import { HOTSPOT_METHODS, HOTSPOT_WINDOW, REGIONS, ROAD_CLASSES } from '../mapConfig.js'

export default function ControlPanel({
  regionId, onRegionChange, showRoads, onShowRoadsChange, hotspotMethod, onHotspotMethodChange,
}) {
  const activeMethod = HOTSPOT_METHODS.find(({ id }) => id === hotspotMethod)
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
        <h2>Hotspot method</h2>
        <div className="region-buttons" role="group" aria-label="Hotspot method">
          {HOTSPOT_METHODS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={id === hotspotMethod ? 'active' : ''}
              aria-pressed={id === hotspotMethod}
              onClick={() => onHotspotMethodChange(id)}
            >
              {label}
            </button>
          ))}
        </div>
        {activeMethod && <p className="hint">{activeMethod.description}</p>}
        <p className="hint">
          Top 5% of cells, trained on {HOTSPOT_WINDOW.replace('-', '–')}. Zoom into a city to see hotspots.
        </p>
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
