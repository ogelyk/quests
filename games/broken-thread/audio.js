const ROOMS = {
  // Вузький довгий коридор із перехрестями
  corridor: {
    reverbSeconds: 1.5,
    decayCurve: 3.1,
    irCutoff: 2400,
    wetGain: 0.33, spread: 0.40,
    dryGain: 0.92,
    // [затримка в сек, панорама -1..1, гучність, lowpass Гц]
    reflections: [
      [0.016, -0.85, 0.34, 3400], // близька ліва стіна (флатер)
      [0.031, 0.85, 0.28, 3000],  // близька права стіна
      [0.049, -0.7, 0.2, 2500],
      [0.108, -0.95, 0.16, 1700], // ліве відгалуження перехрестя
      [0.154, 0.92, 0.13, 1450],  // праве відгалуження перехрестя
    ],
    intervalMs: [650, 1900],
  },

  // Середній зал
  hall: {
    reverbSeconds: 2.5,
    decayCurve: 2.3,
    irCutoff: 2100,
    wetGain: 0.53, spread: 0.60,
    dryGain: 0.85,
    reflections: [
      [0.042, -0.6, 0.26, 2600],
      [0.058, 0.65, 0.24, 2400],
      [0.079, -0.25, 0.18, 2000],
      [0.115, 0.4, 0.14, 1750],
    ],
    intervalMs: [650, 1700],
  },

  // Зал із прірвою
  abyss: {
    reverbSeconds: 6.4,
    decayCurve: 1.55,
    irCutoff: 1050,
    wetGain: 0.75, spread: 0.84,
    dryGain: 0.72,
    reflections: [
      [0.23, -0.5, 0.22, 1100],
      [0.37, 0.55, 0.19, 880],
      [0.54, -0.35, 0.14, 680],
    ],
    intervalMs: [1800, 4600],
  },
};

function createImpulseBuffer(ctx, { reverbSeconds, decayCurve, irCutoff }) {
  const length = Math.floor(ctx.sampleRate * reverbSeconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    const alpha = Math.min(0.99, (2 * Math.PI * irCutoff) / ctx.sampleRate);

    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, decayCurve);
      const white = Math.random() * 2 - 1;
      lp += alpha * (white - lp);
      data[i] = lp * env;
    }
  }
  return buffer;
}

const roomsByScene = new Map();
for (const [room, ids] of Object.entries({
  hall: 'fork-repeat sky-repeat shout-sky-second shout-sky-last root-repeat shout-root-second shout-root-last deja shout-sky shout-teeth shout-root crystals-light paintings paint-left paint-up paint-right chatterbox fall fork rubble root bag sky hall echo echo-secret horns bats knees breath pool',
  abyss: 'lake lake-deep ledge loop bunny dumpling somehow snag',
  corridor: 'dark-repeat teeth-repeat shout-teeth-second shout-teeth-last crystals glowworms peter-polite peter-warn peter-scared shelf crack dark dark-unlit teeth drip drip-hungry listen steps run stone spiral curve circle again slope wall back tired lunch sprint speed bait crawl shadow dead end click peter guide',
})) {
  for (const id of ids.split(' ')) roomsByScene.set(id, ROOMS[room]);
}

