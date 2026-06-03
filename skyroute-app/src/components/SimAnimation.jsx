import { useEffect, useRef, useCallback } from 'react';

const W = 900, H = 420;

const STATION_POS = [
  { x: 220, y: 140 },
  { x: 220, y: 280 },
];
const DRONE_HOME = { x: 480, y: 210 };
// 5 delivery zones spread across the 2 right-side blocks (x > 445)
const DELIVERY_ZONES = [
  { x: 530, y: 52  },  // top-right — building at x=454–604, y=20–80
  { x: 827, y: 52  },  // top-right — building at x=774–880, y=20–80
  { x: 680, y: 52  },  // top-right — building at x=614–694, y=20–80
  { x: 530, y: 368 },  // bottom-right — building at x=454–604, y=330–402
  { x: 790, y: 368 },  // bottom-right — building at x=704–880, y=330–402
];
const QUEUE_ENTRY = { x: 70, y: 210 };
const QUEUE2_POS  = { x: 370, y: 210 };

function lerp(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export default function SimAnimation({ params, running, speed }) {
  const canvasRef  = useRef(null);
  const stateRef   = useRef(null);
  const rafRef     = useRef(null);
  const lastRef    = useRef(null);
  const droneImgRef  = useRef(null);
  const personImgRef = useRef(null);
  const bgImgRef     = useRef(null);

  // Load images once
  useEffect(() => {
    const drone = new Image();
    drone.src = '/drone.svg';
    drone.onload = () => { droneImgRef.current = drone; };

    const person = new Image();
    person.src = '/house.svg';
    person.onload = () => { personImgRef.current = person; };

    const bg = new Image();
    bg.src = '/warehouse_bg.svg';
    bg.onload = () => { bgImgRef.current = bg; };
  }, []);

  const initState = useCallback(() => {
    const drones = Array.from({ length: params.nDrones }, (_, i) => ({
      id: i,
      phase: 'idle',   // idle | going | returning
      pos: { ...DRONE_HOME, x: DRONE_HOME.x + (i - Math.floor(params.nDrones / 2)) * 30, y: DRONE_HOME.y + i * 22 },
      target: null,
      progress: 0,
      duration: 1,
      hasPackage: false,
    }));
    const stations = Array.from({ length: params.nStations }, (_, i) => ({
      id: i,
      busy: false,
      progress: 0,
      pos: i < 2 ? STATION_POS[i] : { x: 220, y: 140 + i * 70 },
    }));
    return {
      drones,
      stations,
      queue1: [],   // orders waiting for station
      queue2: [],   // orders waiting for drone
      orders: [],   // active order dots
      completed: 0,
      failures: 0,
      time: 0,
      nextArrival: 0,
      orderCounter: 0,
    };
  }, [params.nDrones, params.nStations]);

  useEffect(() => {
    stateRef.current = initState();
  }, [initState, params]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const SPEED = speed ?? 1;

    function spawnOrder(state) {
      const id = state.orderCounter++;
      state.orders.push({
        id,
        phase: 'arriving',
        pos: { ...QUEUE_ENTRY },
        stationIdx: null,
        droneIdx: null,
        progress: 0,
        color: `hsl(${(id * 47) % 360}, 80%, 55%)`,
      });
      // Assign to free station or queue
      const freeStation = state.stations.find(s => !s.busy);
      if (freeStation) {
        assignToStation(state, id, freeStation.id);
      } else {
        state.queue1.push(id);
      }
    }

    function assignToStation(state, orderId, stationId) {
      const order = state.orders.find(o => o.id === orderId);
      if (!order) return;
      const station = state.stations[stationId];
      station.busy = true;
      station.progress = 0;
      station.orderId = orderId;
      order.phase = 'prep';
      order.stationIdx = stationId;
      order.pos = { ...station.pos };
      order.prepDuration = (60 / params.mu) * (0.7 + Math.random() * 0.6); // sim-time completion
      order.prepStart = state.time;
      order.visualDuration = 2.5 + Math.random() * 2.0; // 2.5–4.5 real seconds for the bar
      order.visualElapsed = 0;
    }

    function finishPrep(state, stationId) {
      const station = state.stations[stationId];
      const orderId = station.orderId;
      const order = state.orders.find(o => o.id === orderId);
      station.busy = false;
      station.orderId = null;
      if (!order) return;
      order.phase = 'queue2';
      order.pos = { ...QUEUE2_POS, x: QUEUE2_POS.x, y: QUEUE2_POS.y + state.queue2.length * 16 };
      state.queue2.push(orderId);

      // Drain queue1
      if (state.queue1.length > 0) {
        const nextId = state.queue1.shift();
        assignToStation(state, nextId, stationId);
      }

      // Assign drone
      assignDroneToQueue(state);
    }

    function assignDroneToQueue(state) {
      if (state.queue2.length === 0) return;
      const freeDrone = state.drones.find(d => d.phase === 'idle');
      if (!freeDrone) return;
      const orderId = state.queue2.shift();
      const order = state.orders.find(o => o.id === orderId);
      if (!order) return;
      order.phase = 'delivering';
      order.droneIdx = freeDrone.id;
      const target = DELIVERY_ZONES[Math.floor(Math.random() * DELIVERY_ZONES.length)];
      freeDrone.phase = 'going';
      freeDrone.target = target;
      freeDrone.progress = 0;
      freeDrone.hasPackage = true;
      freeDrone.orderId = orderId;
      // visualDuration is in real seconds — completely independent of sim time
      freeDrone.visualDuration = 2.5 + Math.random() * 1.5; // 2.5–4 seconds of flight
      if (Math.random() < params.pFail) {
        freeDrone.visualDuration += 1.0; // slight extra time on failure
        freeDrone.failed = true;
        state.failures = (state.failures || 0) + 1;
      } else {
        freeDrone.failed = false;
      }
      freeDrone.startPos = { ...freeDrone.pos };
    }

    function tick(ts) {
      if (!running) { rafRef.current = requestAnimationFrame(tick); return; }
      if (!lastRef.current) lastRef.current = ts;
      const dt = Math.min((ts - lastRef.current) / 1000, 0.033); // cap at ~30fps delta, no speed factor for visuals
      lastRef.current = ts;

      const state = stateRef.current;
      state.time += dt * 60 * SPEED; // sim-minutes advance at speed factor

      // Spawn arrivals
      if (state.time >= state.nextArrival) {
        spawnOrder(state);
        const interval = (60 / params.lambda) * (0.5 + Math.random());
        state.nextArrival = state.time + interval;
      }

      // Update stations
      state.stations.forEach(station => {
        if (!station.busy) return;
        const order = state.orders.find(o => o.id === station.orderId);
        if (!order || !order.prepDuration) return;
        // Visual progress uses real seconds — stays smooth at any speed
        order.visualElapsed = (order.visualElapsed || 0) + dt;
        station.progress = Math.min(1, order.visualElapsed / order.visualDuration);
        // Only finish when both sim-time AND visual bar are complete
        const simDone    = (state.time - order.prepStart) >= order.prepDuration;
        const visualDone = order.visualElapsed >= order.visualDuration;
        if (simDone && visualDone) finishPrep(state, station.id);
      });

      // Update drones
      state.drones.forEach(drone => {
        if (drone.phase === 'idle') return;
        if (drone.phase === 'going') {
          drone.progress += (dt * SPEED) / drone.visualDuration;
          if (drone.progress >= 1) {
            drone.progress = 1;
            drone.phase = 'returning';
            drone.hasPackage = false;
            drone.returnStart = { ...drone.target };
            drone.returnProgress = 0;
            // mark order complete
            const order = state.orders.find(o => o.id === drone.orderId);
            if (order) {
              order.phase = 'done';
              state.completed++;
              assignDroneToQueue(state);
            }
          } else {
            drone.pos = lerp(drone.startPos, drone.target, drone.progress);
          }
        }
        if (drone.phase === 'returning') {
          drone.returnProgress = (drone.returnProgress || 0) + (dt * SPEED) / 2.0;
          const homePos = { x: DRONE_HOME.x + (drone.id - Math.floor(params.nDrones / 2)) * 30, y: DRONE_HOME.y + drone.id * 22 };
          if (drone.returnProgress >= 1) {
            drone.phase = 'idle';
            drone.pos = homePos;
            drone.returnProgress = 0;
            assignDroneToQueue(state);
          } else {
            drone.pos = lerp(drone.returnStart, homePos, drone.returnProgress);
          }
        }
      });

      // Remove completed orders
      state.orders = state.orders.filter(o => o.phase !== 'done');

      draw(ctx, state);
      rafRef.current = requestAnimationFrame(tick);
    }

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafRef.current);
      lastRef.current = null;
    };
  }, [running, speed, params]);

  function draw(ctx, state) {
    ctx.clearRect(0, 0, W, H);

    // Background — warehouse aerial image or fallback gradient
    if (bgImgRef.current) {
      ctx.drawImage(bgImgRef.current, 0, 0, W, H);
    } else {
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(1, '#1e293b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }

    // ── Lanes / flow arrows ──────────────────────────────────────────
    ctx.strokeStyle = 'rgba(99,102,241,0.2)';
    ctx.setLineDash([6, 8]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(100, H / 2); ctx.lineTo(W - 80, H / 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // ── Arrival source ───────────────────────────────────────────────
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = 2;
    roundRect(ctx, 20, H / 2 - 40, 80, 80, 10);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#a5b4fc';
    ctx.font = 'bold 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PEDIDOS', 60, H / 2 - 5);
    ctx.fillStyle = '#6366f1';
    ctx.font = '10px Inter, sans-serif';
    ctx.fillText(`λ=${params.lambda}/hr`, 60, H / 2 + 12);

    // ── Queue 1 ──────────────────────────────────────────────────────
    ctx.fillStyle = 'rgba(99,102,241,0.15)';
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = 1;
    roundRect(ctx, 115, H / 2 - 55, 70, 110, 8);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#a5b4fc';
    ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Cola 1', 150, H / 2 - 40);
    ctx.fillStyle = '#818cf8';
    ctx.font = 'bold 20px Inter, sans-serif';
    ctx.fillText(state.queue1.length, 150, H / 2 - 12);
    ctx.fillStyle = '#64748b';
    ctx.font = '9px Inter, sans-serif';
    ctx.fillText('en espera', 150, H / 2 + 5);

    // ── Stations ─────────────────────────────────────────────────────
    state.stations.forEach((st, i) => {
      const { x, y } = st.pos;
      ctx.fillStyle = st.busy ? '#1d4ed8' : '#1e3a5f';
      ctx.strokeStyle = st.busy ? '#60a5fa' : '#334155';
      ctx.lineWidth = 2;
      roundRect(ctx, x - 38, y - 30, 76, 60, 10);
      ctx.fill(); ctx.stroke();

      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 10px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`Estación ${i + 1}`, x, y - 13);

      if (st.busy) {
        // Progress bar
        ctx.fillStyle = '#1e3a5f';
        roundRect(ctx, x - 28, y + 2, 56, 8, 4);
        ctx.fill();
        ctx.fillStyle = '#60a5fa';
        roundRect(ctx, x - 28, y + 2, 56 * st.progress, 8, 4);
        ctx.fill();
        ctx.fillStyle = '#93c5fd';
        ctx.font = '9px Inter, sans-serif';
        ctx.fillText('preparando...', x, y + 22);
      } else {
        ctx.fillStyle = '#4ade80';
        ctx.font = '10px Inter, sans-serif';
        ctx.fillText('libre', x, y + 16);
      }
    });

    // ── Queue 2 ──────────────────────────────────────────────────────
    ctx.fillStyle = 'rgba(234,179,8,0.15)';
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 1;
    roundRect(ctx, 325, H / 2 - 55, 70, 110, 8);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Cola 2', 360, H / 2 - 40);
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 20px Inter, sans-serif';
    ctx.fillText(state.queue2.length, 360, H / 2 - 12);
    ctx.fillStyle = '#64748b';
    ctx.font = '9px Inter, sans-serif';
    ctx.fillText('en espera', 360, H / 2 + 5);

    // ── Drone hub ────────────────────────────────────────────────────
    ctx.fillStyle = 'rgba(16,185,129,0.15)';
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(DRONE_HOME.x, DRONE_HOME.y, 50, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#6ee7b7';
    ctx.font = 'bold 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DRONES', DRONE_HOME.x, DRONE_HOME.y - 32);

    // ── Delivery zones — house on top of each building block ────────
    const HS = 32;
    DELIVERY_ZONES.forEach((dz) => {
      if (personImgRef.current) {
        ctx.drawImage(personImgRef.current, dz.x - HS / 2, dz.y - HS / 2, HS, HS);
      } else {
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath(); ctx.arc(dz.x, dz.y, 10, 0, Math.PI * 2); ctx.fill();
      }
    });

    // ── Orders in queue1 (dots) ──────────────────────────────────────
    state.orders.filter(o => o.phase === 'arriving' || o.phase === 'queue1_waiting').forEach((o, i) => {
      ctx.fillStyle = o.color;
      ctx.beginPath();
      ctx.arc(135 + (i % 3) * 14, H / 2 - 25 + Math.floor(i / 3) * 14, 5, 0, Math.PI * 2);
      ctx.fill();
    });

    // ── Drones ───────────────────────────────────────────────────────
    const SIZE = 36; // render size in px
    state.drones.forEach(drone => {
      const { x, y } = drone.pos;

      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.ellipse(x, y + SIZE / 2 + 2, SIZE / 2.2, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Tint overlay via globalCompositeOperation
      ctx.save();
      ctx.translate(x, y);

      // Draw PNG/SVG drone centered
      if (droneImgRef.current) {
        // Apply color tint using multiply if failing, else normal
        if (drone.failed) {
          ctx.filter = 'sepia(1) saturate(5) hue-rotate(320deg)'; // red tint
        } else if (drone.phase !== 'idle') {
          ctx.filter = 'none';
        } else {
          ctx.filter = 'none';
        }
        ctx.drawImage(droneImgRef.current, -SIZE / 2, -SIZE / 2, SIZE, SIZE);
        ctx.filter = 'none';
      } else {
        // Fallback circle while image loads
        ctx.fillStyle = drone.phase === 'idle' ? '#10b981' : drone.failed ? '#ef4444' : '#6366f1';
        ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();
      }

      // Package box below drone when carrying
      if (drone.hasPackage) {
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = 1;
        ctx.fillRect(-6, SIZE / 2 - 2, 12, 8);
        ctx.strokeRect(-6, SIZE / 2 - 2, 12, 8);
      }

      // Status dot (top-right corner)
      const dotColor = drone.phase === 'idle' ? '#4ade80'
                     : drone.failed            ? '#ef4444'
                     : drone.phase === 'going' ? '#818cf8' : '#fb923c';
      ctx.fillStyle = dotColor;
      ctx.beginPath();
      ctx.arc(SIZE / 2 - 2, -SIZE / 2 + 2, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    });

    // ── Stats overlay ─────────────────────────────────────────────────
    ctx.fillStyle = 'rgba(15,23,42,0.75)';
    roundRect(ctx, W - 160, 10, 150, 80, 8);
    ctx.fill();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Entregados', W - 150, 30);
    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 22px Inter, sans-serif';
    ctx.fillText(state.completed, W - 150, 55);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px Inter, sans-serif';
    ctx.fillText(`Fallas: ${state.failures || 0}`, W - 150, 78);

    // Labels
    drawArrow(ctx, 100, H / 2, 115, H / 2, '#6366f1');
    drawArrow(ctx, 185, H / 2, 325, H / 2, '#6366f1');
    drawArrow(ctx, 395, H / 2, DRONE_HOME.x - 50, H / 2, '#eab308');
  }

  function drawArrow(ctx, x1, y1, x2, y2, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 5]);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.setLineDash([]);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - 8 * Math.cos(angle - 0.4), y2 - 8 * Math.sin(angle - 0.4));
    ctx.lineTo(x2 - 8 * Math.cos(angle + 0.4), y2 - 8 * Math.sin(angle + 0.4));
    ctx.closePath(); ctx.fill();
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  return (
    <canvas
      ref={canvasRef}
      width={W}
      height={H}
      style={{ width: '100%', borderRadius: 12, display: 'block' }}
    />
  );
}
