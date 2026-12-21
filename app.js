// A radial displacement map bends the content subtly towards a CRT-like lens.
// Controls remain ordinary HTML and work if SVG filters are unavailable.
(() => {
  const map = document.getElementById('fisheye-map');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const context = canvas.getContext('2d');
  if (!context || !map) return;
  const image = context.createImageData(canvas.width, canvas.height);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const nx = (x / (canvas.width - 1) - 0.5) * 2;
      const ny = (y / (canvas.height - 1) - 0.5) * 2;
      const radius = Math.min(1, Math.sqrt((nx * nx + ny * ny) / 2));
      const offset = (y * canvas.width + x) * 4;
      image.data[offset] = 128 + nx * radius * 105;
      image.data[offset + 1] = 128 + ny * radius * 105;
      image.data[offset + 2] = 128;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const imageUrl = canvas.toDataURL();
  map.setAttribute('href', imageUrl);
  map.setAttributeNS('http://www.w3.org/1999/xlink', 'href', imageUrl);
  document.documentElement.classList.add('fisheye-ready');
})();

// Physical-style dial with pointer, touch, and keyboard controls.
(() => {
  const dial = document.getElementById('fisheye-dial');
  const output = document.getElementById('fisheye-value');
  const displacement = document.getElementById('fisheye-displacement');
  let value = 40;
  function setValue(next) {
    value = Math.max(0, Math.min(100, Math.round(next)));
    displacement.setAttribute('scale', (value / 100 * 0.45).toFixed(4));
    dial.style.setProperty('--dial-angle', `${-135 + value * 2.7}deg`);
    dial.setAttribute('aria-valuenow', String(value));
    dial.setAttribute('aria-valuetext', `${value}%`);
    output.textContent = `${value}%`;
  }
  function updateFromPointer(event) {
    const rect = dial.getBoundingClientRect();
    const x = event.clientX - (rect.left + rect.width / 2);
    const y = event.clientY - (rect.top + rect.height / 2);
    if (Math.hypot(x, y) < 3) return;
    let angle = Math.atan2(x, -y) * 180 / Math.PI;
    // The lower 90-degree dead zone sticks to the nearest end of the dial.
    angle = Math.max(-135, Math.min(135, angle));
    setValue((angle + 135) / 270 * 100);
  }
  dial.addEventListener('lens-pointer', event => updateFromPointer(event.detail));
  dial.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    dial.focus();
    dial.setPointerCapture(event.pointerId);
    updateFromPointer(event);
  });
  dial.addEventListener('pointermove', event => {
    if (dial.hasPointerCapture(event.pointerId)) updateFromPointer(event);
  });
  dial.addEventListener('keydown', event => {
    const keys = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 };
    if (event.key === 'Home') setValue(0);
    else if (event.key === 'End') setValue(100);
    else if (event.key in keys) setValue(value + keys[event.key]);
    else return;
    event.preventDefault();
  });
  setValue(value);
})();

