// 投影画面（プロジェクター）
import { getApi, showModeBadge } from './backend.js';
import { displayCode, escapeHtml, friendlyError, participantUrl, parseCode, suitGlyph } from './core.js';
import { cardHTML, setCardFace } from './card.js';
import { Fx } from './effects.js';
import { sfx } from './sound.js';
import { renderQR } from './qr.js';

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fx = new Fx($('#fx'));

let api;
let config = null;
let state = null;
let pool = [];
let winners = [];
let draws = [];
let animating = false;
let busy = false;
let lastSeq = null;
let stateInit = false;
let started = false;

main();

async function main() {
  api = await getApi();
  showModeBadge(api);
  api.onAdmin((user) => {
    $('#login').hidden = !!user;
    document.body.classList.toggle('locked', !user);
    if (user && !started) start();
  });
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#loginError').textContent = '';
  try {
    await api.login($('#loginEmail').value.trim(), $('#loginPw').value);
  } catch (err) {
    $('#loginError').textContent = friendlyError(err);
  }
});

function start() {
  started = true;
  renderQR($('#qrWaiting'), participantUrl(), 8);
  api.watchConfig((c) => { config = c; renderAll(); });
  api.watchState(onState);
  api.watchPool((p) => { pool = p; renderStats(); });
  api.watchWinners((w) => { winners = w; renderStats(); });
  api.watchDraws((d) => { draws = d; renderWinners(); });
}

// ---------- 状態の変化 ----------
function onState(s) {
  state = s;
  const cur = s.current;
  if (!config) return;
  if (!stateInit) {
    stateInit = true;
    lastSeq = cur?.seq ?? null;
    return renderAll();
  }
  if (cur && cur.seq !== lastSeq) {
    lastSeq = cur.seq;
    renderAll({ skipCards: true });
    if (cur.kind === 'redraw') animateRedraw(cur);
    else animateDraw(cur);
  } else {
    lastSeq = cur?.seq ?? null;
    renderAll();
  }
}

function currentView() {
  if (!state || !config) return 'waiting';
  if (!state.session.active) return 'waiting';
  if (state.session.prizeIndex >= config.prizes.length) return 'finished';
  return 'draw';
}

function renderAll({ skipCards = false } = {}) {
  if (!config) return;
  $('#casinoName').textContent = config.casinoName;
  $('#title').textContent = config.title;
  $('#orgName').textContent = config.orgName;
  setArcTitle(config.casinoName);
  document.title = `${config.title} 投影画面`;
  if (!state) return;
  if (!stateInit) return onState(state);

  const view = currentView();
  $('#viewWaiting').hidden = view !== 'waiting';
  $('#viewDraw').hidden = view !== 'draw';
  $('#viewFinished').hidden = view !== 'finished';
  if (view === 'waiting') setArcTitle.fit?.();
  $('#finishedText').textContent = `第${state.session.roundNo}回 抽選会 終了 ― ご参加ありがとうございました！`;

  if (view === 'draw') {
    const pi = state.session.prizeIndex;
    const prize = config.prizes[pi];
    $('#pbRound').textContent = `第${state.session.roundNo}回 抽選会　${pi + 1} / ${config.prizes.length}`;
    $('#pbName').textContent = prize.name;
    $('#pbItem').textContent = prize.item ? `景品：${prize.item}` : '';
    $('#pbCount').textContent = `当選 ${prize.count}名`;
    if (!skipCards && !animating) renderCardsStatic();
  }
  renderStats();
  renderWinners();
  renderControls();
}

// 待機画面の弧状タイトル。長い名前は弧からはみ出さないよう文字を小さくする
let arcName = null;
function setArcTitle(name) {
  if (name === arcName) return;
  arcName = name;
  const text = $('#arcText');
  $('#arcTextPath').textContent = name;
  text.style.fontSize = '';
  const fit = () => {
    if ($('#viewWaiting').hidden) return;
    text.style.fontSize = '';
    const len = text.getComputedTextLength();
    if (len > 880) text.style.fontSize = (70 * 880) / len + 'px';
  };
  fit();
  document.fonts?.ready.then(fit);
  setArcTitle.fit = fit;
}