export function registerAudio(context, output) {
  const ctx = context;
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(output);
  const buses = new Map();
  const sources = new Set();
  let activeBus;
  let timer;
  let nextTime;
  let disposed = false;

  function start(source, time) {
    sources.add(source);
    source.onended = () => sources.delete(source);
    source.start(time);
  }

  // Кожне приміщення зберігає власне відлуння після переходу.
  function buildSceneBus(preset) {
    const input = ctx.createGain();
    const dry = ctx.createGain();
    dry.gain.value = preset.dryGain;
    input.connect(dry);
    dry.connect(master);

    const convolver = ctx.createConvolver();
    convolver.buffer = createImpulseBuffer(ctx, preset);
    const wet = ctx.createGain();
    wet.gain.value = preset.wetGain;
    input.connect(convolver);
    convolver.connect(wet);
    wet.connect(master);

    for (const [delaySec, panVal, gainVal, cutoffHz] of preset.reflections) {
      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = delaySec;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoffHz;

      const panner = ctx.createStereoPanner();
      panner.pan.value = panVal * preset.spread;

      const tapGain = ctx.createGain();
      tapGain.gain.value = gainVal * preset.wetGain;

      input.connect(delay);
      delay.connect(filter);
      filter.connect(panner);
      panner.connect(tapGain);
      tapGain.connect(master);
    }

    return { input, preset };
  }

  function playDrop() {
    const now = ctx.currentTime + 0.01;
    const dur = 0.036 + Math.random() * 0.026;
    const f0 = 620 + Math.random() * 630;
    const f1 = f0 * (1.8 + Math.random() * 0.65);
    const dropPan = (Math.random() * 2 - 1) * activeBus.preset.spread;
    const dist = Math.random() * activeBus.preset.spread;

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(dropPan, now);

    const distFilter = ctx.createBiquadFilter();
    distFilter.type = 'lowpass';
    distFilter.frequency.setValueAtTime(7400 - dist * 3400, now);

    const dropOut = ctx.createGain();
    dropOut.gain.setValueAtTime(0.32 * (1 - dist * 0.55), now);

    distFilter.connect(panner);
    panner.connect(dropOut);
    dropOut.connect(activeBus.input);

    // 1. Мікроудар об плівку води
    const hitLen = Math.floor(ctx.sampleRate * 0.014);
    const hitBuf = ctx.createBuffer(1, hitLen, ctx.sampleRate);
    const hitData = hitBuf.getChannelData(0);
    for (let i = 0; i < hitLen; i++) {
      hitData[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / hitLen, 2);
    }
    const hit = ctx.createBufferSource();
    hit.buffer = hitBuf;

    const hitBand = ctx.createBiquadFilter();
    hitBand.type = 'bandpass';
    hitBand.frequency.setValueAtTime(2200 + Math.random() * 1500, now);
    hitBand.Q.setValueAtTime(3.2, now);

    const hitGain = ctx.createGain();
    hitGain.gain.setValueAtTime(0.18, now);
    hitGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.014);

    hit.connect(hitBand);
    hitBand.connect(hitGain);
    hitGain.connect(distFilter);
    start(hit, now);

    // 2. Бульбашка Міннаерта
    const startTime = now + 0.005;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, startTime);
    osc.frequency.setTargetAtTime(f1, startTime + 0.001, 0.003);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(1, startTime + 0.0015);
    env.gain.exponentialRampToValueAtTime(0.48, startTime + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    osc.connect(env);
    env.connect(distFilter);
    start(osc, startTime);
    osc.stop(startTime + dur + 0.01);
  }

  // Час аудіоконтексту зупиняється разом із вкладкою.
  function schedule() {
    clearTimeout(timer);
    if (disposed || !activeBus || ctx.state !== 'running') return;
    if (ctx.currentTime >= nextTime) {
      playDrop();
      const [min, max] = activeBus.preset.intervalMs;
      nextTime = ctx.currentTime + (min + Math.random() * (max - min)) / 1000;
    }
    timer = setTimeout(schedule, Math.max(10, (nextTime - ctx.currentTime) * 1000));
  }

  ctx.addEventListener('statechange', schedule);
  return {
    onSceneEnter(sceneId) {
      const room = roomsByScene.get(sceneId);
      if (disposed || room === activeBus?.preset) return;
      if (!room) {
        activeBus = undefined;
        clearTimeout(timer);
        master.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
        return;
      }
      if (!buses.has(room)) buses.set(room, buildSceneBus(room));
      const enteringCave = !activeBus;
      activeBus = buses.get(room);
      if (enteringCave) {
        master.gain.setTargetAtTime(0.35, ctx.currentTime, 0.06);
        nextTime = ctx.currentTime + 0.25;
        schedule();
      }
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      ctx.removeEventListener('statechange', schedule);
      for (const source of sources) source.stop();
      sources.clear();
      master.disconnect();
      buses.clear();
      activeBus = undefined;
    },
  };
}