// SVG filters only change pixels, not browser hit testing. Map the visible
// pointer back into the undistorted content before interacting with controls.
(() => {
  const content = document.querySelector('.terminal-content');
  const displacement = document.getElementById('fisheye-displacement');
  let active = null;
  let suppressClickUntil = 0;

  function sourcePoint(clientX, clientY) {
    const rect = content.getBoundingClientRect();
    const nx = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width - 0.5) * 2));
    const ny = Math.max(-1, Math.min(1, ((clientY - rect.top) / rect.height - 0.5) * 2));
    const radius = Math.min(1, Math.sqrt((nx * nx + ny * ny) / 2));
    const scale = Number(displacement.getAttribute('scale')) || 0;
    return {
      clientX: clientX + scale * rect.width * ((128 + nx * radius * 105) / 255 - 0.5),
      clientY: clientY + scale * rect.height * ((128 + ny * radius * 105) / 255 - 0.5)
    };
  }
  function controlAt(point) {
    const element = document.elementFromPoint(point.clientX, point.clientY);
    if (!element || !content.contains(element)) return null;
    let control = element.closest('button, input, textarea, label[for]');
    if (control && control.tagName === 'LABEL') control = document.getElementById(control.htmlFor);
    return control && !control.disabled ? control : null;
  }
  function adjustControl(control, point) {
    if (control.id === 'fisheye-dial') {
      control.dispatchEvent(new CustomEvent('lens-pointer', { detail: point }));
    } else if (control.type === 'range') {
      const rect = control.getBoundingClientRect();
      const inset = Math.min(rect.height / 2, rect.width / 2);
      const fraction = Math.max(0, Math.min(1, (point.clientX - rect.left - inset) / Math.max(1, rect.width - 2 * inset)));
      const min = Number(control.min || 0), max = Number(control.max || 100);
      const step = Number(control.step) || 1;
      control.value = String(min + Math.round((fraction * (max - min)) / step) * step);
      control.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  document.addEventListener('pointerdown', event => {
    if (!event.isTrusted || event.button !== 0 || !document.documentElement.classList.contains('fisheye-ready')) return;
    const bounds = content.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) return;
    const point = sourcePoint(event.clientX, event.clientY);
    const control = controlAt(point);
    const originalControl = event.target.closest('button, input, textarea, label[for]');
    if (!control && !originalControl) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressClickUntil = performance.now() + 1000;
    if (!control) return;
    active = { control, pointerId: event.pointerId };
    document.documentElement.setPointerCapture(event.pointerId);
    control.focus({ preventScroll: true });
    if (control.type === 'range' || control.id === 'fisheye-dial') adjustControl(control, point);
    if (control.tagName === 'TEXTAREA') {
      const caret = document.caretPositionFromPoint?.(point.clientX, point.clientY);
      if (caret && caret.offsetNode === control) control.setSelectionRange(caret.offset, caret.offset);
    }
  }, true);
  document.addEventListener('pointermove', event => {
    if (!active || event.pointerId !== active.pointerId) return;
    if (active.control.type === 'range' || active.control.id === 'fisheye-dial') adjustControl(active.control, sourcePoint(event.clientX, event.clientY));
    event.preventDefault();
  }, true);
  document.addEventListener('pointerup', event => {
    if (!active || event.pointerId !== active.pointerId) return;
    const { control } = active;
    active = null;
    const point = sourcePoint(event.clientX, event.clientY);
    if (control.type === 'range') control.dispatchEvent(new Event('change', { bubbles: true }));
    else if (control.id !== 'fisheye-dial' && control.tagName !== 'TEXTAREA' && controlAt(point) === control) control.click();
    event.preventDefault();
  }, true);
  document.addEventListener('pointercancel', () => { active = null; }, true);
  document.addEventListener('click', event => {
    if (event.isTrusted && event.detail !== 0 && performance.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressClickUntil = 0;
    }
  }, true);
})();

// Font size can be adjusted independently of the lens distortion.
(() => {
  const slider = document.getElementById('fontSize');
  const output = document.getElementById('fontSizeValue');
  function updateFontSize() {
    const size = Number(slider.value);
    document.documentElement.style.setProperty('--chat-font-size', `${size}px`);
    output.value = String(size);
    slider.setAttribute('aria-valuetext', `${size} пикселей`);
  }
  slider.addEventListener('input', updateFontSize);
  updateFontSize();
})();

// Web Audio keeps all sounds local, subtle, and independent of external assets.
const soundToggle = document.getElementById('soundToggle');
const ambientToggle = document.getElementById('ambientToggle');
const soundTest = document.getElementById('soundTest');
const volumeControl = document.getElementById('volume');
const soundStatus = document.getElementById('soundStatus');
let audioContext;
let ambientNodes;
let soundEnabled = localStorage.getItem('terminal-sound') !== 'off';
let ambientEnabled = false;
let lastKeySound = 0;
let volume = Number(volumeControl.value) / 100;
let statusTimer;
function showSoundStatus(message) {
  soundStatus.textContent = message;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { soundStatus.textContent = ''; }, 5000);
}

