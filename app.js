const BRIDGE = 'http://127.0.0.1:4174';
const API = `${BRIDGE}/api`;
const SYMBOLS = ['XAGUSD', 'XAUUSD', 'XPDUSD', 'XPTUSD', 'XAUEUR', 'XAGEUR', 'BCHUSD', 'BNBUSD', 'BTCUSD', 'DSHUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'V75'];
const DEFAULT_CONTROL = {
  enabled: false,
  symbol: 'XAUUSD',
  lots: 0.01,
  maxPositions: 1,
  direction: 'auto',
  durationSeconds: 30,
  restartId: 0,
  updatedAt: 0,
};

const state = {
  control: { ...DEFAULT_CONTROL },
  runner: null,
  availableSymbols: [],
  tab: 'bot',
  error: '',
  saving: false,
  pollBusy: false,
  pendingPatch: {},
  saveTimer: null,
  toastTimer: null,
  prices: {},
};

const main = document.querySelector('#main-content');
const connectionPill = document.querySelector('#connection-pill');
const connectionLabel = document.querySelector('#connection-label');
const toast = document.querySelector('#toast');

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const money = (value) => value == null || !Number.isFinite(value)
  ? '—'
  : `$${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const percent = (value) => value == null || !Number.isFinite(value) ? '—' : `${value.toFixed(1)}%`;
const uptime = (seconds) => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00:00';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remaining = Math.floor(seconds % 60);
  return [hours, minutes, remaining].map((part) => String(part).padStart(2, '0')).join(':');
};

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove('visible'), 2800);
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    cache: 'no-store',
    ...options,
    headers: options.body ? { 'Content-Type': 'application/json', ...options.headers } : options.headers,
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Local MT5 bridge returned an invalid response (${response.status}).`);
  }
  if (!response.ok) throw new Error(payload?.error || `Local MT5 bridge returned ${response.status}.`);
  return payload;
}

function runnerOnline() {
  return state.runner?.online === true;
}

function controlStatusText() {
  if (!state.runner) return 'Waiting for the local bridge…';
  if (!runnerOnline()) return 'Bridge connected · open PipLab to run the bot';
  if (state.runner.marketDataMode === 'mt5' && state.runner.feedStatus !== 'connected') {
    return 'PipLab is open · waiting for live MT5 quotes';
  }
  return state.runner.marketDataMode === 'mt5'
    ? 'Synced live with MT5 · simulated orders only'
    : 'Synced with PipLab · simulated market';
}

function noticeTone() {
  if (state.error) return 'error';
  if (!runnerOnline()) return 'warn';
  if (state.runner.marketDataMode === 'mt5' && state.runner.feedStatus !== 'connected') return 'warn';
  return 'online';
}

function metric(label, value, key) {
  return `<div class="metric"><span>${label}</span><strong data-metric="${key}">${value}</strong></div>`;
}

function renderConfig() {
  const disabled = state.saving ? 'disabled' : '';
  const symbolOptions = [...new Set([...state.availableSymbols, state.control.symbol])]
    .filter((symbol) => SYMBOLS.includes(symbol))
    .map((symbol) => `<option value="${symbol}" ${symbol === state.control.symbol ? 'selected' : ''}>${symbol}</option>`)
    .join('');
  const quickLots = [0.01, 0.05, 0.1, 0.5, 1];
  return `
    <section class="panel" aria-labelledby="config-title">
      <div class="section-heading">
        <div><p class="section-kicker">Shared configuration</p><h2 id="config-title">Bot Configuration</h2></div>
        <small>${state.saving ? 'Saving…' : 'Synced with PipLab'}</small>
      </div>
      <label class="field">
        <span class="field-label">Currency Pair <span>MT5 market</span></span>
        <select id="bot-symbol" data-control="symbol" ${disabled}>${symbolOptions}</select>
      </label>
      <label class="field">
        <span class="field-label">Lot Size (Volume) <span>0.01–1.00</span></span>
        <input id="bot-lots" data-control="lots" type="number" min="0.01" max="1" step="0.01" value="${state.control.lots.toFixed(2)}" inputmode="decimal" ${disabled}>
        <span class="quick-values">
          ${quickLots.map((lots) => `<button type="button" class="${state.control.lots === lots ? 'selected' : ''}" data-action="lots" data-value="${lots.toFixed(2)}" ${disabled}>${lots.toFixed(2)}</button>`).join('')}
        </span>
      </label>
      <div class="field">
        <div class="field-label"><span>Max Positions</span><span>Up to 4 simulated trades</span></div>
        <div class="range-row">
          <input id="bot-max-positions" data-control="maxPositions" type="range" min="1" max="4" step="1" value="${state.control.maxPositions}" aria-label="Maximum open bot positions" ${disabled}>
          <span class="range-value">${state.control.maxPositions}</span>
        </div>
      </div>
      <div class="field">
        <div class="field-label"><span>Trade Direction</span><span>Auto follows momentum</span></div>
        <div class="segmented">
          ${['buy', 'sell', 'auto'].map((direction) => `<button type="button" data-action="direction" data-value="${direction}" data-side="${direction}" data-selected="${state.control.direction === direction}" ${disabled}>${direction.toUpperCase()}</button>`).join('')}
        </div>
      </div>
      <label class="field">
        <span class="field-label">Exit Strategy <span>Timed close</span></span>
        <select data-control="durationSeconds" aria-label="Simulated trade duration" ${disabled}>
          ${[10, 15, 30, 45, 60].map((duration) => `<option value="${duration}" ${state.control.durationSeconds === duration ? 'selected' : ''}>Close after ${duration} seconds</option>`).join('')}
        </select>
      </label>
      <p class="notice warning"><strong>Simulation only.</strong> The bot runs in the open PipLab app, uses MT5 quotes when connected, and never sends broker orders. Keep PipLab open on this computer.</p>
    </section>`;
}

