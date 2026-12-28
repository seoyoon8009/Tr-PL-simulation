const $ = id => document.getElementById(id);

let setupMode = 'photon'; // 'photon' | 'wave'
let afgAmp = 2.5, afgOffset = 1.25, afgDuty = 50, afgShape = 'Square';
let laser = true, output = true, kout = false, supply = false, active = false;
let showCh1 = true, showCh2 = false;
let cursorMode = false, cursors = [];
let data = [];
let lvHistData = [], lvPhdData = [];
let field = 'FREQ';
let guideEnabled = true, guideStep = 0;

const cv = $('plot'), ctx = cv.getContext('2d');
const lvHistCv = $('lvHist'), lvHistCtx = lvHistCv.getContext('2d');
const lvPhdCv = $('lvPhd'), lvPhdCtx = lvPhdCv.getContext('2d');

/* ---------- 단계별 가이드 ---------- */
function getGuideSteps() {
  if (setupMode === 'photon') {
    return [
      { title: 'PMT 5V 구동 전원 켜기', desc: '<b>PMT · DC POWER SUPPLY</b>의 <b>OUTPUT OFF</b> 버튼을 눌러 5 V 전원을 켜세요.', target: 'supply', check: () => supply },
      { title: 'Keithley Gain 1.10 V 인가', desc: '<b>Keithley 2450</b>의 <b>OUTPUT OFF</b>를 눌러 제어 전압(1.10 V)을 출력하세요.', target: 'kout', check: () => kout },
      { title: '필터 확인 (ND + Long-pass)', desc: '광자별 셋업에서는 <b>ND filter(OD 3)</b>와 <b>Long-pass filter(375 차단)</b>가 모두 켜져 있어야 합니다.', target: 'ndFilter', check: () => $('ndFilter').checked && $('lpfFilter').checked },
      { title: '오실로스코프 Run으로 파형 획득', desc: '<b>Run / Stop</b> 버튼을 눌러 1,000회 평균된 PL 감쇠 파형을 확인하세요.', target: 'run', check: () => active },
      { title: 'LabVIEW 광자 계수 측정', desc: '<b>PC_Main_PC.vi</b> 패널에서 <b>측정 시작 (PC)</b>을 눌러 히스토그램과 PHD 그래프를 확인하세요.', target: 'lvStart', check: () => lvHistData.length > 0 }
    ];
  }
  return [
    { title: 'ND 필터 제거 & Monochromator 켜기', desc: '파장별 셋업에서는 <b>ND filter를 끄고</b>, <b>Monochromator</b>를 켜세요.', target: 'mono', check: () => !$('ndFilter').checked && $('mono').checked },
    { title: 'PM100USB Power Meter 정렬', desc: '<b>PM100USB 정렬 슬라이더</b>를 움직여 전류가 최대(90%+)가 되도록 맞추세요.', target: 'alignPos', check: () => alignEfficiency() >= 0.9 },
    { title: 'PMT 5V 전원 & Keithley 1.10 V 켜기', desc: '정렬 후 PMT로 교체한 뒤 <b>5 V 전원</b>과 <b>Keithley OUTPUT</b>을 켜세요.', target: 'kout', check: () => supply && kout },
    { title: '파장 선택 (460~600 nm, 5 nm 간격)', desc: 'Detection wavelength 슬라이더로 측정할 파장을 선택하고 <b>Run / Stop</b>을 누르세요.', target: 'wave', check: () => active }
  ];
}

function updateGuide() {
  document.querySelectorAll('.guide-target').forEach(el => el.classList.remove('guide-target'));
  $('guideBar').classList.toggle('hidden', !guideEnabled);
  $('guideToggle').classList.toggle('on', guideEnabled);
  $('guideToggle').textContent = guideEnabled ? '가이드 모드 ON' : '가이드 모드 OFF';
  if (!guideEnabled) return;

  const steps = getGuideSteps();
  if (guideStep >= steps.length) guideStep = steps.length - 1;
  const s = steps[guideStep];
  $('guideStepBadge').textContent = `STEP ${guideStep + 1} / ${steps.length}`;
  $('guideTitle').textContent = s.title;
  $('guideDesc').innerHTML = s.desc;
  $('guideProgressFill').style.width = `${((guideStep + 1) / steps.length) * 100}%`;
  const targetEl = $(s.target);
  if (targetEl) targetEl.classList.add('guide-target');
}

function advanceGuideIfDone() {
  if (!guideEnabled) return;
  const steps = getGuideSteps();
  if (guideStep < steps.length - 1 && steps[guideStep].check()) {
    guideStep++;
    updateGuide();
  }
}

