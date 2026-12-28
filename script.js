const $ = id => document.getElementById(id);

let afgAmp = 2.5, afgOffset = 1.25, afgDuty = 50, afgShape = 'Square';
let laser = true, output = true, kout = false, supply = false, active = false;
let showCh1 = true, showCh2 = false;
let cursorMode = false, cursors = []; // [{xNorm, t, v}]
let data = [];
let field = 'FREQ';
let guideEnabled = true, guideStep = 0;

const cv = $('plot');
const ctx = cv.getContext('2d');

/* ---------- 단계별 가이드 데이터 ---------- */
const guideSteps = [
  {
    title: 'PMT 5V 구동 전원 켜기',
    desc: '먼저 <b>PMT · DC POWER SUPPLY</b>의 <b>OUTPUT OFF</b> 버튼을 눌러 검출기에 5 V 구동 전원을 공급하세요.',
    target: 'supply',
    check: () => supply
  },
  {
    title: 'Keithley 제어 전압(Gain) 인가',
    desc: '<b>Keithley 2450</b>의 <b>OUTPUT OFF</b> 버튼을 눌러 PMT 제어 전압(0.80 V)을 출력하세요.',
    target: 'kout',
    check: () => kout
  },
  {
    title: 'AFG 함수 발생기 & 레이저 출력 확인',
    desc: '<b>AFG-2105</b>의 <b>OUTPUT</b>과 <b>PDL 800-D</b>의 <b>LASER</b>가 모두 ON 상태인지 확인하세요.',
    target: 'laser',
    check: () => output && laser
  },
  {
    title: '오실로스코프 Run으로 파형 획득',
    desc: '오실로스코프 오른쪽 상단의 <b>Run / Stop</b> 버튼을 눌러 Tr-PL 감쇠 파형을 측정하세요.',
    target: 'run',
    check: () => active
  },
  {
    title: '시간축(ns/μs)과 CH2 Trigger 확인',
    desc: '<b>Horizontal</b>을 100 ns/div나 10 μs/div로 바꾸어 보고, <b>2 (Trig)</b> 버튼을 눌러 AFG 동기화 구형파를 확인해 보세요.',
    target: 'ch2Btn',
    check: () => showCh2
  },
  {
    title: 'Cursors로 수명(Δt) 측정하기',
    desc: '<b>Cursors</b> 버튼을 누른 뒤 오실로스코프 화면에서 두 지점을 클릭해 시간 차이(Δt)를 직접 재보세요!',
    target: 'cursorBtn',
    check: () => cursors.length === 2
  }
];

function updateGuide() {
  document.querySelectorAll('.guide-target').forEach(el => el.classList.remove('guide-target'));
  $('guideBar').classList.toggle('hidden', !guideEnabled);
  $('guideToggle').classList.toggle('on', guideEnabled);
  $('guideToggle').textContent = guideEnabled ? '가이드 모드 ON' : '가이드 모드 OFF';
  if (!guideEnabled) return;

  const s = guideSteps[guideStep];
  $('guideStepBadge').textContent = `STEP ${guideStep + 1} / ${guideSteps.length}`;
  $('guideTitle').textContent = s.title;
  $('guideDesc').innerHTML = s.desc;
  $('guideProgressFill').style.width = `${((guideStep + 1) / guideSteps.length) * 100}%`;
  const targetEl = $(s.target);
  if (targetEl) targetEl.classList.add('guide-target');
}

function advanceGuideIfDone() {
  if (!guideEnabled) return;
  if (guideStep < guideSteps.length - 1 && guideSteps[guideStep].check()) {
    guideStep++;
    updateGuide();
  }
}

$('guideToggle').onclick = () => {
  guideEnabled = !guideEnabled;
  updateGuide();
};
$('guidePrev').onclick = () => {
  if (guideStep > 0) guideStep--;
  updateGuide();
};
$('guideNext').onclick = () => {
  if (guideStep < guideSteps.length - 1) guideStep++;
  updateGuide();
};

