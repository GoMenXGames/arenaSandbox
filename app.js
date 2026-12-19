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
