const sensorNames = ["Limonene", "Humidity", "Acetone", "Methanol", "Ammonia"];
const scenarios = [
  {
    key: "normal",
    label: "Normal",
    limonene: 0.18,
    cross: 0.25,
    humidity: 0.52,
    decay: 0.72,
    color: [67, 245, 170],
  },
  {
    key: "low",
    label: "Low trace",
    limonene: 0.42,
    cross: 0.28,
    humidity: 0.58,
    decay: 0.58,
    color: [255, 209, 102],
  },
  {
    key: "elevated",
    label: "Elevated",
    limonene: 0.82,
    cross: 0.34,
    humidity: 0.66,
    decay: 0.34,
    color: [255, 141, 77],
  },
  {
    key: "high",
    label: "High / persistent",
    limonene: 1.0,
    cross: 0.42,
    humidity: 0.7,
    decay: 0.2,
    color: [255, 77, 109],
  },
];
const realData = window.LIMOSIGHT_REAL_DATA;
const realSamples = realData?.samples || [];

const els = {
  breath: document.getElementById("breathCloud"),
  heatmap: document.getElementById("heatmap"),
  ring: document.getElementById("riskRing"),
  startBtn: document.getElementById("startBtn"),
  scenarioBtn: document.getElementById("scenarioBtn"),
  deviceStatus: document.getElementById("deviceStatus"),
  scanState: document.getElementById("scanState"),
  riskLabel: document.getElementById("riskLabel"),
  riskScore: document.getElementById("riskScore"),
  limoneneLevel: document.getElementById("limoneneLevel"),
  confidence: document.getElementById("confidence"),
  decayLabel: document.getElementById("decayLabel"),
  timeLabel: document.getElementById("timeLabel"),
  aiClass: document.getElementById("aiClass"),
  sensorBars: document.getElementById("sensorBars"),
  explanationText: document.getElementById("explanationText"),
  clearanceTag: document.getElementById("clearanceTag"),
  baselineBar: document.getElementById("baselineBar"),
  peakBar: document.getElementById("peakBar"),
  afterBar: document.getElementById("afterBar"),
  clearanceText: document.getElementById("clearanceText"),
};

const breathCtx = els.breath.getContext("2d");
const heatCtx = els.heatmap.getContext("2d");
const ringCtx = els.ring.getContext("2d");

let scenarioIndex = 0;
let scanStart = 0;
let isScanning = false;
let particles = [];
let heatHistory = [];
let latestValues = new Array(sensorNames.length).fill(0);
let latestScore = 0;
let latestConfidence = 0;
let rafId = 0;
let useRealData = realSamples.length > 0;

