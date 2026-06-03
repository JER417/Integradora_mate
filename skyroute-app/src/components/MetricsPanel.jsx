import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer, RadialBarChart, RadialBar,
} from 'recharts';

const BLUE = '#2563eb';

function StatCard({ label, value, unit, color, sub }) {
  return (
    <div style={{
      background: '#ffffff',
      border: `1px solid #e2e8f0`,
      borderTop: `3px solid ${color}`,
      borderRadius: 10,
      padding: '14px 18px',
      minWidth: 130,
      boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
    }}>
      <div style={{ color: '#94a3b8', fontSize: 11, marginBottom: 4 }}>{label}</div>
      <div style={{ color: '#0f172a', fontSize: 26, fontWeight: 700, lineHeight: 1 }}>
        {value}
        <span style={{ fontSize: 12, color: '#94a3b8', marginLeft: 4 }}>{unit}</span>
      </div>
      {sub && <div style={{ color: '#94a3b8', fontSize: 10, marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

function UtilBar({ label, value }) {
  const color = value > 0.85 ? '#ef4444' : value > 0.65 ? '#f59e0b' : BLUE;
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
        <span style={{ color: '#475569', fontSize: 12 }}>{label}</span>
        <span style={{ color, fontSize: 12, fontWeight: 600 }}>{(value * 100).toFixed(1)}%</span>
      </div>
      <div style={{ background: '#f1f5f9', borderRadius: 4, height: 8 }}>
        <div style={{
          width: `${Math.min(value * 100, 100)}%`,
          background: color,
          height: 8, borderRadius: 4,
          transition: 'width 0.4s ease',
        }} />
      </div>
    </div>
  );
}

export default function MetricsPanel({ results, scenario }) {
  if (!results) return (
    <div style={{ color: '#94a3b8', textAlign: 'center', padding: 40 }}>
      Ejecuta una simulación para ver resultados
    </div>
  );

  const { E1, E2, E3 } = results;
  const current = scenario === 0 ? E1 : scenario === 1 ? E2 : E3;

  const compareData = [
    {
      name: 'E1 Base',
      throughput: +(E1?.throughput?.toFixed(2) ?? 0),
      waitPrep:   +(E1?.avgWaitPrep?.toFixed(1) ?? 0),
      waitDrone:  +(E1?.avgWaitDrone?.toFixed(1) ?? 0),
    },
    {
      name: 'E2 Demanda',
      throughput: +(E2?.throughput?.toFixed(2) ?? 0),
      waitPrep:   +(E2?.avgWaitPrep?.toFixed(1) ?? 0),
      waitDrone:  +(E2?.avgWaitDrone?.toFixed(1) ?? 0),
    },
    {
      name: 'E3 +Drones',
      throughput: +(E3?.throughput?.toFixed(2) ?? 0),
      waitPrep:   +(E3?.avgWaitPrep?.toFixed(1) ?? 0),
      waitDrone:  +(E3?.avgWaitDrone?.toFixed(1) ?? 0),
    },
  ];

  const queueData = (current?.q1History ?? [])
    .filter((_, i) => i % 20 === 0)
    .map(([t, v], i) => ({
      t: t.toFixed(0),
      cola1: v,
      cola2: current.q2History[Math.min(i * 20, current.q2History.length - 1)]?.[1] ?? 0,
    }));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* KPI Cards */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <StatCard label="Pedidos completados" value={current?.completed ?? '—'} color="#16a34a" />
        <StatCard label="Throughput" value={current?.throughput?.toFixed(2) ?? '—'} unit="ped/hr" color={BLUE} />
        <StatCard label="Tiempo en sistema" value={current?.avgTimeInSystem?.toFixed(1) ?? '—'} unit="min" color="#7c3aed" />
        <StatCard label="Espera preparación" value={current?.avgWaitPrep?.toFixed(1) ?? '—'} unit="min" color="#0891b2" />
        <StatCard label="Espera dron" value={current?.avgWaitDrone?.toFixed(1) ?? '—'} unit="min" color="#d97706" />
        <StatCard label="% Fallas" value={current?.pctFail?.toFixed(1) ?? '—'} unit="%" color="#dc2626" sub={`${current?.failures ?? 0} fallas totales`} />
      </div>

      {/* Utilización */}
      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 18, boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
        <div style={{ color: '#0f172a', fontSize: 13, fontWeight: 600, marginBottom: 14 }}>Utilización de Recursos</div>
        <UtilBar label="Estaciones de preparación" value={current?.utilStations ?? 0} />
        <UtilBar label="Drones" value={current?.utilDrones ?? 0} />
      </div>

      {/* Queue evolution chart */}
      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 18, boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
        <div style={{ color: '#0f172a', fontSize: 13, fontWeight: 600, marginBottom: 14 }}>Evolución de Colas (escenario actual)</div>
        <ResponsiveContainer width="100%" height={180}>
          <LineChart data={queueData} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
            <XAxis dataKey="t" tick={{ fontSize: 9, fill: '#94a3b8' }} label={{ value: 'min', position: 'insideRight', fill: '#94a3b8', fontSize: 9 }} />
            <YAxis tick={{ fontSize: 9, fill: '#94a3b8' }} />
            <Tooltip contentStyle={{ background: '#ffffff', border: '1px solid #e2e8f0', fontSize: 11, color: '#0f172a' }} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Line type="stepAfter" dataKey="cola1" stroke={BLUE} strokeWidth={2} dot={false} name="Cola 1 (prep)" />
            <Line type="stepAfter" dataKey="cola2" stroke="#0891b2" strokeWidth={2} dot={false} name="Cola 2 (drones)" />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Comparative throughput */}
      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 18, boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
        <div style={{ color: '#0f172a', fontSize: 13, fontWeight: 600, marginBottom: 14 }}>Comparativa de Escenarios</div>
        <ResponsiveContainer width="100%" height={180}>
          <BarChart data={compareData} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
            <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748b' }} />
            <YAxis tick={{ fontSize: 9, fill: '#94a3b8' }} />
            <Tooltip contentStyle={{ background: '#ffffff', border: '1px solid #e2e8f0', fontSize: 11, color: '#0f172a' }} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="throughput" fill={BLUE}    name="Throughput (ped/hr)" radius={[4, 4, 0, 0]} />
            <Bar dataKey="waitPrep"   fill="#0891b2" name="Espera prep (min)"   radius={[4, 4, 0, 0]} />
            <Bar dataKey="waitDrone"  fill="#7c3aed" name="Espera dron (min)"   radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Comparative table */}
      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 18, overflowX: 'auto', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
        <div style={{ color: '#0f172a', fontSize: 13, fontWeight: 600, marginBottom: 14 }}>Tabla Comparativa de Escenarios</div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ background: '#eff6ff', borderBottom: '2px solid #bfdbfe' }}>
              {['Métrica', 'E1 Base\n(λ=6, 3 dr)', 'E2 Alta demanda\n(λ=10, 3 dr)', 'E3 Más drones\n(λ=10, 5 dr)'].map(h => (
                <th key={h} style={{ padding: '8px 12px', textAlign: 'center', color: BLUE, whiteSpace: 'pre-line', fontSize: 11, fontWeight: 700 }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[
              ['Pedidos completados', E1?.completed, E2?.completed, E3?.completed, v => v],
              ['Throughput (ped/hr)',  E1?.throughput, E2?.throughput, E3?.throughput, v => v?.toFixed(2)],
              ['Espera prep (min)',    E1?.avgWaitPrep, E2?.avgWaitPrep, E3?.avgWaitPrep, v => v?.toFixed(1)],
              ['Espera dron (min)',    E1?.avgWaitDrone, E2?.avgWaitDrone, E3?.avgWaitDrone, v => v?.toFixed(1)],
              ['Tiempo en sistema',   E1?.avgTimeInSystem, E2?.avgTimeInSystem, E3?.avgTimeInSystem, v => v?.toFixed(1)],
              ['Long. cola 1',        E1?.avgQ1, E2?.avgQ1, E3?.avgQ1, v => v?.toFixed(2)],
              ['Long. cola 2',        E1?.avgQ2, E2?.avgQ2, E3?.avgQ2, v => v?.toFixed(2)],
              ['Util. estaciones',    E1?.utilStations, E2?.utilStations, E3?.utilStations, v => v != null ? (v * 100).toFixed(1) + '%' : '—'],
              ['Util. drones',        E1?.utilDrones, E2?.utilDrones, E3?.utilDrones, v => v != null ? (v * 100).toFixed(1) + '%' : '—'],
              ['% Fallas',            E1?.pctFail, E2?.pctFail, E3?.pctFail, v => v?.toFixed(1) + '%'],
            ].map(([label, v1, v2, v3, fmt], i) => (
              <tr key={label} style={{ background: i % 2 === 0 ? '#f8fafc' : '#ffffff', borderBottom: '1px solid #f1f5f9' }}>
                <td style={{ padding: '7px 12px', color: '#475569', fontWeight: 500 }}>{label}</td>
                {[v1, v2, v3].map((v, j) => (
                  <td key={j} style={{ padding: '7px 12px', textAlign: 'center', fontWeight: 600, color: v == null ? '#cbd5e1' : '#0f172a' }}>
                    {v != null ? fmt(v) : '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