function renderStats() {
  $('#statCount').textContent = pool.length;
  const w = new Set(winners);
  $('#statEligible').textContent = pool.filter((c) => !w.has(c)).length;
}

function renderWinners() {
  if (!state) return;
  const round = state.session.roundNo;
  $('#wpRound').textContent = round ? `第${round}回` : '';
  const list = draws.filter((d) => d.roundNo === round).sort((a, b) => a.prizeIndex - b.prizeIndex);
  // 演出中の抽選は、発表が終わるまで一覧に出さない
  const hideId = animating ? state.current?.drawId : null;
  $('#winnersList').innerHTML = list
    .filter((d) => d.id !== hideId)
    .map((d) => `
      <div class="wp-group">
        <div class="wp-prize">${escapeHtml(d.prizeName)}</div>
        <div class="wp-codes">${d.winners.map(chipHTML).join('')}</div>
      </div>`)
    .join('') || '<div class="wp-empty">まだ当選者はいません</div>';
}

function chipHTML(code) {
  const { suit, num } = parseCode(code);
  return `<span class="chip ${suit.red ? 'red' : ''}"><span class="suit">${suitGlyph(suit)}</span>${num}</span>`;
}

function renderControls() {
  const view = currentView();
  const active = state?.session.active;
  const cur = state?.current;
  const pi = state?.session.prizeIndex ?? 0;
  const drawnThis = cur && cur.prizeIndex === pi;
  const dis = animating || busy;

  $('#btnStart').disabled = dis || view !== 'draw' || drawnThis;
  $('#btnNext').disabled = dis || view !== 'draw';
  $('#btnNext').textContent = config && pi >= config.prizes.length - 1 ? '抽選を終える ▶' : '次の賞へ ▶';
  $('#btnUndo').disabled = dis || !cur;
  $('#btnSession').textContent = active ? '抽選会を終了' : `抽選会を開始（第${(state?.session.roundNo || 0) + 1}回）`;
  $('#btnSession').classList.toggle('pulse', !active);
  $('#btnSession').disabled = dis;
  $('#btnSound').textContent = sfx.isEnabled() ? '🔊 音あり' : '🔇 音なし';

  const sel = $('#prizeSelect');
  sel.hidden = view !== 'draw';
  if (config) {
    const opts = config.prizes.map((p, i) => `<option value="${i}">${i + 1}. ${escapeHtml(p.name)}</option>`).join('');
    if (sel.dataset.opts !== opts) {
      sel.innerHTML = opts;
      sel.dataset.opts = opts;
    }
    sel.value = String(pi);
  }
  sel.disabled = dis;
}

// ---------- カード ----------
function layoutCards(n) {
  const area = $('#tableArea');
  const W = area.clientWidth - 40;
  const H = area.clientHeight - 40;
  const gap = 20;
  let best = 0;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const w = Math.min((W - gap * (cols - 1)) / cols, (H - gap * (rows - 1)) / rows / 1.4);
    if (w > best) best = w;
  }
  $('#cards').style.setProperty('--cw', Math.max(40, Math.min(best, 300)) + 'px');
}

function renderCardsStatic() {
  const prize = config.prizes[state.session.prizeIndex];
  const cur = state.current;
  const cards = $('#cards');
  cards.classList.remove('suspense');
  $('#rays').classList.remove('on');
  if (cur && cur.prizeIndex === state.session.prizeIndex) {
    cards.innerHTML = cur.winners.map((c) => cardHTML(c, { extraClass: 'glow clickable' })).join('');
    layoutCards(cur.winners.length);
    $('#rays').classList.add('on');
    setMessage('おめでとうございます！　<small>（当選者が不在のときは、カードをクリックで再抽選）</small>');
  } else {
    const n = Math.min(prize.count, 30);
    cards.innerHTML = Array.from({ length: n }, () => cardHTML(null, { faceDown: true })).join('');
    layoutCards(n);
    setMessage('START で抽選開始');
  }
}

function setMessage(html) {
  $('#message').innerHTML = html;
}