/* ---------- 셋업 모드 전환 ---------- */
function setSetupMode(m) {
  setupMode = m;
  guideStep = 0;
  $('modePhoton').classList.toggle('on', m === 'photon');
  $('modeWave').classList.toggle('on', m === 'wave');
  if (m === 'photon') {
    $('ndFilter').checked = true;
    $('lpfFilter').checked = true;
    $('mono').checked = false;
    $('alignBox').hidden = true;
  } else {
    $('ndFilter').checked = false;
    $('lpfFilter').checked = true;
    $('mono').checked = true;
    $('alignBox').hidden = false;
  }
  labels();
  updateGuide();
  draw();
  renderOptViewer();
}
$('modePhoton').onclick = () => setSetupMode('photon');
$('modeWave').onclick = () => setSetupMode('wave');

function alignEfficiency() {
  const pos = +$('alignPos').value;
  return Math.exp(-Math.pow((pos - 62) / 18, 2)); // 62 부근에서 최대
}

/* ---------- 라벨 업데이트 ---------- */
function labels() {
  $('supplyV').textContent = '5.00 V · ' + (supply ? 'ON' : 'OFF');
  $('pmtState').textContent = !supply
    ? 'PMT 구동 전원 꺼짐'
    : !kout ? '구동 전원 ON · 제어 전압 출력 OFF'
    : 'PMT 검출 활성 · 제어 전압 ' + (+$('gain').value / 100).toFixed(2) + ' V';

  $('freqV').textContent = (+$('freq').value).toFixed(4) + ' kHz';
  $('setV').textContent = (+$('gain').value / 100).toFixed(2) + ' V';
  $('gainV').textContent = kout ? (+$('gain').value / 100).toFixed(5) + ' V' : '-0.00000 V';
  $('kcurrent').textContent = kout ? '— nA' : '+008.157 nA';

  $('stbyLed').style.color = laser ? '#777' : '#d89b00';
  $('pulseLed').style.color = laser && $('source').value !== 'CW' ? '#16864b' : '#777';
  $('cwLed').style.color = laser && $('source').value === 'CW' ? '#16864b' : '#777';

  $('powerV').textContent = $('power').value + '%';
  $('levelV').textContent = (+$('level').value).toFixed(1) + ' V';
  $('waveV').textContent = $('wave').value + ' nm';
  $('wave').disabled = !$('mono').checked;

  const filters = [];
  if ($('mono').checked) filters.push(`Monochromator (${$('wave').value} nm)`);
  if ($('ndFilter').checked) filters.push('ND filter (OD 3)');
  if ($('lpfFilter').checked) filters.push('Long-pass filter');
  $('optpath').textContent = filters.length ? filters.join(' + ') : '필터 없음';
  $('detpath').textContent = $('mode').value === 'analog' ? 'Oscilloscope (CH1/CH2)' : 'LabVIEW (PC_Main_PC.vi)';

  // PM100USB 정렬 표시
  const eff = alignEfficiency();
  const ua = (eff * 1.85).toFixed(2);
  $('alignReadout').textContent = `전류: ${ua} μA (${Math.round(eff * 100)}%)`;
  $('alignBar').style.width = `${Math.round(eff * 100)}%`;
  $('alignBar').style.background = eff >= 0.9 ? '#66e6a1' : '#f5d64d';

  $('ch1Btn').classList.toggle('on', showCh1);
  $('ch2Btn').classList.toggle('on', showCh2);
  $('cursorBtn').classList.toggle('on', cursorMode);
}

