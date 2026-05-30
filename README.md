# LimoSight / 柠息显影 Mini Program Prototype

This is a mobile-first web prototype for the competition concept:

> We are not using a camera to see breath. We are building a chemical-to-visual intelligence system that converts invisible VOC signals into an interpretable metabolic image.

## What The Demo Shows

- Animated breath cloud inside a transparent cartridge concept.
- Sensor-array-to-image transformation:
  - X-axis: sensor type.
  - Y-axis: time after exhalation.
  - Color: response intensity.
- User-facing channels:
  - Limonene.
  - Humidity.
  - Acetone.
  - Methanol.
  - Ammonia.
- AI-style output:
  - limonene absent / low / elevated / persistent.
  - screening score.
  - confidence.
  - clearance speed.
  - explanation panel.
- Scientific guardrails:
  - limonene is affected by diet and environment.
  - high humidity must be compensated.
  - this is auxiliary screening, not standalone diagnosis.

## Files

- `index.html`: mobile app structure.
- `styles.css`: visual design.
- `app.js`: simulated sensor stream, breath cloud, heatmap, inference panel.
- `real-data.js`: compact browser replay data exported from `../data_0110`.
- `../scripts/export_limosight_real_data.js`: exporter that reuses the filename label logic from `../0109.py`.

## How The Existing 0109/Data_0110 Work Helps

The previous `0109.py` code provides three useful pieces for this mini program:

- Label logic: `l`, `m`, `o`, `a`, `l+a`, `l+o`, `l+m` are parsed from filenames.
- Concentration logic: file names encode concentration values used for class and regression tasks.
- Model direction: the original code uses multi-task learning for single/mixed gas classification, detailed gas class, and concentration prediction.

The `data_0110` folder provides real sensor-response CSV traces. The current mini program uses those traces as replayable BreathPrint examples, so the visual heatmap is no longer pure simulation.

Current display mapping:

- `l` -> Limonene.
- `m` -> Methanol.
- `o` -> Acetone.
- `a` -> Ammonia.

Note: humidity is currently a display compensation proxy derived from response channels. A real device should provide a dedicated humidity sensor.

## How To Run

From this folder:

```bash
python3 -m http.server 5173
```

Open:

```text
http://localhost:5173/
```

To open on a phone, keep phone and computer on the same Wi-Fi, then open:

```text
http://<computer-local-ip>:5173/
```

## Real Device Integration Plan

Replace the simulated `sensorResponse()` function in `app.js` with live data from the cartridge:

1. Breath cartridge collects multi-channel sensor responses.
2. MCU/FPGA performs ADC sampling, baseline correction, temperature/humidity compensation.
3. Phone app receives JSON frames by Bluetooth, Wi-Fi, serial bridge, or HTTP.
4. App updates the breath cloud, heatmap, risk ring, and explanation panel in real time.

Suggested frame format:

```json
{
  "t": 2.4,
  "channels": [0.35, 0.62, 0.08, 0.05, 0.04],
  "temperature": 34.2,
  "humidity": 0.91,
  "flow": 0.73
}
```

## AI Model Roadmap

Prototype stage:

- Use simulated or standard-gas data.
- Train a small temporal CNN or MTL-CNN on sensor time windows.
- Predict gas class, limonene concentration, and confidence.

Competition stage:

- Present the heatmap as a "BreathPrint image."
- Explain that CNN/ViT can treat time-by-sensor response as an image.
- Keep clinical claim as risk screening / auxiliary assessment.

Research validation stage:

- Standard gas testing with known limonene concentration.
- Humidity stress testing.
- Interference testing with acetone, ethanol, ammonia, methanol, isoprene.
- Breath sample comparison with GC-MS or SIFT-MS.
- Clinical correlation with MELD, bilirubin, albumin, ALT/AST, FibroScan.
- External validation across users, devices, days, and sites.