function updateSoundControls() {
  soundToggle.setAttribute('aria-pressed', String(soundEnabled));
  soundToggle.textContent = `[ ЗВУК: ${soundEnabled ? 'ВКЛ' : 'ВЫКЛ'} ]`;
  ambientToggle.setAttribute('aria-pressed', String(ambientEnabled));
  ambientToggle.textContent = `[ ФОН: ${ambientEnabled ? 'ВКЛ' : 'ВЫКЛ'} ]`;
}
function getAudio() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) { showSoundStatus('Звук не поддерживается этим браузером.'); return null; }
    audioContext ||= new AudioContextClass();
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => showSoundStatus('Браузер заблокировал звук. Проверь разрешения страницы.'));
    return audioContext;
  } catch { showSoundStatus('Не удалось включить звук в этом браузере.'); return null; }
}
function beep(frequency, duration, level, delay = 0, type = 'sine') {
  if (!soundEnabled) return;
  const ctx = getAudio();
  if (!ctx) return;
  const start = ctx.currentTime + delay;
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, level * 4 * volume), start + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain).connect(ctx.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.01);
  oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
}
// Call these when an actual assistant integration emits its corresponding events.
const terminalSounds = {
  assistantTyping() { beep(470, 0.025, 0.012); },
  assistantDone() { beep(520, 0.10, 0.025); beep(690, 0.16, 0.025, 0.12); },
  assistantQuestion() { beep(570, 0.09, 0.024); beep(760, 0.16, 0.024, 0.11); }
};
window.terminalSounds = terminalSounds;
function stopAmbient() {
  if (!ambientNodes) return;
  const nodes = ambientNodes;
  ambientNodes = null;
  const now = audioContext.currentTime;
  nodes.master.gain.cancelScheduledValues(now);
  nodes.master.gain.setTargetAtTime(0, now, 0.12);
  nodes.sources.forEach(source => source.stop(now + 0.6));
  // Once stopped, release the graph without interrupting a newly started ambience.
  nodes.sources[0].onended = () => nodes.all.forEach(node => node.disconnect());
}
function startAmbient() {
  if (!soundEnabled || ambientNodes) return;
  const ctx = getAudio();
  if (!ctx) return;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0, ctx.currentTime);
  master.gain.setTargetAtTime(0.055 * volume, ctx.currentTime, 0.5);
  master.connect(ctx.destination);

  // A slowly drifting hum, softened noise, and a very slow breathing modulation.
  const hum = ctx.createOscillator();
  hum.frequency.value = 92;
  const humLevel = ctx.createGain();
  humLevel.gain.value = 0.32;
  hum.connect(humLevel).connect(master);
  const drift = ctx.createOscillator();
  const driftDepth = ctx.createGain();
  drift.frequency.value = 0.047;
  driftDepth.gain.value = 7;
  drift.connect(driftDepth).connect(hum.frequency);

  const buffer = ctx.createBuffer(1, ctx.sampleRate * 8, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  noise.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 480;
  const noiseLevel = ctx.createGain();
  noiseLevel.gain.value = 0.24;
  noise.connect(filter).connect(noiseLevel).connect(master);
  const breathing = ctx.createOscillator();
  const breathingDepth = ctx.createGain();
  breathing.frequency.value = 0.073;
  breathingDepth.gain.value = 0.12;
  breathing.connect(breathingDepth).connect(noiseLevel.gain);

  const sources = [hum, drift, noise, breathing];
  sources.forEach(source => source.start());
  ambientNodes = { master, sources, all: [...sources, master, humLevel, driftDepth, filter, noiseLevel, breathingDepth] };
}
soundToggle.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  localStorage.setItem('terminal-sound', soundEnabled ? 'on' : 'off');
  if (!soundEnabled) { stopAmbient(); ambientEnabled = false; }
  else beep(620, 0.08, 0.025);
  updateSoundControls();
});
ambientToggle.addEventListener('click', () => {
  if (!soundEnabled) { soundEnabled = true; localStorage.setItem('terminal-sound', 'on'); }
  ambientEnabled = !ambientEnabled;
  if (ambientEnabled) startAmbient(); else stopAmbient();
  updateSoundControls();
});
soundTest.addEventListener('click', async () => {
  if (!soundEnabled) {
    soundEnabled = true;
    localStorage.setItem('terminal-sound', 'on');
    updateSoundControls();
  }
  const ctx = getAudio();
  if (!ctx) return;
  try {
    await ctx.resume();
    if (ctx.state !== 'running') throw new Error('Audio context is not running');
    if (volume === 0) { showSoundStatus('Громкость установлена на ноль.'); return; }
    beep(520, 0.16, 0.05);
    beep(740, 0.22, 0.05, 0.18);
    showSoundStatus('Тестовый сигнал воспроизводится. Если его не слышно, проверь громкость вкладки и устройства.');
  } catch { showSoundStatus('Браузер заблокировал звук. Проверь разрешения страницы.'); }
});
volumeControl.addEventListener('input', () => {
  volume = Number(volumeControl.value) / 100;
  if (ambientNodes) ambientNodes.master.gain.setTargetAtTime(0.055 * volume, audioContext.currentTime, 0.08);
});
updateSoundControls();

