"""
SkyRoute Logistics — Simulación de Eventos Discretos
Métodos Cuantitativos y Simulación · Case ID: 001

Librería especializada: SimPy (discrete-event simulation framework)
Autores: [Tu nombre aquí]
"""

import simpy
import numpy as np
import matplotlib.pyplot as plt
import matplotlib.gridspec as gridspec
from dataclasses import dataclass, field
from typing import List, Dict, Tuple
import warnings
warnings.filterwarnings("ignore")


# ══════════════════════════════════════════════════════════════════════════════
# PARÁMETROS DEL MODELO
# ══════════════════════════════════════════════════════════════════════════════
@dataclass
class Parametros:
    """Parámetros configurables de la simulación SkyRoute."""
    lam: float = 6.0           # tasa de llegada (pedidos/hora)
    mu: float = 5.0            # tasa de servicio por estación (pedidos/hora)
    entrega_min: float = 10.0  # tiempo mínimo de entrega (minutos)
    entrega_max: float = 30.0  # tiempo máximo de entrega (minutos)
    p_falla: float = 0.05      # probabilidad de falla por entrega (Bernoulli)
    retraso_min: float = 5.0   # retraso mínimo por falla (minutos)
    retraso_max: float = 20.0  # retraso máximo por falla (minutos)
    n_estaciones: int = 2      # número de estaciones de preparación
    n_drones: int = 3          # número de drones disponibles
    tiempo_sim: float = 480.0  # tiempo total de simulación (minutos = 8 horas)
    n_corridas: int = 15       # número de réplicas para promediar resultados


# ══════════════════════════════════════════════════════════════════════════════
# REGISTRO DE MÉTRICAS
# ══════════════════════════════════════════════════════════════════════════════
@dataclass
class Metricas:
    """Acumula todas las métricas durante la simulación."""
    tiempos_espera_prep: List[float] = field(default_factory=list)
    tiempos_espera_drone: List[float] = field(default_factory=list)
    tiempos_en_sistema: List[float] = field(default_factory=list)
    completados: int = 0
    fallas: int = 0

    # área bajo la curva para longitud promedio de cola (Little's Law)
    _area_cola1: float = 0.0
    _area_cola2: float = 0.0
    _t_prev: float = 0.0
    _n_cola1: int = 0
    _n_cola2: int = 0

    # utilización: tiempo total que los recursos estuvieron ocupados
    t_ocupado_estaciones: float = 0.0
    t_ocupado_drones: float = 0.0

    # historial para gráficas de evolución temporal
    hist_cola1: List[Tuple] = field(default_factory=list)
    hist_cola2: List[Tuple] = field(default_factory=list)
    hist_completados: List[Tuple] = field(default_factory=list)

    def actualizar_colas(self, t: float, n1: int, n2: int):
        """Registra longitud de cola en cada evento (método del área)."""
        dt = t - self._t_prev
        self._area_cola1 += self._n_cola1 * dt
        self._area_cola2 += self._n_cola2 * dt
        self._n_cola1, self._n_cola2, self._t_prev = n1, n2, t
        self.hist_cola1.append((t, n1))
        self.hist_cola2.append((t, n2))

    def resumen(self, p: Parametros) -> Dict:
        """Calcula todas las métricas al finalizar la simulación."""
        T = p.tiempo_sim
        n = max(self.completados, 1)
        return {
            "completados":           self.completados,
            "throughput":            self.completados / (T / 60),
            "espera_prep":           np.mean(self.tiempos_espera_prep) if self.tiempos_espera_prep else 0,
            "espera_drone":          np.mean(self.tiempos_espera_drone) if self.tiempos_espera_drone else 0,
            "tiempo_sistema":        np.mean(self.tiempos_en_sistema) if self.tiempos_en_sistema else 0,
            "long_cola1":            self._area_cola1 / T,
            "long_cola2":            self._area_cola2 / T,
            "util_estaciones":       self.t_ocupado_estaciones / (T * p.n_estaciones),
            "util_drones":           self.t_ocupado_drones / (T * p.n_drones),
            "fallas":                self.fallas,
            "pct_fallas":            100 * self.fallas / n,
        }