/* ---------- 라벨 업데이트 ---------- */
function labels() {
  $('supplyV').textContent = '5.00 V · ' + (supply ? 'ON' : 'OFF');
  $('pmtState').textContent = !supply
    ? 'PMT 구동 전원 꺼짐'
    : !kout
    ? '구동 전원 ON · 제어 전압 출력 OFF'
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

  $('optpath').textContent = $('mono').checked ? 'Monochromator' : 'LPF';
  $('detpath').textContent = $('mode').value === 'analog' ? 'Oscilloscope' : 'TCSPC';

  $('ch1Btn').classList.toggle('on', showCh1);
  $('ch2Btn').classList.toggle('on', showCh2);
  $('cursorBtn').classList.toggle('on', cursorMode);
}

/* ---------- 파형 그리기 ---------- */
function draw() {
  const w = cv.clientWidth, h = cv.clientHeight;
  cv.width = w * devicePixelRatio;
  cv.height = h * devicePixelRatio;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);

  const L = 38, R = w - 10, T = 10, B = h - 24;
  ctx.font = '10px monospace';

  // 배경 그리드
  ctx.strokeStyle = '#34454e';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 10; i++) {
    const x = L + (R - L) * i / 10;
    const y = T + (B - T) * i / 10;
    ctx.beginPath();
    ctx.moveTo(x, T); ctx.lineTo(x, B);
    ctx.moveTo(L, y); ctx.lineTo(R, y);
    ctx.stroke();
  }

  const scale = +$('scale').value;
  const period = $('source').value === 'EXT' ? 1e6 / +$('freq').value : 25 * +$('rep').value;
  const slow = $('sample').value === 'fluor' ? 25 : 8000;
  const frac = $('sample').value === 'tadf' ? 0.22 : 0;
  const fast = $('sample').value === 'phosphor' ? 8000 : 25;
  const amp = Math.pow(10, (+$('gain').value - 80) / 35)
    * (+$('power').value / 50)
    * ($('mono').checked ? 0.35 * Math.exp(-Math.pow((+$('wave').value - ($('sample').value === 'phosphor' ? 570 : 520)) / 45, 2)) : 1);
  const count = $('mode').value === 'count';
  const avg = +$('avg').value;
  const vert = +$('vertical').value * 10;

  // CH2 (Trigger 구형파)
  if (showCh2 && output && $('source').value === 'EXT') {
    ctx.strokeStyle = '#24b0d6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 400; i++) {
      const t = i / 399 * scale * 10;
      const phase = t % period;
      const high = phase < period * (afgDuty / 100);
      const x = L + i / 399 * (R - L);
      const y = high ? B - (B - T) * 0.28 : B - (B - T) * 0.08;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // CH1 (PMT / TCSPC 신호)
  data = [];
  if (showCh1) {
    ctx.strokeStyle = count ? '#66e6a1' : '#f5d64d';
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < 400; i++) {
      const t = i / 399 * scale * 10;
      const phase = t % period;
      let signal = laser && kout && supply && $('source').value !== 'CW'
        && ($('source').value !== 'EXT' || (output && afgAmp > 0 && afgOffset + afgAmp / 2 > +$('level').value))
        ? amp * ((1 - frac) * Math.exp(-phase / fast) / (1 - Math.exp(-period / fast))
          + frac * Math.exp(-phase / slow) / (1 - Math.exp(-period / slow)))
        : 0;
      if (!$('sync').checked) signal *= 0.6 + 0.4 * Math.sin(i / 12);
      let v = Math.max(0, signal + (Math.random() - 0.5) * 0.18 / Math.sqrt(avg));
      if (!active) v = 0;

      const x = L + i / 399 * (R - L);
      const y = B - Math.min(1, v / vert) * (B - T);
      data.push([t, v]);

      if (count) {
        if (i % 7 === 0) ctx.fillRect(x, y, Math.max(1, (R - L) / 60 - 1), B - y);
      } else {
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    }
    if (!count) ctx.stroke();
  }

  // 커서 표시
  if (cursorMode && cursors.length) {
    ctx.strokeStyle = '#ff6b93';
    ctx.setLineDash([4, 3]);
    cursors.forEach((c, idx) => {
      const cx = L + c.xNorm * (R - L);
      ctx.beginPath();
      ctx.moveTo(cx, T);
      ctx.lineTo(cx, B);
      ctx.stroke();
      ctx.fillStyle = '#ff6b93';
      ctx.fillText(`C${idx + 1}`, cx + 3, T + 12);
    });
    ctx.setLineDash([]);
  }

  // 시간축 라벨
  ctx.fillStyle = '#b6c6cc';
  for (let i = 0; i <= 10; i += 2) {
    const label = scale >= 1000 ? (i * scale / 1000) + 'us' : (i * scale) + 'ns';
    ctx.fillText(label, L + (R - L) * i / 10 - 10, h - 7);
  }

  $('footer').textContent = (count ? 'Relative counts' : 'CH1 · voltage')
    + (showCh2 ? ' + CH2 · Trigger' : '')
    + ' | ' + $('scale').selectedOptions[0].text;
  $('status').textContent = active ? 'ACQUIRED · ' + (count ? 'TCSPC' : 'CH1') : 'STOP · READY';

  // 진단 메시지
  if (active) {
    const a = [];
    if (!supply) a.push('PMT 5 V 구동 전원이 꺼져 있습니다.');
    if (!kout) a.push('Keithley 제어 전압 출력이 꺼져 있습니다.');
    if (!laser || ($('source').value === 'EXT' && !output)) a.push('레이저 또는 함수 발생기 출력이 꺼져 있습니다.');
    if (!$('sync').checked) a.push('Trigger 동기화가 필요합니다.');
    if (period < 5 * slow) a.push('펄스 간격이 짧아 발광 중첩 가능성이 있습니다.');
    if (scale * 10 < 3 * slow) a.push('시간축이 짧아 느린 감쇠가 잘리지 않는지 확인하세요.');
    if (supply && kout && amp > vert) a.push('신호 포화 가능성: Gain 또는 Vertical 설정을 확인하세요.');
    if (amp < 0.08) a.push('신호가 약합니다. 파장 또는 Gain을 확인하세요.');
    $('diagnosis').textContent = a.join(' ') || '모의 측정 조건이 양호합니다.';
  }
}