function renderBot() {
  const active = state.control.enabled;
  const online = runnerOnline();
  const actionLabel = !online && active ? 'BOT ARMED' : active ? 'BOT ACTIVE' : 'START BOT';
  const powerText = !online && active ? 'Waiting for PipLab' : active ? 'Tap to pause' : 'Tap to launch';
  const winRate = state.runner?.stats?.winRate;
  const mode = state.control.direction.toUpperCase();
  return `
    ${state.error ? `<div class="error-banner">${escapeHtml(state.error)}</div>` : ''}
    <section class="panel hero-panel" aria-label="Bot status">
      <div class="bot-identity">
        <div class="bot-name"><span class="bot-avatar">Q</span><span><strong>MT5 Auto Bot</strong><small>${escapeHtml(state.control.symbol)} · ${state.control.lots.toFixed(2)} Lot · ${state.control.maxPositions} Max</small></span></div>
        <span class="mode-chip">${mode}</span>
      </div>
      <div class="hero-content">
        <div id="sync-line" class="sync-line">${escapeHtml(controlStatusText())}</div>
        <button type="button" class="power-button ${active ? 'active' : 'paused'}" data-action="toggle" ${state.saving ? 'disabled' : ''} aria-label="${active ? 'Pause bot' : 'Start bot'}" aria-pressed="${active}">
          <span class="power-icon">${active ? '⏻' : '▶'}</span>
          <span class="power-title">${actionLabel}</span>
          <span class="power-subtitle">${powerText}</span>
        </button>
        <div class="action-row">
          <button type="button" class="action-button" data-action="pause" ${!active || state.saving ? 'disabled' : ''}>Ⅱ &nbsp; Pause</button>
          <button type="button" class="action-button blue" data-action="restart" ${state.saving ? 'disabled' : ''}>⟳ &nbsp; Restart</button>
        </div>
      </div>
      <div class="metrics">
        ${metric('Latency', state.runner?.latencyMs == null ? '—' : `${Math.round(state.runner.latencyMs)}ms`, 'latency')}
        ${metric('Win Rate', percent(winRate), 'winRate')}
        ${metric('Direction', mode, 'direction')}
        ${metric('Uptime', uptime(online ? state.runner.uptimeSeconds : 0), 'uptime')}
      </div>
      <div id="status-strip" class="status-strip ${noticeTone()}">${escapeHtml(state.error || controlStatusText())}</div>
    </section>
    ${renderConfig()}`;
}

function renderSettings() {
  return `
    ${state.error ? `<div class="error-banner">${escapeHtml(state.error)}</div>` : ''}
    <section class="panel">
      <div class="section-heading"><div><p class="section-kicker">Controller</p><h2>Connection Settings</h2></div></div>
      <div class="notice ${noticeTone()}"><strong>${runnerOnline() ? 'PipLab is connected' : 'PipLab is not running'}</strong><br>${escapeHtml(controlStatusText())}</div>
      <div class="data-tile" style="margin-top:12px"><span>Local bridge</span><strong style="font-size:14px">127.0.0.1:4174</strong><small>Loopback only · same computer as MT5</small></div>
      <div class="data-tile" style="margin-top:10px"><span>Selected market</span><strong style="font-size:14px">${escapeHtml(state.runner?.marketDataMode === 'simulated' ? 'Simulated prices' : 'MT5 live quotes')}</strong><small>${escapeHtml(state.runner?.server || 'Quotes read from the running MT5 terminal')}</small></div>
    </section>
    <section class="panel">
      <div class="section-heading"><div><p class="section-kicker">Safety</p><h2>Execution Mode</h2></div></div>
      <p class="notice warning"><strong>Simulated trading only.</strong> Starting or pausing here changes PipLab’s shared bot control state. PipLab must stay open to execute simulated trades. No live MT5 orders are sent.</p>
      <button type="button" class="action-button blue" data-action="reconnect" style="margin-top:14px">↻ &nbsp; Reconnect</button>
    </section>`;
}