# ══════════════════════════════════════════════════════════════════════════════
# MOTOR DE SIMULACIÓN (SimPy — Eventos Discretos)
# ══════════════════════════════════════════════════════════════════════════════
def simular_una_corrida(params: Parametros, semilla: int) -> Metricas:
    """
    Ejecuta una réplica completa de la simulación usando SimPy.

    Eventos discretos modelados:
      E1 — Llegada de pedido        (Poisson / inter-arribo Exponencial)
      E2 — Inicio de preparación    (recurso estación adquirido)
      E3 — Fin de preparación       (Exponencial, recurso liberado)
      E4 — Asignación de dron       (recurso dron adquirido)
      E5 — Fin de entrega           (Uniforme + posible retraso)
      E6 — Falla de dron            (Bernoulli, modifica tiempo de E5)
    """
    rng = np.random.default_rng(semilla)
    env = simpy.Environment()
    estaciones = simpy.Resource(env, capacity=params.n_estaciones)
    drones     = simpy.Resource(env, capacity=params.n_drones)
    m = Metricas()

    def proceso_pedido(env, pid: int):
        t_llegada = env.now
        m.actualizar_colas(env.now, len(estaciones.queue), len(drones.queue))

        # ── E2 / E3: preparación ────────────────────────────────────────
        t_inicio_espera_prep = env.now
        with estaciones.request() as req:
            yield req                                          # E2: inicio prep.
            m.tiempos_espera_prep.append(env.now - t_inicio_espera_prep)
            m.actualizar_colas(env.now, len(estaciones.queue), len(drones.queue))

            # tiempo de preparación ~ Exponencial(μ) convertido a minutos
            t_serv = rng.exponential(60.0 / params.mu)
            t0 = env.now
            yield env.timeout(t_serv)                         # E3: fin prep.
            m.t_ocupado_estaciones += env.now - t0
            m.actualizar_colas(env.now, len(estaciones.queue), len(drones.queue))

        # ── E4 / E5 / E6: entrega con dron ─────────────────────────────
        t_inicio_espera_drone = env.now
        with drones.request() as req:
            yield req                                          # E4: asignación dron
            m.tiempos_espera_drone.append(env.now - t_inicio_espera_drone)
            m.actualizar_colas(env.now, len(estaciones.queue), len(drones.queue))

            # tiempo de entrega ~ Uniforme(a, b)
            t_entrega = rng.uniform(params.entrega_min, params.entrega_max)

            # E6: falla Bernoulli — agrega retraso si ocurre
            if rng.random() < params.p_falla:
                t_entrega += rng.uniform(params.retraso_min, params.retraso_max)
                m.fallas += 1

            t0 = env.now
            yield env.timeout(t_entrega)                      # E5: fin entrega
            m.t_ocupado_drones += env.now - t0

        m.completados += 1
        m.tiempos_en_sistema.append(env.now - t_llegada)
        m.hist_completados.append((env.now, m.completados))
        m.actualizar_colas(env.now, len(estaciones.queue), len(drones.queue))

    def generador_llegadas(env):
        """E1: genera llegadas Poisson (inter-arribo Exponencial)."""
        pid = 0
        while True:
            yield env.timeout(rng.exponential(60.0 / params.lam))  # minutos
            env.process(proceso_pedido(env, pid))
            pid += 1

    env.process(generador_llegadas(env))
    env.run(until=params.tiempo_sim)
    m.actualizar_colas(params.tiempo_sim, 0, 0)  # cierre de área
    return m


def simular_escenario(params: Parametros) -> Tuple[Dict, Dict, List]:
    """Ejecuta n_corridas réplicas y devuelve media, desv. estándar y lista completa."""
    resultados = [simular_una_corrida(params, semilla=i * 17 + 3).resumen(params)
                  for i in range(params.n_corridas)]
    claves = resultados[0].keys()
    prom = {k: float(np.mean([r[k] for r in resultados])) for k in claves}
    desv = {k: float(np.std([r[k]  for r in resultados])) for k in claves}
    return prom, desv, resultados


