import { useState, useCallback } from 'react';
import SimAnimation from './components/SimAnimation';
import MetricsPanel from './components/MetricsPanel';
import { runSimulation } from './simulation/engine';

const SCENARIOS_DEF = [
  { label: 'E1 — Base',         lambda: 6,  nStations: 2, nDrones: 3 },
  { label: 'E2 — Alta demanda', lambda: 10, nStations: 2, nDrones: 3 },
  { label: 'E3 — Más drones',   lambda: 10, nStations: 2, nDrones: 5 },
];

const BLUE = '#2563eb';

function Slider({ label, min, max, step, value, onChange, unit }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
        <span style={{ color: '#475569', fontSize: 12 }}>{label}</span>
        <span style={{ color: BLUE, fontSize: 13, fontWeight: 700 }}>{value}{unit}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))}
        style={{ width: '100%', accentColor: BLUE }} />
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState('sim');
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [activeScenario, setActiveScenario] = useState(0);
  const [results, setResults] = useState(null);
  const [computing, setComputing] = useState(false);

  const [customParams, setCustomParams] = useState({
    lambda: 6,
    mu: 5,
    nStations: 2,
    nDrones: 3,
    deliveryMin: 10,
    deliveryMax: 30,
    pFail: 0.05,
    failDelayMin: 5,
    failDelayMax: 20,
    simTime: 480,
  });

  const applyScenario = useCallback((idx) => {
    setActiveScenario(idx);
    const s = SCENARIOS_DEF[idx];
    setCustomParams(p => ({ ...p, lambda: s.lambda, nStations: s.nStations, nDrones: s.nDrones }));
  }, []);

  const runAllScenarios = useCallback(() => {
    setComputing(true);
    setTimeout(() => {
      const makeParams = (overrides) => ({ ...customParams, ...overrides });
      const E1 = runSimulation(makeParams({ lambda: 6,  nStations: 2, nDrones: 3 }));
      const E2 = runSimulation(makeParams({ lambda: 10, nStations: 2, nDrones: 3 }));
      const E3 = runSimulation(makeParams({ lambda: 10, nStations: 2, nDrones: 5 }));
      setResults({ E1, E2, E3 });
      setTab('metrics');
      setComputing(false);
    }, 50);
  }, [customParams]);

  const currentScenarioResult = results
    ? (activeScenario === 0 ? results.E1 : activeScenario === 1 ? results.E2 : results.E3)
    : null;

  return (
    <div style={{
      minHeight: '100vh',
      background: '#f8fafc',
      color: '#0f172a',
      fontFamily: 'Inter, system-ui, sans-serif',
      display: 'flex',
      flexDirection: 'column',
    }}>
      {/* Header */}
      <div style={{
        background: '#ffffff',
        borderBottom: '1px solid #e2e8f0',
        padding: '14px 28px',
        display: 'flex',
        alignItems: 'center',
        gap: 20,
        position: 'sticky',
        top: 0,
        zIndex: 100,
        flexWrap: 'wrap',
        boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 22, color: '#2563eb', fontWeight: 700 }}>SR</span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: '#0f172a' }}>SkyRoute Logistics</div>
            <div style={{ fontSize: 10, color: '#94a3b8' }}>Simulación de Eventos Discretos</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 4, marginLeft: 20 }}>
          {[['sim', 'Simulación'], ['metrics', 'Métricas']].map(([key, lbl]) => (
            <button key={key} onClick={() => setTab(key)} style={{
              padding: '6px 16px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600,
              background: tab === key ? BLUE : 'transparent',
              color: tab === key ? '#fff' : '#94a3b8',
            }}>{lbl}</button>
          ))}
        </div>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            {SCENARIOS_DEF.map((s, i) => (
              <button key={i} onClick={() => applyScenario(i)} style={{
                padding: '5px 12px', borderRadius: 6,
                border: `1px solid ${activeScenario === i ? BLUE : '#e2e8f0'}`,
                background: activeScenario === i ? '#eff6ff' : '#ffffff',
                color: activeScenario === i ? BLUE : '#64748b',
                cursor: 'pointer', fontSize: 11, fontWeight: 600,
              }}>{s.label}</button>
            ))}
          </div>

          <button onClick={() => setRunning(r => !r)} style={{
            padding: '7px 18px', borderRadius: 8, border: 'none', cursor: 'pointer',
            background: running ? '#dc2626' : '#16a34a',
            color: '#fff', fontWeight: 700, fontSize: 12,
          }}>
            {running ? 'Pausar' : 'Animar'}
          </button>

          <button onClick={runAllScenarios} disabled={computing} style={{
            padding: '7px 18px', borderRadius: 8, border: 'none', cursor: 'pointer',
            background: computing ? '#94a3b8' : BLUE,
            color: '#fff', fontWeight: 700, fontSize: 12,
          }}>
            {computing ? 'Calculando...' : 'Simular todo'}
          </button>
        </div>
      </div>

      {/* Main layout */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        {/* Sidebar */}
        <div style={{
          width: 240,
          background: '#ffffff',
          borderRight: '1px solid #e2e8f0',
          padding: 20,
          overflowY: 'auto',
          flexShrink: 0,
        }}>
          <div style={{ color: BLUE, fontSize: 11, fontWeight: 700, marginBottom: 16, textTransform: 'uppercase', letterSpacing: 1 }}>
            Parámetros
          </div>

          <Slider label="Tasa de llegada (λ)" min={1} max={20} step={0.5} value={customParams.lambda}
            onChange={v => setCustomParams(p => ({ ...p, lambda: v }))} unit=" /hr" />
          <Slider label="Tasa de servicio (μ)" min={1} max={15} step={0.5} value={customParams.mu}
            onChange={v => setCustomParams(p => ({ ...p, mu: v }))} unit=" /hr" />
          <Slider label="Estaciones de prep." min={1} max={6} step={1} value={customParams.nStations}
            onChange={v => setCustomParams(p => ({ ...p, nStations: v }))} />
          <Slider label="Número de drones" min={1} max={8} step={1} value={customParams.nDrones}
            onChange={v => setCustomParams(p => ({ ...p, nDrones: v }))} />
          <Slider label="Entrega mín (min)" min={5} max={30} step={1} value={customParams.deliveryMin}
            onChange={v => setCustomParams(p => ({ ...p, deliveryMin: v }))} unit=" min" />
          <Slider label="Entrega máx (min)" min={10} max={60} step={1} value={customParams.deliveryMax}
            onChange={v => setCustomParams(p => ({ ...p, deliveryMax: v }))} unit=" min" />
          <Slider label="Prob. falla (%)" min={0} max={30} step={1} value={Math.round(customParams.pFail * 100)}
            onChange={v => setCustomParams(p => ({ ...p, pFail: v / 100 }))} unit="%" />
          <Slider label="Velocidad animación" min={0.5} max={10} step={0.5} value={speed}
            onChange={setSpeed} unit="x" />

          <div style={{ borderTop: '1px solid #e2e8f0', marginTop: 8, paddingTop: 16 }}>
            <Slider label="Tiempo sim (min)" min={60} max={1440} step={60} value={customParams.simTime}
              onChange={v => setCustomParams(p => ({ ...p, simTime: v }))} unit=" min" />
          </div>

          {currentScenarioResult && (
            <div style={{ marginTop: 12, borderTop: '1px solid #e2e8f0', paddingTop: 14 }}>
              <div style={{ color: '#94a3b8', fontSize: 10, marginBottom: 10 }}>Última simulación</div>
              {[
                ['ρ Estaciones', currentScenarioResult.utilStations],
                ['ρ Drones',     currentScenarioResult.utilDrones],
              ].map(([lbl, val]) => (
                <div key={lbl} style={{ marginBottom: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                    <span style={{ color: '#64748b', fontSize: 10 }}>{lbl}</span>
                    <span style={{ color: val > 0.85 ? '#dc2626' : BLUE, fontSize: 10, fontWeight: 700 }}>{(val * 100).toFixed(1)}%</span>
                  </div>
                  <div style={{ background: '#f1f5f9', borderRadius: 3, height: 5 }}>
                    <div style={{ width: `${Math.min(val * 100, 100)}%`, background: val > 0.85 ? '#ef4444' : BLUE, height: 5, borderRadius: 3 }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Content */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 24 }}>
          {tab === 'sim' && (
            <div>
              <div style={{ color: '#64748b', fontSize: 12, marginBottom: 12 }}>
                Escenario: <span style={{ color: BLUE, fontWeight: 600 }}>{SCENARIOS_DEF[activeScenario].label}</span>
                &nbsp;·&nbsp;λ={customParams.lambda}/hr · {customParams.nStations} estaciones · {customParams.nDrones} drones · p={Math.round(customParams.pFail*100)}%
              </div>
              <div style={{ borderRadius: 12, overflow: 'hidden', border: '1px solid #e2e8f0', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
                <SimAnimation params={customParams} running={running} speed={speed} />
              </div>
              <div style={{ display: 'flex', gap: 16, marginTop: 14, flexWrap: 'wrap' }}>
                {[
                  ['#4ade80', 'Dron libre'],
                  ['#6366f1', 'Dron en entrega'],
                  ['#fb923c', 'Dron regresando'],
                  ['#ef4444', 'Dron con falla'],
                  ['#60a5fa', 'Estación ocupada'],
                  ['#818cf8', 'Cola 1 (prep)'],
                  ['#fbbf24', 'Cola 2 (drones)'],
                ].map(([color, label]) => (
                  <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <div style={{ width: 10, height: 10, borderRadius: '50%', background: color }} />
                    <span style={{ color: '#64748b', fontSize: 11 }}>{label}</span>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 20, padding: 16, background: '#ffffff', borderRadius: 10, border: '1px solid #e2e8f0' }}>
                <div style={{ color: BLUE, fontSize: 12, fontWeight: 700, marginBottom: 8 }}>Flujo del Sistema</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
                  {['Llegada de pedido (Poisson)', '→', 'Cola 1 (FIFO)', '→',
                    'Estaciones de preparación (Exp)', '→', 'Cola 2 (FIFO)', '→',
                    'Drones (Uniforme ± falla Bernoulli)', '→', 'Entrega completada'].map((t, i) => (
                    <span key={i} style={{ color: t === '→' ? BLUE : '#64748b' }}>{t}</span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'metrics' && (
            <div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
                {SCENARIOS_DEF.map((s, i) => (
                  <button key={i} onClick={() => setActiveScenario(i)} style={{
                    padding: '6px 14px', borderRadius: 6,
                    border: `1px solid ${activeScenario === i ? BLUE : '#e2e8f0'}`,
                    background: activeScenario === i ? '#eff6ff' : '#ffffff',
                    color: activeScenario === i ? BLUE : '#64748b',
                    cursor: 'pointer', fontSize: 12, fontWeight: 600,
                  }}>{s.label}</button>
                ))}
              </div>
              <MetricsPanel results={results} scenario={activeScenario} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