function renderAccount() {
  const runner = state.runner;
  const tiles = [
    ['Balance', money(runner?.balance), 'Shared PipLab demo balance'],
    ['Equity', money(runner?.equity), 'Balance plus open P/L'],
    ['Free Margin', money(runner?.freeMargin), 'Virtual account'],
    ['Open Bot Trades', runner ? String(runner.openBotPositions) : '—', 'No broker positions'],
  ];
  return `
    ${state.error ? `<div class="error-banner">${escapeHtml(state.error)}</div>` : ''}
    <section class="panel">
      <div class="section-heading"><div><p class="section-kicker">PipLab demo</p><h2>Account Overview</h2></div></div>
      <div class="account-grid">${tiles.map(([label, value, note]) => `<div class="data-tile"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`).join('')}</div>
    </section>
    <p class="notice warning">This is the simulated PipLab account snapshot. Actual MT5 account balances and orders are not accessed.</p>`;
}

function renderStats() {
  const stats = state.runner?.stats;
  const tiles = [
    ['Closed Trades', stats?.closed ?? '—'],
    ['Wins', stats?.wins ?? '—'],
    ['Losses', stats?.losses ?? '—'],
    ['Win Rate', percent(stats?.winRate)],
  ];
  const profitClass = (stats?.profit ?? 0) < 0 ? 'negative' : 'positive';
  return `
    ${state.error ? `<div class="error-banner">${escapeHtml(state.error)}</div>` : ''}
    <section class="panel">
      <div class="section-heading"><div><p class="section-kicker">Simulated results</p><h2>Bot Statistics</h2></div></div>
      <div class="stats-grid">${tiles.map(([label, value]) => `<div class="data-tile"><span>${label}</span><strong>${value}</strong></div>`).join('')}</div>
      <div class="data-tile" style="margin-top:10px"><span>Net bot P/L</span><strong class="${profitClass}">${money(stats?.profit)}</strong><small>Closed PipLab bot trades only</small></div>
    </section>`;
}

function render() {
  const activeElement = document.activeElement;
  const activeId = activeElement?.id;
  const selectionStart = activeElement instanceof HTMLInputElement
    && activeElement.type !== 'number' && activeElement.type !== 'range'
    ? activeElement.selectionStart
    : null;
  const content = {
    bot: renderBot,
    settings: renderSettings,
    account: renderAccount,
    stats: renderStats,
  }[state.tab];
  main.innerHTML = content();
  document.querySelectorAll('.nav-item').forEach((item) => {
    const active = item.dataset.tab === state.tab;
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });

  const bridgeConnected = state.runner !== null || !state.error;
  connectionPill.classList.toggle('connected', bridgeConnected);
  connectionPill.classList.toggle('error', !bridgeConnected);
  connectionLabel.textContent = bridgeConnected ? (runnerOnline() ? 'PipLab online' : 'Bridge ready') : 'Bridge offline';

  if (activeId) {
    const next = document.getElementById(activeId);
    if (next) {
      next.focus({ preventScroll: true });
      if (selectionStart !== null && next instanceof HTMLInputElement) {
        try { next.setSelectionRange(selectionStart, selectionStart); } catch {}
      }
    }
  }
}

function updateRuntimeUi() {
  connectionPill.classList.toggle('connected', state.runner !== null || !state.error);
  connectionPill.classList.toggle('error', state.runner === null && Boolean(state.error));
  connectionLabel.textContent = state.runner === null && state.error
    ? 'Bridge offline'
    : runnerOnline() ? 'PipLab online' : 'Bridge ready';
  const syncLine = document.querySelector('#sync-line');
  const statusStrip = document.querySelector('#status-strip');
  if (syncLine) syncLine.textContent = controlStatusText();
  if (statusStrip) {
    statusStrip.textContent = state.error || controlStatusText();
    statusStrip.className = `status-strip ${noticeTone()}`;
  }
  const metricValues = {
    latency: state.runner?.latencyMs == null ? '—' : `${Math.round(state.runner.latencyMs)}ms`,
    winRate: percent(state.runner?.stats?.winRate),
    uptime: uptime(runnerOnline() ? state.runner.uptimeSeconds : 0),
  };
  for (const [key, value] of Object.entries(metricValues)) {
    const element = document.querySelector(`[data-metric="${key}"]`);
    if (element) element.textContent = value;
  }
}