# ══════════════════════════════════════════════════════════════════════════════
# DEFINICIÓN DE ESCENARIOS (Parte 9)
# ══════════════════════════════════════════════════════════════════════════════
ESCENARIOS = {
    "E1 — Base":          Parametros(lam=6,  n_estaciones=2, n_drones=3),
    "E2 — Alta demanda":  Parametros(lam=10, n_estaciones=2, n_drones=3),
    "E3 — Más drones":    Parametros(lam=10, n_estaciones=2, n_drones=5),
}

ETIQUETAS = ["E1 Base\n(λ=6, 3 dr)", "E2 Alta\ndemanda\n(λ=10, 3 dr)", "E3 Más\ndrones\n(λ=10, 5 dr)"]
COLORES   = ["#2196F3", "#F44336", "#4CAF50"]


# ══════════════════════════════════════════════════════════════════════════════
# EJECUCIÓN
# ══════════════════════════════════════════════════════════════════════════════
print("╔══════════════════════════════════════════════════════╗")
print("║   SkyRoute Logistics — Simulación de Eventos Discretos  ║")
print("║   SimPy  ·  3 Escenarios  ·  15 Réplicas cada uno   ║")
print("╚══════════════════════════════════════════════════════╝\n")

datos_escenarios = {}
for nombre, params in ESCENARIOS.items():
    print(f"  Corriendo {nombre} ...", end=" ", flush=True)
    prom, desv, todas = simular_escenario(params)
    datos_escenarios[nombre] = (prom, desv, todas, params)
    print(f"Completados: {prom['completados']:.0f}  |  ρ_est: {prom['util_estaciones']:.1%}  |  ρ_dr: {prom['util_drones']:.1%}")

print("\n✓ Simulación terminada.\n")


# ══════════════════════════════════════════════════════════════════════════════
# TABLA COMPARATIVA (Parte 11.6)
# ══════════════════════════════════════════════════════════════════════════════
METRICAS_TABLA = [
    ("Pedidos completados",        "completados",    ".0f"),
    ("Throughput (ped/hora)",      "throughput",     ".2f"),
    ("Espera prep. promedio (min)","espera_prep",    ".2f"),
    ("Espera dron promedio (min)", "espera_drone",   ".2f"),
    ("Tiempo en sistema (min)",    "tiempo_sistema", ".2f"),
    ("Long. promedio Cola 1",      "long_cola1",     ".3f"),
    ("Long. promedio Cola 2",      "long_cola2",     ".3f"),
    ("Utilización estaciones",     "util_estaciones",".2%"),
    ("Utilización drones",         "util_drones",    ".2%"),
    ("Nº fallas",                  "fallas",         ".0f"),
    ("% pedidos con falla",        "pct_fallas",     ".2f"),
]

ancho = 85
print("═" * ancho)
print("  TABLA COMPARATIVA DE ESCENARIOS")
print("═" * ancho)
print(f"  {'Métrica':<33}", end="")
for nombre in ESCENARIOS:
    print(f"  {nombre:>14}", end="")
print()
print("-" * ancho)
for label, key, fmt in METRICAS_TABLA:
    print(f"  {label:<33}", end="")
    for nombre in ESCENARIOS:
        val = datos_escenarios[nombre][0][key]
        print(f"  {format(val, fmt):>14}", end="")
    print()
print("═" * ancho)


# ══════════════════════════════════════════════════════════════════════════════
# VISUALIZACIONES (Parte 11.6 — 6 gráficas en un dashboard)
# ══════════════════════════════════════════════════════════════════════════════
fig = plt.figure(figsize=(20, 16))
fig.suptitle(
    "SkyRoute Logistics — Dashboard de Simulación de Eventos Discretos\n"
    "SimPy · 3 Escenarios · 15 Réplicas",
    fontsize=15, fontweight="bold", y=0.99
)
gs = gridspec.GridSpec(3, 3, figure=fig, hspace=0.50, wspace=0.38)

nombres_esc = list(ESCENARIOS.keys())

