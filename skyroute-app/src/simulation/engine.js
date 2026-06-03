// Discrete-Event Simulation engine for SkyRoute Logistics

function expRandom(rate, rng) {
  return -Math.log(1 - rng()) / rate;
}
function uniformRandom(a, b, rng) {
  return a + (b - a) * rng();
}

export function runSimulation(params) {
  const {
    lambda,         // arrivals/hour
    mu,             // service rate/station/hour
    nStations,
    nDrones,
    deliveryMin,    // minutes
    deliveryMax,    // minutes
    pFail,
    failDelayMin,
    failDelayMax,
    simTime,        // minutes
  } = params;

  // seeded PRNG (simple mulberry32)
  let seed = 12345;
  const rng = () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };

  // State
  let clock = 0;
  let freeStations = nStations;
  let freeDrones = nDrones;
  let queue1 = [];   // waiting for station
  let queue2 = [];   // waiting for drone
  const events = []; // Future Event List

  // Metrics accumulators
  const metrics = {
    completed: 0,
    failures: 0,
    waitPrep: [],
    waitDrone: [],
    timeInSystem: [],
    q1History: [[0, 0]],
    q2History: [[0, 0]],
    completedHistory: [[0, 0]],
    stationBusyTime: 0,
    droneBusyTime: 0,
    // for area-under-curve queue length
    _q1Area: 0, _q2Area: 0, _prevT: 0, _curQ1: 0, _curQ2: 0,
  };

  let pidCounter = 0;
  const orders = {};

  function pushEvent(time, type, data = {}) {
    events.push({ time, type, data });
    events.sort((a, b) => a.time - b.time);
  }

  function updateQueueArea(t) {
    const dt = t - metrics._prevT;
    metrics._q1Area += metrics._curQ1 * dt;
    metrics._q2Area += metrics._curQ2 * dt;
    metrics._prevT = t;
  }

  function recordQueues(t, q1, q2) {
    updateQueueArea(t);
    metrics._curQ1 = q1;
    metrics._curQ2 = q2;
    metrics.q1History.push([t, q1]);
    metrics.q2History.push([t, q2]);
  }

  // Schedule first arrival
  pushEvent(expRandom(lambda / 60, rng), 'ARRIVAL');

  while (events.length > 0) {
    const ev = events.shift();
    if (ev.time > simTime) break;
    clock = ev.time;

    if (ev.type === 'ARRIVAL') {
      const pid = pidCounter++;
      orders[pid] = { pid, arrivalTime: clock };
      recordQueues(clock, queue1.length + 1, queue2.length);

      if (freeStations > 0) {
        freeStations--;
        orders[pid].prepStart = clock;
        const t = expRandom(mu / 60, rng);
        pushEvent(clock + t, 'PREP_DONE', { pid, duration: t });
      } else {
        orders[pid].queuedAt1 = clock;
        queue1.push(pid);
      }

      // Schedule next arrival
      pushEvent(clock + expRandom(lambda / 60, rng), 'ARRIVAL');
    }

    else if (ev.type === 'PREP_DONE') {
      const { pid } = ev.data;
      const order = orders[pid];
      metrics.stationBusyTime += clock - order.prepStart;
      order.prepDone = clock;
      metrics.waitPrep.push((order.prepStart ?? order.arrivalTime) - order.arrivalTime);

      // Release station — take next from queue1
      if (queue1.length > 0) {
        const nextPid = queue1.shift();
        orders[nextPid].prepStart = clock;
        const t = expRandom(mu / 60, rng);
        pushEvent(clock + t, 'PREP_DONE', { pid: nextPid, duration: t });
      } else {
        freeStations++;
      }

      recordQueues(clock, queue1.length, queue2.length + 1);

      // Assign drone or queue
      if (freeDrones > 0) {
        freeDrones--;
        order.droneStart = clock;
        metrics.waitDrone.push(0);
        let t = uniformRandom(deliveryMin, deliveryMax, rng);
        let failed = false;
        if (rng() < pFail) {
          t += uniformRandom(failDelayMin, failDelayMax, rng);
          failed = true;
        }
        pushEvent(clock + t, 'DELIVERY_DONE', { pid, failed, duration: t });
      } else {
        order.queuedAt2 = clock;
        queue2.push(pid);
      }
    }

    else if (ev.type === 'DELIVERY_DONE') {
      const { pid, failed } = ev.data;
      const order = orders[pid];
      metrics.droneBusyTime += clock - order.droneStart;
      if (failed) metrics.failures++;
      metrics.completed++;
      metrics.timeInSystem.push(clock - order.arrivalTime);
      metrics.completedHistory.push([clock, metrics.completed]);
      recordQueues(clock, queue1.length, queue2.length);

      // Release drone — take next from queue2
      if (queue2.length > 0) {
        const nextPid = queue2.shift();
        orders[nextPid].droneStart = clock;
        metrics.waitDrone.push(clock - orders[nextPid].queuedAt2);
        let t = uniformRandom(deliveryMin, deliveryMax, rng);
        let failed2 = false;
        if (rng() < pFail) {
          t += uniformRandom(failDelayMin, failDelayMax, rng);
          failed2 = true;
        }
        pushEvent(clock + t, 'DELIVERY_DONE', { pid: nextPid, failed: failed2, duration: t });
        recordQueues(clock, queue1.length, queue2.length);
      } else {
        freeDrones++;
      }
    }
  }

  // Final area update
  updateQueueArea(simTime);

  const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;

  return {
    completed: metrics.completed,
    failures: metrics.failures,
    throughput: metrics.completed / (simTime / 60),
    avgWaitPrep: avg(metrics.waitPrep),
    avgWaitDrone: avg(metrics.waitDrone),
    avgTimeInSystem: avg(metrics.timeInSystem),
    avgQ1: metrics._q1Area / simTime,
    avgQ2: metrics._q2Area / simTime,
    utilStations: metrics.stationBusyTime / (simTime * nStations),
    utilDrones: metrics.droneBusyTime / (simTime * nDrones),
    pctFail: metrics.completed > 0 ? 100 * metrics.failures / metrics.completed : 0,
    q1History: metrics.q1History,
    q2History: metrics.q2History,
    completedHistory: metrics.completedHistory,
  };
}
