const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
const bestEl = document.getElementById('best');
const dialogEl = document.getElementById('dialog');
const statusTag = document.getElementById('status-tag');
const locTitle = document.getElementById('loc-title');
const choiceOverlay = document.getElementById('choice-overlay');

let running = false, inChoice = false, transition = null;
let score = 0, speed = 6.0, frame = 0, hasBulb = true, worldLit = false, currentLoc = '';
let best = parseInt(localStorage.getItem('oneshot_best') || '0', 10);
let soundOn = true, bgmOn = true, jumpHeld = false;
bestEl.textContent = String(best).padStart(5, '0');

const customNikoImg = new Image();
customNikoImg.src = 'img/niko.png';

const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
const customTracks = {};
const trackNames = Array.of('barrens', 'glen', 'refuge', 'tower', 'lit');
trackNames.forEach(name => {
  const a = new Audio(`music/${name}.mp3`);
  a.loop = true; a.volume = 0.45;
  a.addEventListener('canplaythrough', () => { customTracks[name] = a; });
});

let activeCustomAudio = null, synthTimer = null, synthStep = 0, currentMusicBiome = '';
const melodies = {
  barrens: Array.of(220, 261.6, 329.6, 293.7, 220, 196, 246.9, 261.6),
  glen:    Array.of(329.6, 392, 493.9, 587.3, 493.9, 392, 440, 392),
  refuge:  Array.of(261.6, 311.1, 392, 466.2, 523.3, 466.2, 392, 311.1),
  tower:   Array.of(146.8, 174.6, 220, 146.8, 138.6, 174.6, 207.7, 138.6),
  lit:     Array.of(523.3, 659.3, 784, 987.8, 1046.5, 987.8, 784, 659.3)
};

function startMusic(biomeType) {
  if (currentMusicBiome === biomeType && (activeCustomAudio || synthTimer)) return;
  stopMusic();
  currentMusicBiome = biomeType;
  if (!bgmOn) return;
  if (customTracks[biomeType]) {
    activeCustomAudio = customTracks[biomeType];
    activeCustomAudio.currentTime = 0;
    activeCustomAudio.play().catch(() => {});
  } else {
    synthStep = 0;
    synthTimer = setInterval(() => {
      if (!bgmOn || !running || inChoice) return;
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const notes = melodies[biomeType] || melodies.barrens;
      const freq = notes[synthStep % notes.length];
      synthStep++;
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = biomeType === 'tower' ? 'sawtooth' : 'triangle';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.035, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.35);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + 0.36);
    }, 380);
  }
}

function stopMusic() {
  if (activeCustomAudio) { activeCustomAudio.pause(); activeCustomAudio = null; }
  if (synthTimer) { clearInterval(synthTimer); synthTimer = null; }
}

function toggleBgm() {
  bgmOn = !bgmOn;
  document.getElementById('bgm-btn').textContent = bgmOn ? '🎵 МУЗЫКА: ВКЛ' : '🎵 МУЗЫКА: ВЫКЛ';
  if (!bgmOn) stopMusic();
  else if (running) { const b = currentMusicBiome || 'barrens'; currentMusicBiome = ''; startMusic(b); }
}

function toggleSound() {
  soundOn = !soundOn;
  document.getElementById('snd-btn').textContent = soundOn ? '🔊 ЗВУКИ' : '🔇 ТИХО';
}

function beep(freq, dur, type = 'square', vol = 0.08) {
  if (!soundOn) return;
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
  o.connect(g); g.connect(audioCtx.destination);
  o.start(); o.stop(audioCtx.currentTime + dur);
}
const groundY = 195;
const niko = { x: 75, y: groundY - 46, w: 30, h: 46, vy: 0, grounded: true, ducking: false };
let obstacles = [], particles = [];
let bgItems = Array.from({length: 30}, (_, i) => ({ x: i * 26, y: 20 + (i * 37) % 140, s: (i % 2) + 1 }));
let machineX = 760;