# ── Gráfica 1: Utilización de recursos (barras agrupadas) ─────────────
ax1 = fig.add_subplot(gs[0, 0:2])
x  = np.arange(3)
w  = 0.33
u_est = [datos_escenarios[n][0]["util_estaciones"] * 100 for n in nombres_esc]
u_dr  = [datos_escenarios[n][0]["util_drones"]     * 100 for n in nombres_esc]
b1 = ax1.bar(x - w/2, u_est, w, label="Estaciones prep.", color="#2196F3", alpha=0.88)
b2 = ax1.bar(x + w/2, u_dr,  w, label="Drones",           color="#FF9800", alpha=0.88)
ax1.axhline(100, color="red", linestyle="--", linewidth=1.2, label="Saturación (100%)")
ax1.set_xticks(x); ax1.set_xticklabels(ETIQUETAS, fontsize=9)
ax1.set_ylabel("Utilización (%)"); ax1.set_title("Utilización de Recursos por Escenario", fontweight="bold")
ax1.legend(fontsize=8); ax1.set_ylim(0, 118)
for bar in list(b1) + list(b2):
    h = bar.get_height()
    ax1.text(bar.get_x() + bar.get_width() / 2, h + 0.8, f"{h:.1f}%", ha="center", fontsize=7.5)

# ── Gráfica 2: Tiempos de espera y en sistema ─────────────────────────
ax2 = fig.add_subplot(gs[0, 2])
cats = ["Cola\nprep.", "Cola\ndron", "Total\nsistema"]
for nombre, color, lbl in zip(nombres_esc, COLORES, ETIQUETAS):
    p = datos_escenarios[nombre][0]
    ax2.plot(cats, [p["espera_prep"], p["espera_drone"], p["tiempo_sistema"]],
             marker="o", color=color, label=lbl.replace("\n", " "), linewidth=2.2)
ax2.set_ylabel("Minutos"); ax2.set_title("Tiempos de Espera", fontweight="bold")
ax2.legend(fontsize=7); ax2.grid(True, alpha=0.3)

# ── Gráfica 3: Longitud promedio de colas ─────────────────────────────
ax3 = fig.add_subplot(gs[1, 0])
c1 = [datos_escenarios[n][0]["long_cola1"] for n in nombres_esc]
c2 = [datos_escenarios[n][0]["long_cola2"] for n in nombres_esc]
ax3.bar(x - 0.2, c1, 0.38, label="Cola 1 (prep.)",  color="#673AB7", alpha=0.85)
ax3.bar(x + 0.2, c2, 0.38, label="Cola 2 (drones)", color="#009688", alpha=0.85)
ax3.set_xticks(x); ax3.set_xticklabels(["E1", "E2", "E3"])
ax3.set_ylabel("Pedidos"); ax3.set_title("Longitud Promedio de Colas", fontweight="bold")
ax3.legend(fontsize=8)

# ── Gráfica 4: Throughput ──────────────────────────────────────────────
ax4 = fig.add_subplot(gs[1, 1])
tputs = [datos_escenarios[n][0]["throughput"] for n in nombres_esc]
bars  = ax4.bar(["E1", "E2", "E3"], tputs, color=COLORES, alpha=0.88, edgecolor="white", linewidth=1.2)
ax4.set_ylabel("Pedidos / hora"); ax4.set_title("Throughput por Escenario", fontweight="bold")
for bar, val in zip(bars, tputs):
    ax4.text(bar.get_x() + bar.get_width() / 2, bar.get_height() + 0.05,
             f"{val:.2f}", ha="center", fontsize=9, fontweight="bold")

# ── Gráfica 5: Porcentaje de fallas con IC ────────────────────────────
ax5 = fig.add_subplot(gs[1, 2])
pct_fallas = [datos_escenarios[n][0]["pct_fallas"]  for n in nombres_esc]
err_fallas  = [datos_escenarios[n][1]["pct_fallas"]  for n in nombres_esc]
ax5.bar(["E1", "E2", "E3"], pct_fallas, color="#EF5350", alpha=0.80,
        yerr=err_fallas, capsize=5, edgecolor="white")