async function animateDraw(cur) {
  animating = true;
  renderControls();
  renderWinners();
  const cards = $('#cards');
  const n = cur.winners.length;
  cards.classList.remove('suspense');
  $('#rays').classList.remove('on');
  cards.innerHTML = cur.winners.map((c) => cardHTML(c, { faceDown: true, extraClass: 'deal-start' })).join('');
  layoutCards(n);
  setMessage('<span class="dots">抽選中</span>');
  const els = [...cards.children];
  void cards.offsetWidth; // レイアウト確定

  // 1. カードを配る
  const stagger = Math.min(140, 900 / n);
  els.forEach((el, i) =>
    setTimeout(() => {
      el.classList.remove('deal-start');
      sfx.deal();
    }, i * stagger)
  );
  await sleep(stagger * (n - 1) + 500);

  // 2. ためる
  cards.classList.add('suspense');
  for (let i = 0, t = 0; t < 1300; i++) {
    const d = Math.max(70, 260 - i * 30);
    sfx.tick();
    await sleep(d);
    t += d;
  }
  cards.classList.remove('suspense');

  // 3. 一斉にめくる
  sfx.flip();
  els.forEach((el) => el.classList.remove('face-down'));
  await sleep(600);
  els.forEach((el) => el.classList.add('glow', 'clickable'));
  $('#rays').classList.add('on');
  sfx.win();
  celebrate(els);
  setMessage('おめでとうございます！　<small>（当選者が不在のときは、カードをクリックで再抽選）</small>');

  animating = false;
  renderControls();
  renderWinners();
}

async function animateRedraw(cur) {
  const el = $('#cards').children[cur.slot];
  if (!el) return renderAll();
  animating = true;
  renderControls();
  el.classList.remove('glow');
  el.classList.add('face-down');
  setMessage(`<span class="dots">再抽選中</span>`);
  sfx.flip();
  await sleep(650);
  setCardFace(el, cur.winners[cur.slot]);
  el.classList.add('shake');
  for (let i = 0; i < 6; i++) {
    sfx.tick();
    await sleep(150);
  }
  el.classList.remove('shake');
  el.classList.remove('face-down');
  sfx.flip();
  await sleep(600);
  el.classList.add('glow');
  sfx.win();
  celebrate([el]);
  setMessage('おめでとうございます！　<small>（当選者が不在のときは、カードをクリックで再抽選）</small>');
  animating = false;
  renderControls();
  renderWinners();
}

function celebrate(els) {
  const per = Math.max(25, Math.floor(220 / els.length));
  els.forEach((el) => {
    const r = el.getBoundingClientRect();
    fx.burst(r.left + r.width / 2, r.top + r.height / 2, per, 1.1);
  });
  setTimeout(() => fx.rain(120), 300);
}

// ---------- 操作 ----------
async function act(fn, confirmText) {
  if (confirmText && !confirm(confirmText)) return;
  busy = true;
  renderControls();
  try {
    await fn();
  } catch (e) {
    console.error(e);
    toast(friendlyError(e));
  } finally {
    busy = false;
    renderControls();
  }
}

$('#btnStart').addEventListener('click', () => {
  sfx.unlock();
  act(() => api.runDraw());
});
$('#btnNext').addEventListener('click', () => act(() => api.goToPrize(state.session.prizeIndex + 1)));
$('#btnUndo').addEventListener('click', () =>
  act(() => api.undo(), '表示中の抽選結果を取り消しますか？\n（当選した番号は抽選対象に戻ります）')
);
$('#prizeSelect').addEventListener('change', (e) => act(() => api.goToPrize(parseInt(e.target.value, 10))));
$('#btnSession').addEventListener('click', () => {
  if (state.session.active) act(() => api.endSession(), '抽選会を終了しますか？');
  else act(() => api.startSession());
});
$('#btnSound').addEventListener('click', () => {
  sfx.setEnabled(!sfx.isEnabled());
  if (sfx.isEnabled()) sfx.unlock();
  renderControls();
});
$('#btnFull').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen();
});

$('#cards').addEventListener('click', (e) => {
  const el = e.target.closest('.pcard.clickable');
  if (!el || animating || busy) return;
  const slot = [...$('#cards').children].indexOf(el);
  const code = el.dataset.code;
  act(() => api.redraw(slot), `${displayCode(code)} を再抽選しますか？\n（当選者が会場にいないときに使います）`);
});

addEventListener('resize', () => {
  const n = $('#cards').children.length;
  if (n) layoutCards(n);
});

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 5000);
}