function getBiome(s) {
  if (worldLit) return { name: 'Спасённый Мир', sky1: '#1e293b', sky2: '#334155', ground: '#f6e05e', accent: '#faf089', type: 'lit', diff: 4, label: '☀️ МИР СПАСЁН' };
  if (s < 400) return { name: 'Пустоши', sky1: '#070612', sky2: '#13112b', ground: '#5a67d8', accent: '#667eea', type: 'barrens', diff: 1, label: 'СЛОЖНОСТЬ: I' };
  if (s < 800) return { name: 'Долина', sky1: '#041410', sky2: '#0b2920', ground: '#38a169', accent: '#68d391', type: 'glen', diff: 2, label: 'СЛОЖНОСТЬ: II' };
  if (s < 1200) return { name: 'Приют (Город)', sky1: '#12061a', sky2: '#240c33', ground: '#d53f8c', accent: '#00b5d8', type: 'refuge', diff: 3, label: 'СЛОЖНОСТЬ: III' };
  return { name: 'Башня', sky1: '#030305', sky2: '#111118', ground: '#e2e8f0', accent: '#a0aec0', type: 'tower', diff: 4, label: 'СЛОЖНОСТЬ: MAX' };
}

function drawBackground(biome) {
  const sky = ctx.createLinearGradient(0, 0, 0, groundY);
  sky.addColorStop(0, biome.sky1);
  sky.addColorStop(1, biome.sky2);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (biome.type === 'lit') {
    ctx.fillStyle = 'rgba(250, 240, 137, 0.25)';
    ctx.beginPath(); ctx.arc(560, 62, 58, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#faf089';
    ctx.beginPath(); ctx.arc(560, 62, 24, 0, Math.PI * 2); ctx.fill();
  }

  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  for (let i = 0; i < 8; i++) {
    const mx = ((i * 120 - frame * speed * 0.08) % 960 + 960) % 960 - 120;
    ctx.beginPath();
    ctx.moveTo(mx, groundY);
    ctx.lineTo(mx + 60, groundY - (biome.type === 'refuge' ? 95 : 55));
    ctx.lineTo(mx + 120, groundY);
    ctx.fill();
  }

  bgItems.forEach((item, idx) => {
    item.x -= speed * (biome.type === 'refuge' ? 0.4 : 0.22);
    if (item.x < -40) item.x = 720;

    if (biome.type === 'barrens' || biome.type === 'lit') {
      ctx.fillStyle = biome.accent;
      ctx.fillRect(item.x, item.y, item.s, item.s);
      if (biome.type === 'barrens' && idx === 5) {
        ctx.fillStyle = '#2d3748'; ctx.fillRect(item.x, groundY - 34, 14, 34);
        ctx.fillStyle = '#63b3ed'; ctx.fillRect(item.x + 3, groundY - 30, 8, 4);
      }
    } else if (biome.type === 'glen') {
      ctx.fillStyle = '#9ae6b4';
      ctx.fillRect(item.x, item.y + Math.sin(frame * 0.08 + idx) * 4, 2, 2);
      if (idx % 5 === 0) {
        ctx.fillStyle = '#09221a'; ctx.fillRect(item.x, groundY - 65, 12, 65);
        ctx.fillStyle = '#144535'; ctx.beginPath(); ctx.arc(item.x + 6, groundY - 70, 26, 0, Math.PI * 2); ctx.fill();
      }
      if (idx === 3) {
        ctx.fillStyle = '#3182ce'; ctx.fillRect(item.x, groundY - 24, 10, 24);
        ctx.fillStyle = '#dd6b20'; ctx.fillRect(item.x + 14, groundY - 30, 12, 30);
      }
    } else if (biome.type === 'refuge') {
      if (idx % 3 === 0) {
        const bh = 55 + (idx % 4) * 24;
        ctx.fillStyle = '#1d0a26'; ctx.fillRect(item.x, groundY - bh, 32, bh);
        ctx.fillStyle = idx % 2 === 0 ? '#00b5d8' : '#ed64a6';
        ctx.fillRect(item.x + 6, groundY - bh + 12, 5, 5);
        ctx.fillRect(item.x + 18, groundY - bh + 26, 5, 5);
      }
      if (idx === 4) {
        ctx.fillStyle = '#4a5568'; ctx.fillRect(item.x, groundY - 38, 12, 38);
        ctx.fillStyle = '#faf089'; ctx.fillRect(item.x + 14, groundY - 26, 5, 7);
      }
    } else if (biome.type === 'tower') {
      if (idx % 4 === 0) {
        ctx.fillStyle = '#12121a'; ctx.fillRect(item.x, 0, 24, groundY);
        ctx.fillStyle = '#2d3748'; ctx.fillRect(item.x + 10, 0, 4, groundY);
      }
    }
  });

  ctx.fillStyle = '#07050d';
  ctx.fillRect(0, groundY, 700, 45);
  ctx.strokeStyle = biome.ground; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, groundY); ctx.lineTo(700, groundY); ctx.stroke();
}