/* ---------- 오실로스코프 파형 ---------- */
function draw() {
  const w = cv.clientWidth, h = cv.clientHeight;
  cv.width = w * devicePixelRatio;
  cv.height = h * devicePixelRatio;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);

  const L = 38, R = w - 10, T = 10, B = h - 24;
  ctx.font = '10px monospace';
  ctx.strokeStyle = '#34454e';
  for (let i = 0; i <= 10; i++) {
    const x = L + (R - L) * i / 10, y = T + (B - T) * i / 10;
    ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, B); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke();
  }

  const scale = +$('scale').value;
  const period = $('source').value === 'EXT' ? 1e6 / +$('freq').value : 25 * +$('rep').value;
  const slow = $('sample').value === 'fluor' ? 25 : 8000;
  const frac = $('sample').value === 'tadf' ? 0.22 : 0;
  const fast = $('sample').value === 'phosphor' ? 8000 : 25;
  const alignMul = setupMode === 'wave' ? alignEfficiency() : 1;
  const ndMul = $('ndFilter').checked ? 0.55 : 1.35;
  const amp = Math.pow(10, (+$('gain').value - 80) / 35) * (+$('power').value / 50) * alignMul * ndMul
    * ($('mono').checked ? 0.45 * Math.exp(-Math.pow((+$('wave').value - ($('sample').value === 'phosphor' ? 570 : 520)) / 40, 2)) : 1);
  const count = $('mode').value === 'count';
  const avg = +$('avg').value;
  const vert = +$('vertical').value * 10;

  if (showCh2 && output && $('source').value === 'EXT') {
    ctx.strokeStyle = '#24b0d6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 400; i++) {
      const t = i / 399 * scale * 10;
      const high = (t % period) < period * (afgDuty / 100);
      const x = L + i / 399 * (R - L);
      const y = high ? B - (B - T) * 0.28 : B - (B - T) * 0.08;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  data = [];
  if (showCh1) {
    ctx.strokeStyle = count ? '#66e6a1' : '#f5d64d';
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < 400; i++) {
      const t = i / 399 * scale * 10, phase = t % period;
      let signal = laser && kout && supply && $('source').value !== 'CW'
        && ($('source').value !== 'EXT' || (output && afgAmp > 0 && afgOffset + afgAmp / 2 > +$('level').value))
        ? amp * ((1 - frac) * Math.exp(-phase / fast) / (1 - Math.exp(-period / fast))
          + frac * Math.exp(-phase / slow) / (1 - Math.exp(-period / slow)))
        : 0;
      if (!$('sync').checked) signal *= 0.6 + 0.4 * Math.sin(i / 12);
      let v = Math.max(0, signal + (Math.random() - 0.5) * 0.18 / Math.sqrt(avg));
      if (!active) v = 0;

      const x = L + i / 399 * (R - L), y = B - Math.min(1, v / vert) * (B - T);
      data.push([t, v]);
      if (count) { if (i % 7 === 0) ctx.fillRect(x, y, Math.max(1, (R - L) / 60 - 1), B - y); }
      else { if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    }
    if (!count) ctx.stroke();
  }

  if (cursorMode && cursors.length) {
    ctx.strokeStyle = '#ff6b93'; ctx.setLineDash([4, 3]);
    cursors.forEach((c, idx) => {
      const cx = L + c.xNorm * (R - L);
      ctx.beginPath(); ctx.moveTo(cx, T); ctx.lineTo(cx, B); ctx.stroke();
      ctx.fillStyle = '#ff6b93'; ctx.fillText(`C${idx + 1}`, cx + 3, T + 12);
    });
    ctx.setLineDash([]);
  }

  ctx.fillStyle = '#b6c6cc';
  for (let i = 0; i <= 10; i += 2) {
    ctx.fillText(scale >= 1000 ? (i * scale / 1000) + 'us' : i * scale + 'ns', L + (R - L) * i / 10 - 10, h - 7);
  }

  $('footer').textContent = (count ? 'Photon Counting' : 'CH1 · voltage') + (showCh2 ? ' + CH2 · Trigger' : '') + ' | ' + $('scale').selectedOptions[0].text;
  $('status').textContent = active ? 'ACQUIRED · ' + (count ? 'PC' : 'CH1') : 'STOP · READY';

  if (active) {
    const a = [];
    if (!supply) a.push('PMT 5 V 구동 전원이 꺼져 있습니다.');
    if (!kout) a.push('Keithley 제어 전압 출력이 꺼져 있습니다.');
    if (!$('lpfFilter').checked) a.push('Long-pass filter가 빠져 375 nm 레이저 빛이 PMT에 들어올 위험이 있습니다.');
    if (setupMode === 'wave' && $('ndFilter').checked) a.push('파장별 셋업에서는 ND filter를 제거하세요.');
    if (setupMode === 'wave' && alignEfficiency() < 0.8) a.push('PM100USB 정렬 전류가 낮습니다.');
    if (amp > vert) a.push('신호 포화 가능성: Gain 또는 Vertical 설정을 확인하세요.');
    $('diagnosis').textContent = a.join(' ') || '모의 측정 조건이 양호합니다.';
  }
}