function clamp(value, min = 0, max = 1) {
  return Math.max(min, Math.min(max, value));
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function resizeCanvas(canvas, ctx) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  const width = Math.max(1, Math.floor(rect.width * dpr));
  const height = Math.max(1, Math.floor(rect.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
}

function scenario() {
  return useRealData ? realSamples[scenarioIndex % realSamples.length] : scenarios[scenarioIndex % scenarios.length];
}

function scenarioLabel() {
  const sc = scenario();
  return useRealData ? `Replay: ${sc.title}` : `Scenario: ${sc.label}`;
}

function buildBars() {
  els.sensorBars.innerHTML = "";
  sensorNames.forEach((name, index) => {
    const row = document.createElement("div");
    row.className = "bar-row";
    row.innerHTML = `
      <label>${name}</label>
      <div class="bar-track"><div class="bar-fill" data-index="${index}"></div></div>
      <span data-readout="${index}">0%</span>
    `;
    els.sensorBars.appendChild(row);
  });
}

function resetScan() {
  const now = performance.now();
  scanStart = now;
  heatHistory = [];
  particles = [];
  latestValues = new Array(sensorNames.length).fill(0);
  latestScore = 0;
  latestConfidence = 0;
  isScanning = true;
  els.startBtn.textContent = "Scanning...";
  els.scanState.textContent = "Capturing";
  els.deviceStatus.lastChild.textContent = useRealData ? " Real replay" : " Live stream";
}

function realResponse(t, sc) {
  const frames = sc.frames || [];
  if (!frames.length) return latestValues;
  const progress = clamp(t / 10);
  const index = Math.min(frames.length - 1, Math.floor(progress * (frames.length - 1)));
  return frames[index];
}

function sensorResponse(t, sc) {
  const inhaleRise = 1 - Math.exp(-t * 1.7);
  const breathPulse = Math.exp(-Math.max(0, t - 1.1) * sc.decay);
  const lateTail = Math.exp(-Math.max(0, t - 4.0) * (sc.decay * 0.7 + 0.08));
  const lim = clamp(sc.limonene * inhaleRise * (0.74 * breathPulse + 0.26 * lateTail));
  const humidity = clamp(sc.humidity * Math.exp(-Math.max(0, t - 0.35) * 0.12));
  const noise = (phase, amount = 0.035) => amount * (Math.sin(t * 2.7 + phase) + Math.sin(t * 5.1 + phase * 1.7)) * 0.5;
  return [
    clamp(lim * 1.0 + noise(0.1)),
    clamp(humidity + noise(3.2, 0.02)),
    clamp(sc.cross * 0.75 * inhaleRise * Math.exp(-t * 0.38) + noise(4.2)),
    clamp(sc.cross * 0.45 * inhaleRise * Math.exp(-t * 0.44) + lim * 0.08 + noise(5.1)),
    clamp(sc.cross * 0.38 * inhaleRise * Math.exp(-t * 0.32) + humidity * 0.05 + noise(6.2)),
  ];
}

function infer(values, sc, elapsed) {
  const limSignature = values[0] * 0.82 + values[3] * 0.08;
  const interference = values[1] * 0.07 + values[2] * 0.05 + values[3] * 0.04 + values[4] * 0.04;
  const persistence = clamp(1 - sc.decay);
  const raw = clamp(limSignature * 0.78 + persistence * 0.22 - interference * 0.18);
  const mature = clamp(elapsed / 8);
  const score = Math.round(clamp(raw * mature + latestScore / 100 * (1 - mature)) * 100);
  const confidence = Math.round(clamp(0.42 + mature * 0.46 - Math.abs(values[1] - 0.58) * 0.12) * 100);
  return { score, confidence };
}

function classify(score) {
  if (score < 30) return { label: "Low signal", level: "Absent / low", color: "#43f5aa", decay: "fast" };
  if (score < 58) return { label: "Trace signal", level: "Low trace", color: "#ffd166", decay: "moderate" };
  if (score < 78) return { label: "Elevated signal", level: "Elevated", color: "#ff8d4d", decay: "slow" };
  return { label: "Persistent signal", level: "High", color: "#ff4d6d", decay: "persistent" };
}

function heatColor(v) {
  const stops = [
    [7, 20, 32],
    [26, 90, 122],
    [67, 245, 170],
    [255, 209, 102],
    [255, 77, 109],
  ];
  const scaled = clamp(v) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(scaled));
  const t = scaled - i;
  const r = Math.round(mix(stops[i][0], stops[i + 1][0], t));
  const g = Math.round(mix(stops[i][1], stops[i + 1][1], t));
  const b = Math.round(mix(stops[i][2], stops[i + 1][2], t));
  return `rgb(${r},${g},${b})`;
}

function drawHeatmap() {
  resizeCanvas(els.heatmap, heatCtx);
  const rect = els.heatmap.getBoundingClientRect();
  const w = rect.width;
  const h = rect.height;
  heatCtx.clearRect(0, 0, w, h);
  heatCtx.fillStyle = "#081827";
  heatCtx.fillRect(0, 0, w, h);

  const left = 42;
  const top = 10;
  const plotW = w - left - 8;
  const plotH = h - top - 32;
  const rows = Math.max(1, heatHistory.length);
  const cellH = plotH / 80;
  const cellW = plotW / sensorNames.length;
  const start = Math.max(0, rows - 80);

  for (let r = start; r < rows; r++) {
    const row = heatHistory[r] || latestValues;
    const y = top + (r - start) * cellH;
    for (let c = 0; c < sensorNames.length; c++) {
      heatCtx.fillStyle = heatColor(row[c]);
      heatCtx.fillRect(left + c * cellW, y, cellW + 0.5, Math.max(1, cellH + 0.5));
    }
  }

  heatCtx.strokeStyle = "rgba(238,248,255,0.15)";
  heatCtx.lineWidth = 1;
  heatCtx.strokeRect(left, top, plotW, plotH);
  heatCtx.fillStyle = "rgba(238,248,255,0.58)";
  heatCtx.font = "700 9px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
  sensorNames.forEach((name, i) => {
    heatCtx.save();
    heatCtx.translate(left + i * cellW + cellW / 2, h - 12);
    heatCtx.rotate(-0.35);
    heatCtx.textAlign = "center";
    heatCtx.fillText(name.replace("-", ""), 0, 0);
    heatCtx.restore();
  });
  heatCtx.save();
  heatCtx.translate(13, top + plotH / 2);
  heatCtx.rotate(-Math.PI / 2);
  heatCtx.textAlign = "center";
  heatCtx.fillText("time", 0, 0);
  heatCtx.restore();
}

function drawRing(score, color) {
  const ctx = ringCtx;
  const canvas = els.ring;
  const size = canvas.width;
  const center = size / 2;
  const radius = 88;
  ctx.clearRect(0, 0, size, size);
  ctx.lineCap = "round";
  ctx.lineWidth = 18;
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.beginPath();
  ctx.arc(center, center, radius, 0, Math.PI * 2);
  ctx.stroke();

  const grad = ctx.createLinearGradient(40, 40, 200, 200);
  grad.addColorStop(0, "#43f5aa");
  grad.addColorStop(0.48, "#ffd166");
  grad.addColorStop(1, color);
  ctx.strokeStyle = grad;
  ctx.beginPath();
  ctx.arc(center, center, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(score / 100));
  ctx.stroke();

  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(78,230,255,0.18)";
  ctx.beginPath();
  ctx.arc(center, center, radius + 20, 0, Math.PI * 2);
  ctx.stroke();
}

function spawnParticles(sc, elapsed) {
  if (!isScanning || elapsed > 8.8) return;
  const count = Math.round(3 + (sc.limonene || 0) * 7);
  const rect = els.breath.getBoundingClientRect();
  for (let i = 0; i < count; i++) {
    particles.push({
      x: rect.width * 0.5 + (Math.random() - 0.5) * 42,
      y: rect.height * 0.78 + (Math.random() - 0.5) * 10,
      vx: (Math.random() - 0.5) * 0.65,
      vy: -1.05 - Math.random() * 1.35,
      life: 1,
      size: 16 + Math.random() * 42,
      hue: sc.color,
      wobble: Math.random() * Math.PI * 2,
    });
  }
}

function drawBreath(dt, elapsed) {
  resizeCanvas(els.breath, breathCtx);
  const rect = els.breath.getBoundingClientRect();
  const w = rect.width;
  const h = rect.height;
  const sc = scenario();
  breathCtx.clearRect(0, 0, w, h);

  const bg = breathCtx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "rgba(8,24,39,0.35)");
  bg.addColorStop(1, "rgba(4,14,23,0.82)");
  breathCtx.fillStyle = bg;
  breathCtx.fillRect(0, 0, w, h);

  spawnParticles(sc, elapsed);
  particles = particles.filter((p) => p.life > 0.02 && p.y > -80);
  particles.forEach((p) => {
    p.wobble += dt * 0.003;
    p.x += p.vx + Math.sin(p.wobble) * 0.32;
    p.y += p.vy;
    p.vy *= 0.992;
    p.life -= dt * 0.00034;
    const [r, g, b] = p.hue;
    const grad = breathCtx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
    grad.addColorStop(0, `rgba(${r},${g},${b},${0.28 * p.life})`);
    grad.addColorStop(0.42, `rgba(${r},${g},${b},${0.12 * p.life})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    breathCtx.fillStyle = grad;
    breathCtx.beginPath();
    breathCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    breathCtx.fill();
  });

  const scanY = (elapsed * 34) % h;
  breathCtx.strokeStyle = "rgba(78,230,255,0.22)";
  breathCtx.lineWidth = 1;
  breathCtx.beginPath();
  breathCtx.moveTo(0, scanY);
  breathCtx.lineTo(w, scanY);
  breathCtx.stroke();
}

function updateUi(values, score, confidence, elapsed) {
  const cls = classify(score);
  els.timeLabel.textContent = `${elapsed.toFixed(1)}s`;
  els.riskLabel.textContent = cls.label;
  els.riskScore.textContent = String(score);
  els.limoneneLevel.textContent = cls.level;
  els.confidence.textContent = `${confidence}%`;
  els.decayLabel.textContent = cls.decay;
  els.aiClass.textContent = score < 30 ? "Limonene absent / low" : score < 58 ? "Low limonene trace" : score < 78 ? "Elevated limonene pattern" : "Persistent limonene pattern";
  els.scanState.textContent = isScanning ? "Analyzing" : "Complete";
  drawRing(score, cls.color);

  values.forEach((v, i) => {
    const fill = document.querySelector(`[data-index="${i}"]`);
    const readout = document.querySelector(`[data-readout="${i}"]`);
    if (fill) {
      fill.style.width = `${Math.round(v * 100)}%`;
      fill.style.background = i === 0
        ? "linear-gradient(90deg, #43f5aa, #ffd166, #ff8d4d)"
        : "linear-gradient(90deg, #73a7ff, #4ee6ff)";
    }
    if (readout) readout.textContent = `${Math.round(v * 100)}%`;
  });

  const main = sensorNames[0];
  const secondary = sensorNames[1];
  const caution = score >= 58
    ? "The pattern is driven mainly by the limonene-sensitive channel and a slower decay tail. This should trigger follow-up testing, not a standalone diagnosis."
    : "The limonene-sensitive channel decays quickly and remains near baseline. Continue routine screening if clinically indicated.";
  els.explanationText.textContent = `${main} is the primary BreathPrint channel, while ${secondary} is used for compensation. ${caution}`;

  const baseline = 12 + (scenario().cross || 0) * 12;
  const peak = Math.max(baseline + 18, score + 10);
  const after = clamp(score / 100 * (0.35 + (1 - (scenario().decay || 0.6)) * 0.55), 0.08, 0.94) * 100;
  els.baselineBar.style.height = `${Math.round(baseline)}%`;
  els.peakBar.style.height = `${Math.round(clamp(peak / 100, 0.18, 1) * 100)}%`;
  els.afterBar.style.height = `${Math.round(after)}%`;
  els.clearanceTag.textContent = score < 30 ? "Fast decay" : score < 58 ? "Moderate" : "Slow clearance";
  els.clearanceText.textContent = score < 30 ? "returns near baseline" : score < 58 ? "watch trend" : "persistent limonene tail";
}

function tick(now) {
  const previous = tick.previous || now;
  const dt = Math.min(42, now - previous);
  tick.previous = now;

  const elapsed = isScanning ? (now - scanStart) / 1000 : 0;
  const sc = scenario();

  drawBreath(dt, elapsed);
  if (isScanning) {
    latestValues = useRealData ? realResponse(elapsed, sc) : sensorResponse(elapsed, sc);
    const inferred = infer(latestValues, sc, elapsed);
    latestScore = inferred.score;
    latestConfidence = inferred.confidence;
    if (heatHistory.length === 0 || elapsed * 10 > heatHistory.length) {
      heatHistory.push([...latestValues]);
    }
    updateUi(latestValues, latestScore, latestConfidence, elapsed);
    if (elapsed >= 10) {
      isScanning = false;
      els.startBtn.textContent = "Scan again";
      els.scanState.textContent = "Complete";
      els.deviceStatus.lastChild.textContent = useRealData ? " Real replay" : " Demo sensor";
    }
  }
  drawHeatmap();
  rafId = requestAnimationFrame(tick);
}

function cycleScenario() {
  const total = useRealData ? realSamples.length : scenarios.length;
  scenarioIndex = (scenarioIndex + 1) % total;
  els.scenarioBtn.textContent = scenarioLabel();
  if (!isScanning) {
    latestScore = 0;
    latestConfidence = 0;
    latestValues = new Array(sensorNames.length).fill(0);
    heatHistory = [];
    updateUi(latestValues, 0, 0, 0);
    drawHeatmap();
  }
}

function init() {
  buildBars();
  els.scenarioBtn.textContent = scenarioLabel();
  els.deviceStatus.lastChild.textContent = useRealData ? " Real replay" : " Demo sensor";
  els.startBtn.addEventListener("click", resetScan);
  els.scenarioBtn.addEventListener("click", cycleScenario);
  window.addEventListener("resize", () => {
    drawHeatmap();
    drawRing(latestScore, classify(latestScore).color);
  });
  drawRing(0, "#43f5aa");
  drawHeatmap();
  rafId = requestAnimationFrame(tick);
}

init();