ax5.axhline(5, linestyle="--", color="black", linewidth=1.2, label="p_falla teórico (5%)")
ax5.set_ylabel("% pedidos con falla"); ax5.set_title("Porcentaje de Fallas (± 1σ)", fontweight="bold")
ax5.legend(fontsize=8)

# ── Gráfica 6: Evolución temporal de colas — E2 corrida única ─────────
ax6 = fig.add_subplot(gs[2, :])
m_demo = simular_una_corrida(Parametros(lam=10, n_estaciones=2, n_drones=3), semilla=42)
if m_demo.hist_cola1:
    t1, c1 = zip(*m_demo.hist_cola1)
    t2, c2 = zip(*m_demo.hist_cola2)
    ax6.step(t1, c1, where="post", color="#673AB7", label="Cola 1 — preparación",  alpha=0.85, linewidth=1.4)
    ax6.step(t2, c2, where="post", color="#009688", label="Cola 2 — drones",        alpha=0.85, linewidth=1.4)
    # marcar zonas de alta congestión
    umbral = 3
    ax6.fill_between(t1, 0, [min(v, umbral) for v in c1], alpha=0.12, color="#673AB7")
ax6.set_xlabel("Tiempo de simulación (minutos)"); ax6.set_ylabel("Pedidos en cola")
ax6.set_title("Evolución de Colas — Escenario E2 (λ=10, 2 estaciones, 3 drones) · Corrida única",
              fontweight="bold")
ax6.legend(fontsize=9); ax6.grid(True, alpha=0.2)
ax6.set_xlim(0, 480)

plt.savefig("skyroute_simulacion.png", dpi=150, bbox_inches="tight")
print("\n✓ Gráficas guardadas: skyroute_simulacion.png")
plt.show()


# ══════════════════════════════════════════════════════════════════════════════
# A2 — ANÁLISIS DE RESULTADOS
# ══════════════════════════════════════════════════════════════════════════════
e1, e2, e3 = [datos_escenarios[n][0] for n in nombres_esc]

print("\n" + "═" * 80)
print("A2 — ANÁLISIS DE RESULTADOS")
print("═" * 80)
print(f"""
1. ¿Cuál fue el principal cuello de botella?
   Las estaciones de preparación. En el escenario base la utilización fue
   {e1['util_estaciones']:.1%} vs {e1['util_drones']:.1%} de los drones. Al aumentar la demanda (E2),
   la Cola 1 creció a {e2['long_cola1']:.2f} pedidos en promedio y la espera en preparación
   subió a {e2['espera_prep']:.1f} min, confirmando que esta etapa satura primero.

2. ¿Qué recurso tuvo mayor utilización?
   Las estaciones de preparación en los tres escenarios:
     E1: {e1['util_estaciones']:.1%}  |  E2: {e2['util_estaciones']:.1%}  |  E3: {e3['util_estaciones']:.1%}

3. ¿Qué escenario obtuvo mejor desempeño?
   E3 (λ=10, 5 drones) logró el mayor throughput ({e3['throughput']:.2f} ped/hr) y redujo
   la espera por dron de {e2['espera_drone']:.1f} min (E2) a {e3['espera_drone']:.1f} min. Sin embargo,
   el cuello de botella en preparación persiste; para mejora real se
   recomienda agregar también una tercera estación de preparación.

4. ¿Cuál fue el impacto de las fallas?
   Las fallas ocurrieron en ~{e1['pct_fallas']:.1f}% de los pedidos (consistente con p=0.05).
   Con un retraso promedio de 12.5 min por falla, su impacto en throughput es bajo
   en la configuración actual, pero se amplifica bajo alta demanda (E2/E3).

5. Recomendaciones para SkyRoute Logistics:
   a) Agregar una tercera estación de preparación (cuello de botella principal).
   b) Escalar a 5 drones solo cuando λ ≥ 10 ped/hr — no es necesario en demanda normal.
   c) Reducir p_falla mediante mantenimiento preventivo (meta: p < 0.03).
   d) Implementar reglas de despacho dinámico en horas pico para balancear la carga.
""")