/* ---------- LabVIEW (PC_Main_PC.vi) 시뮬레이션 ---------- */
function runLabVIEW() {
  const frames = Math.max(10, +$('lvFrames').value || 240);
  const batches = Math.max(10, +$('lvBatches').value || 125);
  const thresh = Math.max(0, +$('lvThresh').value || 10);
  const dead = Math.max(0, +$('lvDead').value || 5);
  const gainMul = supply && kout && laser ? (+$('gain').value / 110) * (+$('power').value / 50) : 0.05;
  const scaleFactor = (frames * batches) / (240 * 125);
  const deadAtten = 1 / (1 + dead * 0.015);
  const threshPass = Math.exp(-Math.pow(Math.max(0, thresh - 18) / 42, 2));

  // 히스토그램 (-10000 ~ 40000 ns)
  lvHistData = [];
  let total = 0;
  const slow = $('sample').value === 'fluor' ? 1200 : 8000;
  for (let i = 0; i < 100; i++) {
    const t = -10000 + i * 500;
    const base = t < 0 ? 0.12 : 0.12 + 8.5 * Math.exp(-t / slow) * gainMul * threshPass * deadAtten;
    const counts = Math.max(0.1, base * (0.85 + Math.random() * 0.3) * Math.sqrt(scaleFactor));
    lvHistData.push([t, counts]);
    total += counts * 12;
  }
  total = Math.round(total);

  // PHD (0 ~ 140 mV)
  lvPhdData = [];
  for (let mv = 0; mv <= 140; mv += 2) {
    const noisePeak = 0.45 * Math.exp(-Math.pow((mv - 6) / 4.5, 2));
    const singlePhoton = 0.9 * Math.exp(-Math.pow((mv - 52) / 22, 2)) * gainMul;
    const y = (noisePeak + singlePhoton) * (0.9 + Math.random() * 0.2);
    lvPhdData.push([mv, y]);
  }

  $('lvCounts').textContent = Math.round(total / Math.max(1, batches));
  $('lvTotal').textContent = total.toLocaleString();
  $('lvBatchNum').textContent = batches;
  $('lvPerFrame').textContent = (total / frames).toFixed(2);

  drawLabVIEW();
  advanceGuideIfDone();
}

function drawLabVIEW() {
  const thresh = +$('lvThresh').value || 10;

  // 1) 히스토그램 (로그 Y축 0.1 ~ 10)
  const hw = lvHistCv.clientWidth, hh = lvHistCv.clientHeight;
  if (hw > 0) {
    lvHistCv.width = hw * devicePixelRatio; lvHistCv.height = hh * devicePixelRatio;
    lvHistCtx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    const L = 34, R = hw - 8, T = 10, B = hh - 22;
    lvHistCtx.strokeStyle = '#243a2c'; lvHistCtx.font = '10px monospace';
    for (let i = 0; i <= 5; i++) {
      const x = L + (R - L) * i / 5;
      lvHistCtx.beginPath(); lvHistCtx.moveTo(x, T); lvHistCtx.lineTo(x, B); lvHistCtx.stroke();
      lvHistCtx.fillStyle = '#9cc0a8';
      lvHistCtx.fillText((-10000 + i * 10000).toString(), x - 14, hh - 6);
    }
    [0.1, 1, 10].forEach(val => {
      const norm = (Math.log10(val) - Math.log10(0.1)) / (Math.log10(10) - Math.log10(0.1));
      const y = B - norm * (B - T);
      lvHistCtx.beginPath(); lvHistCtx.moveTo(L, y); lvHistCtx.lineTo(R, y); lvHistCtx.stroke();
      lvHistCtx.fillStyle = '#9cc0a8'; lvHistCtx.fillText(val.toString(), 4, y + 3);
    });
    if (lvHistData.length) {
      lvHistCtx.strokeStyle = '#66e6a1'; lvHistCtx.lineWidth = 1.6;
      lvHistCtx.beginPath();
      lvHistData.forEach(([t, c], i) => {
        const x = L + ((t + 10000) / 50000) * (R - L);
        const norm = Math.min(1, Math.max(0, (Math.log10(Math.max(0.1, c)) + 1) / 2));
        const y = B - norm * (B - T);
        if (i === 0) lvHistCtx.moveTo(x, y); else lvHistCtx.lineTo(x, y);
      });
      lvHistCtx.stroke();
    }
  }

  // 2) PHD (0 ~ 140 mV)
  const pw = lvPhdCv.clientWidth, ph = lvPhdCv.clientHeight;
  if (pw > 0) {
    lvPhdCv.width = pw * devicePixelRatio; lvPhdCv.height = ph * devicePixelRatio;
    lvPhdCtx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    const L = 34, R = pw - 8, T = 10, B = ph - 22;
    lvPhdCtx.strokeStyle = '#243a2c'; lvPhdCtx.font = '10px monospace';
    for (let mv = 0; mv <= 140; mv += 20) {
      const x = L + (mv / 140) * (R - L);
      lvPhdCtx.beginPath(); lvPhdCtx.moveTo(x, T); lvPhdCtx.lineTo(x, B); lvPhdCtx.stroke();
      lvPhdCtx.fillStyle = '#9cc0a8'; lvPhdCtx.fillText(mv.toString(), x - 6, ph - 6);
    }
    if (lvPhdData.length) {
      lvPhdCtx.strokeStyle = '#68d0ff'; lvPhdCtx.lineWidth = 1.6;
      lvPhdCtx.beginPath();
      lvPhdData.forEach(([mv, yVal], i) => {
        const x = L + (mv / 140) * (R - L);
        const y = B - Math.min(1, yVal / 1.1) * (B - T);
        if (i === 0) lvPhdCtx.moveTo(x, y); else lvPhdCtx.lineTo(x, y);
      });
      lvPhdCtx.stroke();
    }
    // Threshold 선
    const tx = L + (Math.min(140, Math.max(0, thresh)) / 140) * (R - L);
    lvPhdCtx.strokeStyle = '#ff6b7b'; lvPhdCtx.setLineDash([4, 3]);
    lvPhdCtx.beginPath(); lvPhdCtx.moveTo(tx, T); lvPhdCtx.lineTo(tx, B); lvPhdCtx.stroke();
    lvPhdCtx.setLineDash([]);
    lvPhdCtx.fillStyle = '#ff6b7b'; lvPhdCtx.fillText(`${thresh} mV`, tx + 3, T + 12);
  }
}