/* ---------- 커서 클릭 이벤트 ---------- */
cv.addEventListener('click', e => {
  if (!cursorMode || !data.length) return;
  const rect = cv.getBoundingClientRect();
  const L = 38, R = rect.width - 10;
  const xNorm = Math.min(1, Math.max(0, (e.clientX - rect.left - L) / (R - L)));
  const idx = Math.round(xNorm * (data.length - 1));
  const [t, v] = data[idx];

  if (cursors.length >= 2) cursors = [];
  cursors.push({ xNorm, t, v });

  if (cursors.length === 1) {
    $('cursorReadout').textContent = `C1: ${t >= 1000 ? (t / 1000).toFixed(2) + ' μs' : t.toFixed(0) + ' ns'}`;
  } else {
    const dt = Math.abs(cursors[1].t - cursors[0].t);
    const dv = Math.abs(cursors[1].v - cursors[0].v);
    $('cursorReadout').textContent = `Δt = ${dt >= 1000 ? (dt / 1000).toFixed(2) + ' μs' : dt.toFixed(0) + ' ns'} | ΔV = ${dv.toFixed(3)} V`;
    advanceGuideIfDone();
  }
  draw();
});

/* ---------- 기본 컨트롤 이벤트 ---------- */
document.querySelectorAll('input, select').forEach(el => {
  el.addEventListener('input', () => {
    labels();
    if (active || showCh2) draw();
  });
});

$('run').onclick = () => {
  active = !active;
  draw();
  advanceGuideIfDone();
};
$('stop').onclick = () => {
  active = false;
  $('status').textContent = 'STOP · HOLD';
};
$('single').onclick = () => {
  active = true;
  draw();
  active = false;
  $('status').textContent = 'SINGLE · HOLD';
};
$('clear').onclick = () => {
  active = false;
  cursors = [];
  $('cursorReadout').textContent = '';
  draw();
};
$('auto').onclick = () => {
  $('scale').value = '1000';
  $('vertical').value = '0.2';
  if (active) draw();
};