function drawNikoOnCtx(c, x, y, d, stepPhase, bulbVisible) {
  if (bulbVisible) {
    const grad = c.createRadialGradient(x + 28, y + (d ? 13 : 22), 4, x + 28, y + (d ? 13 : 22), 95);
    grad.addColorStop(0, 'rgba(255, 238, 110, 0.42)');
    grad.addColorStop(1, 'rgba(255, 238, 110, 0)');
    c.fillStyle = grad;
    c.beginPath(); c.arc(x + 28, y + (d ? 13 : 22), 95, 0, Math.PI * 2); c.fill();
  }

  if (customNikoImg.complete && customNikoImg.naturalWidth > 0) {
    c.drawImage(customNikoImg, x, y, 32, d ? 28 : 46);
    return;
  }

  const h = d ? 28 : 46;
  c.fillStyle = '#4c328a'; c.fillRect(x + 4, y + (d ? 9 : 17), 22, d ? 14 : 23);
  c.fillStyle = '#6b46c1'; c.fillRect(x + 7, y + (d ? 9 : 17), 6, d ? 14 : 23);
  c.fillStyle = '#171224';
  const step = Math.sin(stepPhase) * 4.5;
  c.fillRect(x + 6, y + h - 6, 7, 6 + step * 0.4);
  c.fillRect(x + 17, y + h - 6, 7, 6 - step * 0.4);
  c.fillStyle = '#b794f4'; c.fillRect(x + 2, y + (d ? 7 : 15), 25, 5);
  const wave = Math.sin(frame * 0.25) * 3.5;
  c.fillRect(x - 14, y + (d ? 8 : 16) + wave, 16, 4);
  c.fillRect(x - 18, y + (d ? 10 : 18) - wave, 7, 3);
  const hy = d ? y - 2 : y;
  c.fillStyle = '#553c9a'; c.fillRect(x, hy + 10, 30, 3);
  c.fillStyle = '#6b46c1'; c.fillRect(x + 3, hy + 2, 24, 10);
  c.beginPath(); c.moveTo(x + 3, hy + 2); c.lineTo(x + 7, hy - 7); c.lineTo(x + 12, hy + 2); c.fill();
  c.beginPath(); c.moveTo(x + 18, hy + 2); c.lineTo(x + 23, hy - 7); c.lineTo(x + 27, hy + 2); c.fill();
  c.fillStyle = '#d6bcfa'; c.fillRect(x + 1, hy + 14, 4, 2);
  c.fillStyle = '#fefcbf'; c.fillRect(x + 15, hy + 12, 4, 4); c.fillRect(x + 22, hy + 12, 4, 4);
  c.fillStyle = '#b7791f'; c.fillRect(x + 17, hy + 13, 2, 3); c.fillRect(x + 24, hy + 13, 2, 3);

  if (bulbVisible) {
    const lx = x + 30, ly = y + (d ? 14 : 22);
    c.fillStyle = '#faf089'; c.beginPath(); c.arc(lx, ly, 7.5, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(lx - 2, ly - 2, 2.5, 0, Math.PI * 2); c.fill();
  }
}
function drawCube(ob) {
  ctx.fillStyle = '#050208';
  ctx.fillRect(ob.x, ob.y, ob.w, ob.h);
  ctx.strokeStyle = '#ff1e42'; ctx.lineWidth = 2;
  ctx.strokeRect(ob.x, ob.y, ob.w, ob.h);
  ctx.fillStyle = '#ff1e42';
  const gx = Math.sin(frame * 0.5 + ob.x) * 3;
  ctx.fillRect(ob.x + 4 + gx, ob.y + 6, ob.w - 8, 3);
  ctx.fillRect(ob.x + 6 - gx, ob.y + ob.h - 10, ob.w - 12, 3);
}

function runTransitionStep() {
  transition.t++;
  const p = transition.t / transition.max;

  if (transition.kind === 'boat') {
    ctx.fillStyle = p < 0.5 ? '#09070f' : '#071914';
    ctx.fillRect(0, 0, 700, 240);
    ctx.fillStyle = '#1d4ed8'; ctx.fillRect(0, groundY - 6, 700, 51);
    ctx.strokeStyle = '#60a5fa'; ctx.lineWidth = 2; ctx.beginPath();
    for (let x = 0; x <= 700; x += 20) {
      const wy = groundY - 6 + Math.sin((x + transition.t * 5) * 0.05) * 3;
      x === 0 ? ctx.moveTo(x, wy) : ctx.lineTo(x, wy);
    }
    ctx.stroke();
    const bx = 75 + p * 440, bob = Math.sin(transition.t * 0.15) * 3;
    drawNikoOnCtx(ctx, bx + 18, groundY - 48 + bob, false, 0, true);
    ctx.fillStyle = '#92400e'; ctx.beginPath();
    ctx.moveTo(bx, groundY - 12 + bob); ctx.lineTo(bx + 68, groundY - 12 + bob);
    ctx.lineTo(bx + 54, groundY + 6 + bob); ctx.lineTo(bx + 14, groundY + 6 + bob);
    ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#d97706'; ctx.stroke();
    if (transition.t >= transition.max) { transition = null; dialogEl.textContent = '«Лодка причалила к берегу Долины! Держись!»'; }
  } else if (transition.kind === 'building') {
    ctx.fillStyle = p < 0.5 ? '#071914' : '#16081c';
    ctx.fillRect(0, 0, 700, 240);
    ctx.strokeStyle = p < 0.5 ? '#38a169' : '#d53f8c';
    ctx.beginPath(); ctx.moveTo(0, groundY); ctx.lineTo(700, groundY); ctx.stroke();
    const walkX = 75 + p * 480, inside = walkX > 250 && walkX < 450;
    if (!inside) drawNikoOnCtx(ctx, walkX, groundY - 46, false, transition.t * 0.4, true);
    ctx.fillStyle = '#1e1b2e'; ctx.fillRect(250, groundY - 135, 200, 135);
    ctx.strokeStyle = '#00b5d8'; ctx.lineWidth = 2; ctx.strokeRect(250, groundY - 135, 200, 135);
    ctx.fillStyle = '#09070f'; ctx.fillRect(262, groundY - 56, 26, 56); ctx.fillRect(412, groundY - 56, 26, 56);
    ctx.fillStyle = inside ? '#faf089' : '#2d3748';
    ctx.fillRect(305, groundY - 105, 32, 24); ctx.fillRect(362, groundY - 105, 32, 24);
    if (transition.t >= transition.max) { transition = null; dialogEl.textContent = '«Мы вышли на улицы Приюта! Впереди высокие башни из кубов!»'; }
  } else if (transition.kind === 'elevator') {
    ctx.fillStyle = '#050507'; ctx.fillRect(0, 0, 700, 240);
    ctx.strokeStyle = '#4a5568'; ctx.lineWidth = 2; ctx.strokeRect(260, 0, 180, 240);
    for (let y = (transition.t * 6) % 60; y < 240; y += 60) { ctx.fillStyle = '#1a202c'; ctx.fillRect(265, y, 170, 4); }
    const liftY = groundY - Math.sin(p * Math.PI) * 75;
    ctx.strokeStyle = '#a0aec0'; ctx.beginPath(); ctx.moveTo(350, 0); ctx.lineTo(350, liftY - 50); ctx.stroke();
    drawNikoOnCtx(ctx, 335, liftY - 46, false, 0, true);
    ctx.fillStyle = '#cbd5e0'; ctx.fillRect(310, liftY, 80, 10);
    if (transition.t >= transition.max) { transition = null; dialogEl.textContent = '«Лифт доставил нас в Башню! Мировая Машина совсем близко!»'; }
  }
}

function drawWorldMachine(mx) {
  ctx.fillStyle = '#1a202c'; ctx.fillRect(mx, groundY - 70, 54, 70);
  ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2; ctx.strokeRect(mx, groundY - 70, 54, 70);
  ctx.strokeStyle = '#ff1e42';
  ctx.beginPath(); ctx.moveTo(mx + 14, groundY - 56); ctx.lineTo(mx + 40, groundY - 34); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(mx + 40, groundY - 56); ctx.lineTo(mx + 14, groundY - 34); ctx.stroke();
  ctx.fillStyle = worldLit ? '#faf089' : '#000000';
  ctx.beginPath(); ctx.arc(mx + 27, groundY - 16, 8, 0, Math.PI * 2); ctx.fill();
}

function chooseSmash() {
  choiceOverlay.classList.remove('show');
  inChoice = false; hasBulb = false; stopMusic();
  beep(900, 0.08, 'sawtooth', 0.15);
  setTimeout(() => beep(600, 0.12, 'square', 0.15), 60);
  setTimeout(() => beep(320, 0.25, 'sawtooth', 0.15), 120);

  statusTag.textContent = '[ЛАМПОЧКА РАЗБИТА]'; statusTag.style.color = '#feb2b2';
  document.getElementById('avatar').textContent = '✨';
  dialogEl.textContent = '«...Прости, этот мир уже не спасти. Спасибо, что помог мне вернуться домой! Прощай!»';

  ctx.fillStyle = '#030205'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawWorldMachine(machineX);

  const rect = canvas.getBoundingClientRect();
  const walker = document.getElementById('niko-walker'), wCtx = walker.getContext('2d');
  let wx = rect.left + niko.x * (rect.width / canvas.width);
  let wy = rect.top + niko.y * (rect.height / canvas.height);
  walker.style.left = wx + 'px'; walker.style.top = wy + 'px'; walker.style.display = 'block';

  let walkStep = 0;
  const walkTimer = setInterval(() => {
    walkStep += 0.4; wy += 3.2; wx += Math.sin(walkStep * 0.5) * 0.8;
    walker.style.left = wx + 'px'; walker.style.top = wy + 'px';
    wCtx.clearRect(0, 0, 52, 60);
    drawNikoOnCtx(wCtx, 12, 8, false, walkStep, false);
    if (wy > window.innerHeight + 60) {
      clearInterval(walkTimer); walker.style.display = 'none';
      dialogEl.textContent = '«Нико покинул окно игры и вернулся в свой мир. Нажми ПРОБЕЛ, чтобы начать заново.»';
    }
  }, 30);
}

function chooseInsert() {
  choiceOverlay.classList.remove('show');
  inChoice = false; hasBulb = false; worldLit = true;
  Array.of(523, 659, 784, 1046).forEach((f, i) => setTimeout(() => beep(f, 0.2, 'triangle', 0.12), i * 110));
  statusTag.textContent = '☀️ МИР СПАСЁН'; statusTag.style.color = '#faf089';
  locTitle.textContent = '☀️ ONESHOT.exe — [Спасённый Мир]';
  dialogEl.textContent = '«Лампочка на месте! Свет вернулся в мир! Теперь я могу бежать налегке!»';
  obstacles = []; running = true;
  startMusic('lit');
  requestAnimationFrame(loop);
}
function pressJump() {
  if (inChoice) return;
  if (!running) { startGame(); return; }
  jumpHeld = true;
  if (niko.grounded && !niko.ducking && !transition) {
    niko.vy = -12.2; niko.grounded = false; beep(440, 0.12);
  }
}

function releaseJump() {
  jumpHeld = false;
  if (niko.vy < -4.5) niko.vy = -4.5;
}

function duck(state) {
  if (!running || inChoice || transition) return;
  niko.ducking = state;
  if (state) { niko.h = 28; if (niko.grounded) niko.y = groundY - 28; }
  else { niko.h = 46; if (niko.grounded) niko.y = groundY - 46; }
}

function startGame() {
  if (inChoice) return;
  document.getElementById('niko-walker').style.display = 'none';
  running = true; inChoice = false; transition = null;
  score = 0; speed = 6.0; frame = 0; hasBulb = true; worldLit = false; currentLoc = 'Пустоши';
  obstacles = []; particles = []; machineX = 760;
  niko.y = groundY - 46; niko.h = 46; niko.vy = 0; niko.grounded = true; niko.ducking = false;
  locTitle.textContent = '💡 ONESHOT.exe — [Пустоши]';
  statusTag.textContent = 'СЛОЖНОСТЬ: I'; statusTag.style.color = '#f6e05e';
  document.getElementById('avatar').textContent = '🐱';
  dialogEl.textContent = '«Бежим через Пустоши! Короткое нажатие — маленький прыжок, долгое — большой!»';
  startMusic('barrens');
  requestAnimationFrame(loop);
}

function spawnObstacle(diff) {
  const r = Math.random();
  if (diff === 1) {
    if (r < 0.7) obstacles.push({ x: 710, y: groundY - 28, w: 26, h: 28 });
    else obstacles.push({ x: 710, y: groundY - 56, w: 30, h: 24 });
  } else if (diff === 2) {
    if (r < 0.45) obstacles.push({ x: 710, y: groundY - 30, w: 28, h: 30 });
    else if (r < 0.78) obstacles.push({ x: 710, y: groundY - 32, w: 48, h: 32 });
    else obstacles.push({ x: 710, y: groundY - 56, w: 34, h: 26 });
  } else if (diff === 3) {
    if (r < 0.35) obstacles.push({ x: 710, y: groundY - 44, w: 30, h: 44 });
    else if (r < 0.7) obstacles.push({ x: 710, y: groundY - 34, w: 54, h: 34 });
    else obstacles.push({ x: 710, y: groundY - 54, w: 38, h: 26 });
  } else {
    if (r < 0.35) obstacles.push({ x: 710, y: groundY - 48, w: 32, h: 48 });
    else if (r < 0.7) {
      obstacles.push({ x: 710, y: groundY - 30, w: 28, h: 30 });
      obstacles.push({ x: 845, y: groundY - 55, w: 34, h: 25 });
    } else obstacles.push({ x: 710, y: groundY - 36, w: 58, h: 36 });
  }
}

function loop() {
  if (!running) return;
  if (transition) { runTransitionStep(); requestAnimationFrame(loop); return; }

  frame++;
  score += 0.24;
  const dispScore = Math.floor(score);
  scoreEl.textContent = String(dispScore).padStart(5, '0');

  const biome = getBiome(dispScore);
  const baseSpeed = 5.8 + (biome.diff - 1) * 1.4;
  speed = Math.min(15.5, baseSpeed + (dispScore % 400) * 0.003);

  if (biome.name !== currentLoc) {
    currentLoc = biome.name; obstacles = [];
    niko.y = groundY - 46; niko.h = 46; niko.vy = 0; niko.grounded = true; niko.ducking = false;
    locTitle.textContent = `💡 ONESHOT.exe — [${biome.name}]`;
    statusTag.textContent = biome.label;
    startMusic(biome.type);

    if (biome.type === 'glen') { transition = { kind: 'boat', t: 0, max: 110 }; dialogEl.textContent = '«Переплываем море на лодке в Долину...»'; requestAnimationFrame(loop); return; }
    if (biome.type === 'refuge') { transition = { kind: 'building', t: 0, max: 110 }; dialogEl.textContent = '«Проходим через заброшенное здание в Город...»'; requestAnimationFrame(loop); return; }
    if (biome.type === 'tower') { transition = { kind: 'elevator', t: 0, max: 110 }; dialogEl.textContent = '«Поднимаемся на лифте в Башню...»'; requestAnimationFrame(loop); return; }
  }

  drawBackground(biome);

  if (hasBulb && frame % 4 === 0) {
    particles.push({ x: niko.x + 28, y: niko.y + 20, vx: -1.5 - Math.random(), vy: -0.5 + Math.random(), life: 25 });
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.x += p.vx; p.y += p.vy; p.life--;
    ctx.fillStyle = `rgba(250, 240, 137, ${p.life / 25})`;
    ctx.fillRect(p.x, p.y, 2, 2);
    if (p.life <= 0) particles.splice(i, 1);
  }

  if (!niko.grounded) {
    niko.vy += (jumpHeld && niko.vy < 0) ? 0.52 : 0.72;
    niko.y += niko.vy;
    if (niko.y >= groundY - niko.h) { niko.y = groundY - niko.h; niko.vy = 0; niko.grounded = true; }
  }

  if (dispScore >= 1485 && !worldLit) {
    if (dispScore >= 1500) {
      machineX -= speed;
      drawWorldMachine(machineX);
      drawNikoOnCtx(ctx, niko.x, niko.y, niko.ducking, niko.grounded ? frame * 0.35 : 0.8, hasBulb);
      if (machineX <= niko.x + 65) {
        running = false; inChoice = true;
        niko.ducking = false; niko.h = 46; niko.y = groundY - 46;
        choiceOverlay.classList.add('show');
        dialogEl.textContent = '«Вот она... Мировая Машина. Решать тебе: разбить лампочку или вставить её?»';
      } else requestAnimationFrame(loop);
      return;
    }
  } else {
    const interval = Math.max(40, 88 - biome.diff * 11);
    if (frame % interval === 0 && Math.random() > 0.15) spawnObstacle(biome.diff);
  }

  drawNikoOnCtx(ctx, niko.x, niko.y, niko.ducking, niko.grounded ? frame * 0.35 : 0.8, hasBulb);

  for (let i = obstacles.length - 1; i >= 0; i--) {
    const ob = obstacles[i]; ob.x -= speed; drawCube(ob);
    if (niko.x + 5 < ob.x + ob.w - 4 && niko.x + niko.w - 5 > ob.x + 4 &&
        niko.y + 4 < ob.y + ob.h - 4 && niko.y + niko.h - 4 > ob.y + 4) {
      running = false; stopMusic(); beep(110, 0.4, 'sawtooth');
      if (dispScore > best) { best = dispScore; localStorage.setItem('oneshot_best', best); bestEl.textContent = String(best).padStart(5, '0'); }
      statusTag.textContent = '[ОШИБКА: ПОРЧА]'; statusTag.style.color = '#ff1e42';
      dialogEl.textContent = '«Ой!.. Куб Порчи задел нас. Нажми ПРОБЕЛ, чтобы попробовать снова!»';
      return;
    }
    if (ob.x + ob.w < 0) obstacles.splice(i, 1);
  }
  requestAnimationFrame(loop);
}

drawBackground(getBiome(0));
drawNikoOnCtx(ctx, niko.x, niko.y, false, 0, true);

document.addEventListener('keydown', e => {
  if (e.code === 'Space' || e.code === 'ArrowUp') { e.preventDefault(); if (!e.repeat) pressJump(); }
  if (e.code === 'ArrowDown') { e.preventDefault(); duck(true); }
});
document.addEventListener('keyup', e => {
  if (e.code === 'Space' || e.code === 'ArrowUp') releaseJump();
  if (e.code === 'ArrowDown') duck(false);
});
canvas.addEventListener('mousedown', pressJump);
canvas.addEventListener('mouseup', releaseJump);
canvas.addEventListener('touchstart', e => { e.preventDefault(); pressJump(); });
canvas.addEventListener('touchend', e => { e.preventDefault(); releaseJump(); });