$('lvStart').onclick = runLabVIEW;
$('lvStop').onclick = () => { $('lvBatchNum').textContent = 'STOP'; };
$('lvSavePC').onclick = () => {
  if (!lvHistData.length) return alert('먼저 [측정 시작 (PC)]을 누르세요.');
  const sample = ($('lvSample').value || 'test').replace(/\s+/g, '_');
  const url = URL.createObjectURL(new Blob(['time_ns,counts\n' + lvHistData.map(x => x.join(',')).join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a'); a.href = url; a.download = `${sample}_PC.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('lvSavePHD').onclick = () => {
  if (!lvPhdData.length) return alert('먼저 [측정 시작 (PC)]을 누르세요.');
  const sample = ($('lvSample').value || 'test').replace(/\s+/g, '_');
  const url = URL.createObjectURL(new Blob(['pulse_height_mV,counts\n' + lvPhdData.map(x => x.join(',')).join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a'); a.href = url; a.download = `${sample}_PHD.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('lvThresh').addEventListener('input', drawLabVIEW);

/* ---------- 커서 & 기본 조작 이벤트 ---------- */
cv.addEventListener('click', e => {
  if (!cursorMode || !data.length) return;
  const rect = cv.getBoundingClientRect();
  const L = 38, R = rect.width - 10;
  const xNorm = Math.min(1, Math.max(0, (e.clientX - rect.left - L) / (R - L)));
  const [t, v] = data[Math.round(xNorm * (data.length - 1))];
  if (cursors.length >= 2) cursors = [];
  cursors.push({ xNorm, t, v });
  if (cursors.length === 1) $('cursorReadout').textContent = `C1: ${t >= 1000 ? (t / 1000).toFixed(2) + ' μs' : t.toFixed(0) + ' ns'}`;
  else {
    const dt = Math.abs(cursors[1].t - cursors[0].t), dv = Math.abs(cursors[1].v - cursors[0].v);
    $('cursorReadout').textContent = `Δt = ${dt >= 1000 ? (dt / 1000).toFixed(2) + ' μs' : dt.toFixed(0) + ' ns'} | ΔV = ${dv.toFixed(3)} V`;
  }
  draw();
});

document.querySelectorAll('input, select').forEach(el => {
  el.addEventListener('input', () => {
    labels();
    if (active || showCh2) draw();
    advanceGuideIfDone();
  });
});

$('guideToggle').onclick = () => { guideEnabled = !guideEnabled; updateGuide(); };
$('guidePrev').onclick = () => { if (guideStep > 0) guideStep--; updateGuide(); };
$('guideNext').onclick = () => { const steps = getGuideSteps(); if (guideStep < steps.length - 1) guideStep++; updateGuide(); };

$('run').onclick = () => { active = !active; draw(); advanceGuideIfDone(); };
$('stop').onclick = () => { active = false; $('status').textContent = 'STOP · HOLD'; };
$('single').onclick = () => { active = true; draw(); active = false; $('status').textContent = 'SINGLE · HOLD'; };
$('clear').onclick = () => { active = false; cursors = []; $('cursorReadout').textContent = ''; draw(); };
$('auto').onclick = () => { $('scale').value = '1000'; $('vertical').value = '0.2'; if (active) draw(); };

$('supply').onclick = () => { supply = !supply; $('supply').textContent = 'OUTPUT ' + (supply ? 'ON' : 'OFF'); $('supply').classList.toggle('on', supply); labels(); if (active) draw(); advanceGuideIfDone(); };
$('kout').onclick = () => { kout = !kout; $('kout').textContent = 'OUTPUT ' + (kout ? 'ON' : 'OFF'); $('kout').classList.toggle('on', kout); labels(); if (active) draw(); advanceGuideIfDone(); };
$('laser').onclick = () => { laser = !laser; $('laser').textContent = 'LASER ' + (laser ? 'ON' : 'OFF'); $('laser').classList.toggle('on', laser); labels(); if (active) draw(); advanceGuideIfDone(); };
$('output').onclick = () => { output = !output; $('output').textContent = 'OUTPUT ' + (output ? 'ON' : 'OFF'); $('output').classList.toggle('on', output); labels(); if (active || showCh2) draw(); advanceGuideIfDone(); };

$('ch1Btn').onclick = () => { showCh1 = !showCh1; labels(); draw(); };
$('ch2Btn').onclick = () => { showCh2 = !showCh2; labels(); draw(); };
$('cursorBtn').onclick = () => { cursorMode = !cursorMode; if (!cursorMode) { cursors = []; $('cursorReadout').textContent = ''; } labels(); draw(); };

$('csv').onclick = () => {
  if (!data.length || !data.some(x => x[1] > 0)) return alert('먼저 Run으로 파형을 측정하세요.');
  const url = URL.createObjectURL(new Blob(['time_ns,relative_signal\n' + data.map(x => x.join(',')).join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a'); a.href = url; a.download = 'trpl_simulated.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

document.querySelectorAll('[data-menu]').forEach(b => {
  b.addEventListener('click', () => {
    const n = b.dataset.menu;
    const fields = {
      Horizontal: '시간축 Scale은 아래 설정에서 변경합니다.',
      Vertical: '전압축 Scale은 아래 설정에서 변경합니다.',
      Acquire: 'Average 횟수는 아래에서 선택합니다 (PPT 기준 1,000회).',
      Trigger: 'Trigger 동기화 체크박스와 PDL Trigger Level을 조절하세요.',
      Cursors: cursorMode ? '커서 ON: 화면에서 두 지점을 클릭해 Δt, ΔV를 측정하세요.' : '커서 OFF',
      CH1: 'CH1 · PMT 신호', CH2: 'CH2 · Trigger 참조 구형파', CH3: '미연결', CH4: '미연결'
    };
    $('extraMenu').textContent = `${n} | ${fields[n] || ''}`;
  });
});

/* ---------- AFG / 노브 / Keithley ---------- */
function afgRefresh() {
  $('ampV').textContent = afgAmp.toFixed(3) + ' Vpp';
  $('offsetV').textContent = afgOffset.toFixed(2) + ' V';
  $('dutyV').textContent = 'DUTY ' + afgDuty + '%';
  $('shape').textContent = afgShape === 'Square' ? '▔▁▔▁ SQUARE' : '∿ ' + afgShape.toUpperCase();
  labels(); if (active || showCh2) draw();
}
document.querySelectorAll('[data-f]').forEach(b => {
  b.onclick = () => {
    field = b.dataset.f; $('entry').value = '';
    if (field === 'FUNC') { afgShape = afgShape === 'Square' ? 'Sine' : afgShape === 'Sine' ? 'Triangle' : 'Square'; afgRefresh(); }
    $('fmenu').textContent = ['FREQ', 'AMPL', 'OFST', 'DUTY'].includes(field) ? `${field} · 값 입력 후 Enter` : field === 'FUNC' ? 'FUNC · 파형 전환' : '모의 미구현';
  };
});
document.querySelectorAll('[data-digit]').forEach(b => {
  b.onclick = () => { const e = $('entry'); if (b.dataset.digit === '±') e.value = e.value.startsWith('-') ? e.value.slice(1) : '-' + e.value; else e.value += b.dataset.digit; };
});
function commit(unit) {
  const e = $('entry'); if (!e.value.trim()) return;
  let v = Number(e.value); if (field === 'FREQ' && unit === 'Hz') v /= 1000; if (!Number.isFinite(v)) return;
  if (field === 'FREQ' && v >= 0.001 && v <= 100) $('freq').value = v;
  else if (field === 'AMPL' && v >= 0 && v <= 5) afgAmp = v;
  else if (field === 'OFST' && Math.abs(v) <= 5) afgOffset = v;
  else if (field === 'DUTY' && v >= 1 && v <= 99) afgDuty = v;
  else { $('fmenu').textContent = '범위 초과 또는 미구현'; return; }
  e.value = ''; $('fmenu').textContent = `${field} · SET`; afgRefresh();
}
$('enter').onclick = () => commit();
$('hz').onclick = () => commit('Hz');
$('khz').onclick = () => { if (field === 'FREQ') commit(); else $('fmenu').textContent = 'Vrms 변환 미구현'; };
$('percent').onclick = () => { if (field === 'DUTY') commit(); };
function nudge(d) {
  $('entry').value = field === 'FREQ' ? Math.max(0.001, +$('freq').value + d * 0.1).toFixed(3) : field === 'AMPL' ? (afgAmp + d * 0.1).toFixed(2) : field === 'OFST' ? (afgOffset + d * 0.1).toFixed(2) : afgDuty + d;
  commit();
}
$('plus').onclick = () => nudge(1); $('minus').onclick = () => nudge(-1); $('afgknob').onclick = () => nudge(1);

$('sourceKnob').onclick = () => { $('source').selectedIndex = ($('source').selectedIndex + 1) % 4; $('source').dispatchEvent(new Event('input')); };
$('repKnob').onclick = () => { $('rep').selectedIndex = ($('rep').selectedIndex + 1) % 6; $('rep').dispatchEvent(new Event('input')); };
$('intKnob').onclick = () => { $('power').value = +$('power').value >= 100 ? 1 : +$('power').value + 5; $('power').dispatchEvent(new Event('input')); };

function editK() { $('kedit').hidden = false; $('kv').value = +$('gain').value / 100; $('kv').focus(); }
function applyK() {
  const v = +$('kv').value;
  if (v < 0.5 || v > 1.1 || !Number.isFinite(v)) { $('kmenu').textContent = '학습 범위 0.50–1.10 V'; return; }
  $('gain').value = Math.round(v * 100); $('gain').dispatchEvent(new Event('input'));
  $('kedit').hidden = true; $('kmenu').textContent = 'Source Voltage · SET';
}
$('kset').onclick = editK; $('kapply').onclick = applyK;
$('kknob').onclick = () => { $('gain').value = +$('gain').value >= 110 ? 50 : +$('gain').value + 1; $('gain').dispatchEvent(new Event('input')); };
document.querySelectorAll('[data-k]').forEach(b => {
  b.onclick = () => {
    const n = b.dataset.k;
    $('kmenu').textContent = ({ HOME: 'HOME · Source V / Measure I', MENU: 'MENU · Source Voltage 설정', QUICKSET: 'QUICKSET · Source V / Measure I', FUNCTION: 'FUNCTION · 고정 모의 모드', HELP: '5 V 전원과 제어 전압은 독립입니다.', TRIGGER: 'TRIGGER · 연속 측정 표시', EXIT: 'HOME · Source V / Measure I', ENTER: 'Source Voltage · SET' })[n];
    if (n === 'MENU' || n === 'QUICKSET') editK();
    if (n === 'EXIT') $('kedit').hidden = true;
    if (n === 'ENTER' && !$('kedit').hidden) applyK();
  };
});

window.addEventListener('resize', () => { if (active || showCh2) draw(); drawLabVIEW(); });
labels();
updateGuide();
draw();
drawLabVIEW();

/* ---------- 광학 구조 & 연결 맵 데이터 ---------- */
const optMapData = {
  photon: {
    title: '광학 구조 & 연결 맵 (광자별 셋업)',
    img: 'assets/setup-photon.jpg',
    nodes: [
      { id: 1, name: '375 nm 레이저', x: 28, y: 28, desc: 'PDL 800-D에서 구동되는 375 nm 펄스 레이저(900 ps) 광원입니다.', conn: 'AFG(2.5 kHz) → PDL 800-D → 레이저 → 거울(2)' },
      { id: 2, name: '거울', x: 35, y: 58, desc: '레이저 빔을 반사해 소자 지그 방향으로 정확히 보냅니다.', conn: '레이저(1) → 거울 → 소자(3)' },
      { id: 3, name: '소자 지그', x: 64, y: 36, desc: '측정할 OLED 소자입니다. 레이저가 지그 모서리에 잘 맞도록 정렬합니다.', conn: '거울(2) → 소자 → ND/LPF(4,5)' },
      { id: 4, name: 'ND filter', x: 60, y: 56, desc: '빛의 세기를 줄여 단일 광자 수준으로 감지할 수 있게 합니다.', conn: '소자(3) → ND filter → LPF(5)' },
      { id: 5, name: 'Long-pass filter', x: 64, y: 66, desc: '375 nm 레이저 반사광을 차단하고 소자의 PL만 통과시킵니다.', conn: 'ND filter(4) → LPF → PMT(6)' },
      { id: 6, name: 'PMT 검출기', x: 74, y: 52, desc: '전원 5 V, Keithley gain 1.1 V로 구동해 광신호를 전기 신호로 바꿉니다.', conn: 'LPF(5) → PMT → 오실로스코프 CH1 / LabVIEW' }
    ]
  },
  wave: {
    title: '광학 구조 & 연결 맵 (파장별 셋업)',
    img: 'assets/setup-wave.jpg',
    nodes: [
      { id: 1, name: '375 nm 레이저', x: 24, y: 26, desc: '광자별과 동일하게 375 nm 펄스 레이저를 사용합니다.', conn: 'AFG(2.5 kHz) → PDL 800-D → 레이저 → 거울(2)' },
      { id: 2, name: '거울', x: 30, y: 56, desc: '레이저 빛을 소자 방향으로 반사합니다.', conn: '레이저(1) → 거울 → 소자(3)' },
      { id: 3, name: '소자 지그', x: 60, y: 24, desc: '발광하는 OLED 소자입니다.', conn: '거울(2) → 소자 → Monochromator(4)' },
      { id: 4, name: 'Monochromator', x: 68, y: 54, desc: '원하는 파장(460~600 nm, 5 nm 간격)의 빛만 선택적으로 통과시킵니다. (ND filter 제거)', conn: '소자(3) → Monochromator → LPF(5)' },
      { id: 5, name: 'Long-pass filter', x: 60, y: 74, desc: '375 nm 레이저 빛을 차단합니다.', conn: 'Monochromator(4) → LPF → PMT(6)' },
      { id: 6, name: 'PMT / PM100USB', x: 66, y: 86, desc: '정렬 시에는 PM100USB 파워미터로 최대 전류를 맞춘 뒤 PMT로 교체합니다.', conn: 'LPF(5) → PMT → 오실로스코프 CH1' }
    ]
  }
};

let activeOptId = 1;

function renderOptViewer() {
  const cfg = optMapData[setupMode];
  $('optViewerTitle').textContent = cfg.title;
  $('optStageImg').src = cfg.img;

  const pinsEl = $('optPins');
  const linksEl = $('optLinks');
  const listEl = $('optConnList');
  pinsEl.innerHTML = '';
  linksEl.innerHTML = '';
  listEl.innerHTML = '';

  // 연결선(SVG polyline) 그리기
  const pts = cfg.nodes.map(n => `${n.x},${n.y}`).join(' ');
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  line.setAttribute('points', pts);
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', 'rgba(102, 230, 161, 0.85)');
  line.setAttribute('stroke-width', '1.2');
  line.setAttribute('stroke-dasharray', '2 1.5');
  linksEl.appendChild(line);

  cfg.nodes.forEach(n => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'opt-pin' + (n.id === activeOptId ? ' active' : '');
    btn.style.left = n.x + '%';
    btn.style.top = n.y + '%';
    btn.textContent = n.id;
    btn.onclick = () => { activeOptId = n.id; renderOptViewer(); };
    pinsEl.appendChild(btn);

    const chip = document.createElement('span');
    chip.className = 'opt-conn-chip' + (n.id === activeOptId ? ' active' : '');
    chip.textContent = `${n.id}. ${n.name}`;
    chip.onclick = () => { activeOptId = n.id; renderOptViewer(); };
    listEl.appendChild(chip);
  });

  const cur = cfg.nodes.find(n => n.id === activeOptId) || cfg.nodes[0];
  $('optDetail').innerHTML = `<b>${cur.id}. ${cur.name}</b><br>${cur.desc}<br><small><b>연결 경로:</b> ${cur.conn}</small>`;
}

renderOptViewer();