async function refresh() {
  if (state.pollBusy || state.saving) return;
  state.pollBusy = true;
  const previousControl = JSON.stringify(state.control);
  const previousRunner = state.runner;
  const previousError = state.error;
  try {
    const snapshot = await apiRequest('/bot/control');
    if (Object.keys(state.pendingPatch).length === 0) state.control = snapshot.control;
    state.runner = snapshot.runner;
    state.error = '';
    connectionPill.classList.add('connected');
  } catch (error) {
    state.error = error instanceof Error ? error.message : 'Could not connect to the local MT5 bridge.';
    state.runner = null;
    connectionPill.classList.add('error');
  } finally {
    state.pollBusy = false;
    const controlChanged = previousControl !== JSON.stringify(state.control);
    const statusChanged = previousRunner?.online !== state.runner?.online
      || previousRunner?.feedStatus !== state.runner?.feedStatus
      || previousRunner?.marketDataMode !== state.runner?.marketDataMode
      || previousError !== state.error;
    const accountChanged = previousRunner?.balance !== state.runner?.balance
      || previousRunner?.equity !== state.runner?.equity
      || previousRunner?.freeMargin !== state.runner?.freeMargin
      || previousRunner?.openBotPositions !== state.runner?.openBotPositions
      || JSON.stringify(previousRunner?.stats) !== JSON.stringify(state.runner?.stats);
    if (controlChanged || statusChanged || (state.tab !== 'bot' && accountChanged)) render();
    else updateRuntimeUi();
  }
}

async function saveControl(patch) {
  state.saving = true;
  state.error = '';
  render();
  try {
    const snapshot = await apiRequest('/bot/control', {
      method: 'POST',
      body: JSON.stringify(patch),
    });
    state.control = snapshot.control;
    state.runner = snapshot.runner;
    state.error = '';
    showToast(patch.restart ? 'Bot restarted' : patch.enabled === true ? 'Bot started in PipLab' : patch.enabled === false ? 'Bot paused' : 'Configuration synced');
  } catch (error) {
    state.error = error instanceof Error ? error.message : 'Could not save bot settings.';
    showToast(state.error);
  } finally {
    state.saving = false;
    state.pendingPatch = {};
    render();
  }
}

function queuePatch(patch) {
  state.pendingPatch = { ...state.pendingPatch, ...patch };
  Object.assign(state.control, patch);
  state.error = '';
  render();
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => {
    const nextPatch = { ...state.pendingPatch };
    void saveControl(nextPatch);
  }, 350);
}

async function loadAvailableSymbols() {
  try {
    const data = await apiRequest(`/market/quotes?symbols=${encodeURIComponent(SYMBOLS.join(','))}`);
    state.availableSymbols = Object.keys(data.quotes || {});
  } catch {
    state.availableSymbols = [];
  }
}

main.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.tab) {
    state.tab = button.dataset.tab;
    render();
    return;
  }

  const action = button.dataset.action;
  if (action === 'toggle') void saveControl({ enabled: !state.control.enabled });
  else if (action === 'pause') void saveControl({ enabled: false });
  else if (action === 'restart') void saveControl({ restart: true });
  else if (action === 'reconnect') void refresh();
  else if (action === 'lots') queuePatch({ lots: Number(button.dataset.value) });
  else if (action === 'direction') queuePatch({ direction: button.dataset.value });
});

document.querySelector('.bottom-nav').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-tab]');
  if (!button) return;
  state.tab = button.dataset.tab;
  render();
});

main.addEventListener('input', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.dataset.control) return;
  const value = Number(input.value);
  if (!Number.isFinite(value)) return;
  const patch = input.dataset.control === 'lots' ? { lots: value } : { maxPositions: value };
  queuePatch(patch);
});

main.addEventListener('change', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLSelectElement) || !input.dataset.control) return;
  const value = input.dataset.control === 'symbol' ? input.value
    : Number(input.value);
  queuePatch({ [input.dataset.control]: value });
});

void loadAvailableSymbols();
void refresh();
setInterval(() => { void refresh(); }, 1200);