$('supply').onclick = () => {
  supply = !supply;
  $('supply').textContent = 'OUTPUT ' + (supply ? 'ON' : 'OFF');
  $('supply').classList.toggle('on', supply);
  labels();
  if (active) draw();
  advanceGuideIfDone();
};
$('kout').onclick = () => {
  kout = !kout;
  $('kout').textContent = 'OUTPUT ' + (kout ? 'ON' : 'OFF');
  $('kout').classList.toggle('on', kout);
  labels();
  if (active) draw();
  advanceGuideIfDone();
};
$('laser').onclick = () => {
  laser = !laser;
  $('laser').textContent = 'LASER ' + (laser ? 'ON' : 'OFF');
  $('laser').classList.toggle('on', laser);
  labels();
  if (active) draw();
  advanceGuideIfDone();
};
$('output').onclick = () => {
  output = !output;
  $('output').textContent = 'OUTPUT ' + (output ? 'ON' : 'OFF');
  $('output').classList.toggle('on', output);
  labels();
  if (active || showCh2) draw();
  advanceGuideIfDone();
};

$('ch1Btn').onclick = () => {
  showCh1 = !showCh1;
  labels();
  draw();
};
$('ch2Btn').onclick = () => {
  showCh2 = !showCh2;
  labels();
  draw();
  advanceGuideIfDone();
};
$('cursorBtn').onclick = () => {
  cursorMode = !cursorMode;
  if (!cursorMode) {
    cursors = [];
    $('cursorReadout').textContent = '';
  }
  labels();
  draw();
};

