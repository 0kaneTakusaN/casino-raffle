// 参加者画面（スマホ）
import { getApi, showModeBadge } from './backend.js';
import { displayCode, REVEAL_MS, REDRAW_REVEAL_MS, escapeHtml, friendlyError } from './core.js';
import { cardHTML } from './card.js';
import { Fx } from './effects.js';

const $ = (s) => document.querySelector(s);
const fx = new Fx($('#fx'));

let api;
let myCode = null;
let me = undefined; // 自分の participants ドキュメント（undefined = 未取得）
let state = null;
let lastSeq = null;
let firstState = true;
let phase = 'idle'; // idle | drawing | revealed | replaced
let lastPrize = '';
let timer = null;
// 当選データを初めて受け取った時刻（演出より先に当選表示が出ないようにするため）
const wonSeenAt = {};
const celebrated = new Set();
let meFirst = true;

function wonRevealed() {
  if (!me?.won) return false;
  const t = wonSeenAt[me.wonDrawId];
  return t === 0 || t === undefined || celebrated.has(me.wonDrawId) || Date.now() - t > REVEAL_MS + 500;
}

function show(id) {
  ['#loading', '#ticket', '#full', '#reset', '#error'].forEach((s) => ($(s).hidden = s !== id));
}

main();

async function main() {
  try {
    api = await getApi();
    showModeBadge(api);
    api.watchConfig((c) => {
      $('#casinoName').textContent = c.casinoName;
      $('#title').textContent = c.title;
      $('#orgName').textContent = c.orgName;
      document.title = `${c.title} 参加ページ`;
    });

    const r = await api.join();
    if (r.full) return show('#full');
    myCode = r.code;
    $('#cardHolder').innerHTML = cardHTML(myCode);
    $('#codeText').textContent = displayCode(myCode);
    show('#ticket');

    api.watchParticipant(myCode, (d) => {
      me = d;
      if (d === null) return show('#reset');
      if (d.won && d.wonDrawId && !(d.wonDrawId in wonSeenAt)) {
        wonSeenAt[d.wonDrawId] = meFirst ? 0 : Date.now();
        if (!meFirst) setTimeout(render, REVEAL_MS + 600);
      }
      meFirst = false;
      render();
    });
    api.watchState(onState);
    keepScreenOn();
  } catch (e) {
    console.error(e);
    $('#errorDetail').textContent = friendlyError(e);
    show('#error');
  }
}

function onState(s) {
  state = s;
  const cur = s.current;
  if (firstState) {
    // ページを開いた時点の状態は演出なしで表示
    firstState = false;
    lastSeq = cur?.seq ?? null;
    phase = cur ? 'revealed' : 'idle';
    lastPrize = cur?.prizeName || '';
    return render();
  }
  if (cur && cur.seq !== lastSeq) {
    lastSeq = cur.seq;
    onDrawEvent(cur);
  } else if (!cur) {
    lastSeq = null;
    clearTimeout(timer);
    phase = 'idle';
    render();
  } else {
    render();
  }
}

function onDrawEvent(cur) {
  clearTimeout(timer);
  lastPrize = cur.prizeName;

  if (cur.kind === 'redraw') {
    if (cur.replaced === myCode) {
      phase = 'replaced';
      return render();
    }
    if (cur.winners[cur.slot] === myCode) return suspense(cur, REDRAW_REVEAL_MS);
    // 既に当選している人は対象外なので演出しない
    if (me?.won) return render();
    return suspense(cur, REDRAW_REVEAL_MS);
  }

  if (!cur.winners.includes(myCode) && me?.won) return render();
  suspense(cur, REVEAL_MS);
}

function suspense(cur, ms) {
  phase = 'drawing';
  render();
  timer = setTimeout(() => {
    phase = 'revealed';
    const mine = cur.kind === 'redraw' ? cur.winners[cur.slot] === myCode : cur.winners.includes(myCode);
    if (mine) celebrate(cur);
    render();
  }, ms);
}

function render() {
  if (!myCode || me === undefined || !state) return;
  const card = $('#cardHolder .pcard');
  const statusEl = $('#status');
  const drawing = phase === 'drawing';
  // 当選表示（抽選演出中は結果がバレないよう隠す）
  const showWon = wonRevealed() && !drawing;
  card?.classList.toggle('shaking', drawing);
  card?.classList.toggle('glow', showWon);

  $('#wonBanner').hidden = !showWon;
  if (showWon) {
    $('#wonPrize').textContent = me.wonPrize || '';
    $('#wonItem').textContent = me.wonItem ? `景品：${me.wonItem}` : '';
  }

  let html;
  let cls = '';
  if (drawing) {
    html = `<span class="dots">抽選中</span>`;
    cls = 'drawing';
  } else if (showWon) {
    html = '当選済みのため、以降の抽選は対象外です';
  } else if (phase === 'replaced') {
    html = '当選者が不在のため、再抽選となりました…<br>次の賞・次回の抽選会もチャンスがあります！';
  } else if (!state.session.active) {
    html = '次の抽選会をお待ちください';
  } else if (phase === 'revealed' && state.current) {
    html = `残念… 「${escapeHtml(lastPrize)}」は他の方に当たりました。<br>次の賞もチャンスあり！`;
  } else {
    html = '抽選会 開催中！<br>前のスクリーンに注目してください';
    cls = 'live';
  }
  statusEl.className = 'status ' + cls;
  statusEl.innerHTML = html;
}

function celebrate(cur) {
  celebrated.add(cur.drawId);
  $('#winPrize').textContent = cur.prizeName;
  $('#winItem').textContent = cur.item ? `景品：${cur.item}` : '';
  $('#winCard').innerHTML = cardHTML(myCode, { extraClass: 'glow' });
  $('#winOverlay').hidden = false;
  fx.burst(innerWidth / 2, innerHeight * 0.55, 90, 0.9);
  setTimeout(() => fx.rain(70), 400);
  setTimeout(() => fx.burst(innerWidth / 2, innerHeight * 0.6, 60, 0.8), 1400);
  navigator.vibrate?.([200, 80, 200, 80, 500]);
}

$('#winClose').addEventListener('click', () => ($('#winOverlay').hidden = true));

// 画面が消えないようにする（対応ブラウザのみ）
async function keepScreenOn() {
  try {
    let lock = await navigator.wakeLock?.request('screen');
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState === 'visible' && (!lock || lock.released)) {
        lock = await navigator.wakeLock?.request('screen').catch(() => null);
      }
    });
  } catch { /* 非対応 */ }
}