const boot = document.getElementById('boot');
const chat = document.getElementById('chat');
// Browsers expose only approximate platform information, not the full OS details.
function detectOS() {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'ANDROID';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'iOS / iPadOS';
  if (/Windows/i.test(ua)) return 'WINDOWS';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macOS';
  if (/CrOS/i.test(ua)) return 'CHROME OS';
  if (/Linux/i.test(ua)) return 'LINUX';
  return 'НЕ ОПРЕДЕЛЕНА БРАУЗЕРОМ';
}
const sessionDate = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'long', timeStyle: 'medium'
}).format(new Date());
const bootLines = [
  ['ТЕРМИНАЛ / ПРОВЕРКА СОСТОЯНИЯ... ', 'ГОТОВ'],
  ['ЛОКАЛЬНЫЕ ДАТА И ВРЕМЯ: ', sessionDate],
  ['ОПЕРАЦИОННАЯ СИСТЕМА (ПО ДАННЫМ БРАУЗЕРА): ', detectOS()],
  ['', ''],
  ['ЗАПУСК ПРОТОКОЛА ДОСТУПА... ', 'ГОТОВО'],
  ['ПОИСК ЛОКАЛЬНОГО ПРОФИЛЯ... ', 'ГОСТЬ'],
  ['ПРОВЕРКА ДОСТУПА... ', 'ДЕМО-РЕЖИМ'],
  ['АВТОРИЗАЦИЯ: ', 'ИМИТАЦИЯ, БЕЗ РЕАЛЬНОГО ВХОДА'],
  ['РЕЖИМ РАБОТЫ: ', 'ЛОКАЛЬНЫЙ'],
  ['СОЕДИНЕНИЕ С СОБЕСЕДНИКОМ: ', 'НЕ НАСТРОЕНО'],
  ['', ''],
  ['СЕАНС ОТКРЫТ. ', ''],
];
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function showBootLine(index) {
  if (index === bootLines.length) {
    window.setTimeout(() => {
      boot.hidden = true;
      chat.hidden = false;
    }, reducedMotion ? 0 : 650);
    return;
  }
  // One PC-speaker-style beep when the terminal interface starts, not for status text.
  if (index === 0) beep(1000, 0.11, 0.012, 0, 'square');
  const line = document.createElement('p');
  line.className = 'boot-line';
  line.append(document.createTextNode(bootLines[index][0]));
  const result = document.createElement('span');
  result.className = bootLines[index][0].startsWith('АВТОРИЗАЦИЯ:') || bootLines[index][0].startsWith('СОЕДИНЕНИЕ') ? 'boot-warn' : 'boot-ok';
  result.textContent = bootLines[index][1] || '\u00a0';
  line.append(result);
  boot.append(line);
  window.setTimeout(() => showBootLine(index + 1), reducedMotion ? 0 : 300);
}
const startBoot = document.createElement('button');
startBoot.type = 'button';
startBoot.className = 'boot-start';
startBoot.textContent = '[ НАЖМИТЕ, ЧТОБЫ ЗАПУСТИТЬ ТЕРМИНАЛ ]';
boot.append(startBoot);
startBoot.addEventListener('click', () => {
  startBoot.remove();
  showBootLine(0);
}, { once: true });

const form = document.getElementById('chatForm');
const input = document.getElementById('input');
const messages = document.getElementById('messages');
const screen = document.getElementById('screen');
const fileInput = document.getElementById('files');
const attachments = document.getElementById('attachments');
const initialMessages = messages.innerHTML;
let files = [];

function renderFiles() {
  attachments.replaceChildren();
  files.forEach((file, index) => {
    const chip = document.createElement('span');
    chip.className = 'file-chip';
    const name = document.createElement('span');
    name.textContent = `⌁ ${file.name}`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Удалить ${file.name}`);
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      files.splice(index, 1);
      renderFiles();
    });
    chip.append(name, remove);
    attachments.append(chip);
  });
}
function resetChat() {
  messages.innerHTML = initialMessages;
  input.value = '';
  input.style.height = 'auto';
  files = [];
  fileInput.value = '';
  renderFiles();
  input.focus();
}
fileInput.addEventListener('change', () => {
  files.push(...fileInput.files);
  fileInput.value = '';
  renderFiles();
});
document.getElementById('newChat').addEventListener('click', () => { resetChat(); beep(410, 0.08, 0.02); });
document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    resetChat();
  }
});
input.addEventListener('input', () => {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 100)}px`;
  const now = performance.now();
  if (now - lastKeySound > 45) { beep(350 + Math.random() * 90, 0.035, 0.035, 0, 'triangle'); lastKeySound = now; }
});
input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    form.requestSubmit();
  }
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text && !files.length) return;
  beep(480, 0.07, 0.025);
  beep(640, 0.11, 0.022, 0.08);
  const article = document.createElement('article');
  article.className = 'message user-message';
  const content = document.createElement('div');
  content.className = 'message-content';
  const meta = document.createElement('div');
  meta.className = 'message-meta';
  meta.textContent = '[ты@терминал]#';
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  if (text) bubble.append(document.createTextNode(text));
  files.forEach(file => {
    const fileLabel = document.createElement('div');
    fileLabel.className = 'sent-file';
    fileLabel.textContent = `⌁ ${file.name} · ${Math.max(1, Math.ceil(file.size / 1024))} КБ`;
    bubble.append(fileLabel);
  });
  content.append(meta, bubble);
  article.append(content);
  messages.append(article);
  const notice = document.createElement('div');
  notice.className = 'notice';
  notice.textContent = 'Пока это только оболочка: сообщения и файлы никуда не отправляются.';
  messages.append(notice);
  input.value = '';
  input.style.height = 'auto';
  files = [];
  renderFiles();
  screen.scrollTop = screen.scrollHeight;
  input.focus();
});