$('csv').onclick = () => {
  if (!data.length || !data.some(x => x[1] > 0)) {
    alert('먼저 Run으로 파형을 측정하세요.');
    return;
  }
  const url = URL.createObjectURL(
    new Blob(['time_ns,relative_signal\n' + data.map(x => x.join(',')).join('\n')], { type: 'text/csv' })
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'trpl_simulated.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/* ---------- 오실로스코프 메뉴 ---------- */
const menu = $('extraMenu');
document.querySelectorAll('[data-menu]').forEach(b => {
  b.addEventListener('click', () => {
    const n = b.dataset.menu;
    const fields = {
      Horizontal: '시간축 Scale은 아래 설정에서 변경합니다.',
      Vertical: '전압축 Scale은 아래 설정에서 변경합니다.',
      Acquire: 'Average 횟수는 아래에서 선택합니다. 횟수가 높을수록 노이즈가 줄어듭니다.',
      Trigger: 'Trigger 동기화 체크박스와 PDL Trigger Level을 조절하세요.',
      Cursors: cursorMode ? '커서 ON: 화면에서 두 지점을 클릭해 Δt, ΔV를 측정하세요.' : '커서 OFF',
      CH1: 'CH1 · PMT 검출 신호 (' + (showCh1 ? '표시 중' : '숨김') + ')',
      CH2: 'CH2 · AFG Trigger 참조 구형파 (' + (showCh2 ? '표시 중' : '숨김') + ')',
      CH3: 'CH3 · 미연결',
      CH4: 'CH4 · 미연결'
    };
    menu.textContent = `${n} | ${fields[n] || ''}`;
  });
});

/* ---------- AFG 조작 ---------- */
function afgRefresh() {
  $('ampV').textContent = afgAmp.toFixed(3) + ' Vpp';
  $('offsetV').textContent = afgOffset.toFixed(2) + ' V';
  $('dutyV').textContent = 'DUTY ' + afgDuty + '%';
  $('shape').textContent = afgShape === 'Square' ? '▔▁▔▁ SQUARE' : '∿ ' + afgShape.toUpperCase();
  labels();
  if (active || showCh2) draw();
}

document.querySelectorAll('[data-f]').forEach(b => {
  b.onclick = () => {
    field = b.dataset.f;
    $('entry').value = '';
    if (field === 'FUNC') {
      afgShape = afgShape === 'Square' ? 'Sine' : afgShape === 'Sine' ? 'Triangle' : 'Square';
      afgRefresh();
    }
    $('fmenu').textContent = ['FREQ', 'AMPL', 'OFST', 'DUTY'].includes(field)
      ? `${field} · 값 입력 후 Enter`
      : field === 'FUNC' ? 'FUNC · 파형 전환' : '이 메뉴는 모의 미구현';
  };
});

document.querySelectorAll('[data-digit]').forEach(b => {
  b.onclick = () => {
    const e = $('entry');
    if (b.dataset.digit === '±') e.value = e.value.startsWith('-') ? e.value.slice(1) : '-' + e.value;
    else e.value += b.dataset.digit;
  };
});

function commit(unit) {
  const e = $('entry');
  if (!e.value.trim()) return;
  let v = Number(e.value);
  if (field === 'FREQ' && unit === 'Hz') v /= 1000;
  if (!Number.isFinite(v)) return;
  if (field === 'FREQ' && v >= 0.001 && v <= 100) $('freq').value = v;
  else if (field === 'AMPL' && v >= 0 && v <= 5) afgAmp = v;
  else if (field === 'OFST' && Math.abs(v) <= 5) afgOffset = v;
  else if (field === 'DUTY' && v >= 1 && v <= 99) afgDuty = v;
  else {
    $('fmenu').textContent = '학습 범위 초과 또는 미구현 메뉴';
    return;
  }
  e.value = '';
  $('fmenu').textContent = `${field} · SET`;
  afgRefresh();
}

$('enter').onclick = () => commit();
$('hz').onclick = () => commit('Hz');
$('khz').onclick = () => { if (field === 'FREQ') commit(); else $('fmenu').textContent = 'Vrms 변환 미구현'; };
$('percent').onclick = () => { if (field === 'DUTY') commit(); };

function nudge(d) {
  $('entry').value = field === 'FREQ'
    ? Math.max(0.001, +$('freq').value + d * 0.1).toFixed(3)
    : field === 'AMPL' ? (afgAmp + d * 0.1).toFixed(2)
    : field === 'OFST' ? (afgOffset + d * 0.1).toFixed(2)
    : afgDuty + d;
  commit();
}
$('plus').onclick = () => nudge(1);
$('minus').onclick = () => nudge(-1);
$('afgknob').onclick = () => nudge(1);

/* ---------- 노브 & Keithley 설정 ---------- */
$('sourceKnob').onclick = () => {
  $('source').selectedIndex = ($('source').selectedIndex + 1) % 4;
  $('source').dispatchEvent(new Event('input'));
};
$('repKnob').onclick = () => {
  $('rep').selectedIndex = ($('rep').selectedIndex + 1) % 6;
  $('rep').dispatchEvent(new Event('input'));
};
$('intKnob').onclick = () => {
  $('power').value = +$('power').value >= 100 ? 1 : +$('power').value + 5;
  $('power').dispatchEvent(new Event('input'));
};

function editK() {
  $('kedit').hidden = false;
  $('kv').value = +$('gain').value / 100;
  $('kv').focus();
}
function applyK() {
  const v = +$('kv').value;
  if (v < 0.5 || v > 1.1 || !Number.isFinite(v)) {
    $('kmenu').textContent = '학습 범위 0.50–1.10 V';
    return;
  }
  $('gain').value = Math.round(v * 100);
  $('gain').dispatchEvent(new Event('input'));
  $('kedit').hidden = true;
  $('kmenu').textContent = 'Source Voltage · SET';
}
$('kset').onclick = editK;
$('kapply').onclick = applyK;
$('kknob').onclick = () => {
  $('gain').value = +$('gain').value >= 110 ? 50 : +$('gain').value + 1;
  $('gain').dispatchEvent(new Event('input'));
};
document.querySelectorAll('[data-k]').forEach(b => {
  b.onclick = () => {
    const n = b.dataset.k;
    $('kmenu').textContent = ({
      HOME: 'HOME · Source V / Measure I',
      MENU: 'MENU · Source Voltage 설정',
      QUICKSET: 'QUICKSET · Source V / Measure I',
      FUNCTION: 'FUNCTION · Source Voltage / Measure Current (고정)',
      HELP: '5 V 구동 전원과 제어 전압은 독립입니다.',
      TRIGGER: 'TRIGGER · 연속 측정 표시 (모의)',
      EXIT: 'HOME · Source V / Measure I',
      ENTER: 'Source Voltage · SET'
    })[n];
    if (n === 'MENU' || n === 'QUICKSET') editK();
    if (n === 'EXIT') $('kedit').hidden = true;
    if (n === 'ENTER' && !$('kedit').hidden) applyK();
  };
});

window.addEventListener('resize', () => { if (active || showCh2) draw(); });
labels();
updateGuide();
draw();
