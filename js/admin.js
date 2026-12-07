// 管理画面
import { getApi, showModeBadge } from './backend.js';
import {
  displayCode, escapeHtml, formatTime, downloadCSV, friendlyError, participantUrl, newId,
} from './core.js';
import { renderQR } from './qr.js';
import { firebaseConfig } from './firebase-config.js';

const $ = (s) => document.querySelector(s);

let api;
let config = null;
let state = null;
let participants = [];
let draws = [];
let pool = [];
let prizes = []; // 編集中の賞
let dirty = false;
let started = false;

main();

async function main() {
  api = await getApi();
  showModeBadge(api);
  $('#demoTools').hidden = api.mode !== 'demo';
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
$('#btnLogout').addEventListener('click', async () => {
  await api.logout();
  location.reload(); // 画面に残ったデータを消す
});

function start() {
  started = true;
  const url = participantUrl();
  $('#joinUrl').value = url;
  renderQR($('#qrAdmin'), url, 5);
  renderUsage();

  api.watchConfig((c) => {
    config = c;
    if (!dirty) loadForm();
  });
  api.watchState((s) => { state = s; renderSession(); });
  api.watchPool((p) => { pool = p; $('#poolCount').textContent = p.length; });
  api.watchParticipants((list) => { participants = list; renderParticipants(); });
  api.watchDraws((list) => { draws = list; renderDraws(); renderSession(); });
}

// ---------- 進行 ----------
function renderSession() {
  if (!state) return;
  const s = state.session;
  const el = $('#sessionStatus');
  if (s.active) {
    const prize = config?.prizes[s.prizeIndex];
    el.className = 'session-status live';
    el.innerHTML = `<span class="dot"></span>第${s.roundNo}回 抽選会 開催中<br><small>${prize ? `現在：${escapeHtml(prize.name)}（${s.prizeIndex + 1} / ${config.prizes.length}）` : 'すべての賞の抽選が終了'}</small>`;
  } else {
    el.className = 'session-status';
    el.innerHTML = `待機中<br><small>${s.roundNo ? `第${s.roundNo}回まで終了` : 'まだ抽選会は開催されていません'}</small>`;
  }
  $('#btnStartSession').disabled = s.active;
  $('#btnStartSession').textContent = `抽選会を開始（第${s.roundNo + 1}回）`;
  $('#btnEndSession').disabled = !s.active;
}

$('#btnStartSession').addEventListener('click', () => run(() => api.startSession()));
$('#btnEndSession').addEventListener('click', () => {
  if (confirm('抽選会を終了しますか？')) run(() => api.endSession());
});

// ---------- 受付 ----------
$('#btnCopy').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('#joinUrl').value);
  $('#btnCopy').textContent = 'コピーしました';
  setTimeout(() => ($('#btnCopy').textContent = 'コピー'), 1500);
});

$('#btnIssue').addEventListener('click', () =>
  run(async () => {
    const code = await api.issueManual();
    $('#issuedCode').textContent = displayCode(code);
    $('#issuedCode').classList.toggle('red', /^[HD]/.test(code));
    $('#issued').hidden = false;
  })
);

$('#btnDummy').addEventListener('click', () => run(() => api.addDummyParticipants(30)));

// ---------- 設定 ----------
function loadForm() {
  $('#cfgCasino').value = config.casinoName;
  $('#cfgTitle').value = config.title;
  $('#cfgOrg').value = config.orgName;
  prizes = config.prizes.map((p) => ({ ...p }));
  renderPrizes();
}

function renderPrizes() {
  $('#prizeRows').innerHTML = prizes
    .map(
      (p, i) => `
    <tr data-i="${i}">
      <td class="order">${i + 1}</td>
      <td><input type="text" data-k="name" value="${escapeHtml(p.name)}" placeholder="例：3等"></td>
      <td><input type="number" data-k="count" value="${p.count}" min="1" max="99" class="num"></td>
      <td><input type="text" data-k="item" value="${escapeHtml(p.item)}" placeholder="例：お菓子詰め合わせ"></td>
      <td class="ops">
        <button class="icon" data-op="up" title="上へ" ${i === 0 ? 'disabled' : ''}>▲</button>
        <button class="icon" data-op="down" title="下へ" ${i === prizes.length - 1 ? 'disabled' : ''}>▼</button>
        <button class="icon del" data-op="del" title="削除">✕</button>
      </td>
    </tr>`
    )
    .join('');
}

function markDirty() {
  dirty = true;
  $('#saveMsg').textContent = '未保存の変更があります';
  $('#saveMsg').className = 'save-msg warn';
}

$('#prizeRows').addEventListener('input', (e) => {
  const tr = e.target.closest('tr');
  const k = e.target.dataset.k;
  if (!tr || !k) return;
  prizes[+tr.dataset.i][k] = k === 'count' ? parseInt(e.target.value, 10) || 1 : e.target.value;
  markDirty();
});
$('#prizeRows').addEventListener('click', (e) => {
  const op = e.target.dataset.op;
  if (!op) return;
  const i = +e.target.closest('tr').dataset.i;
  if (op === 'up') [prizes[i - 1], prizes[i]] = [prizes[i], prizes[i - 1]];
  if (op === 'down') [prizes[i + 1], prizes[i]] = [prizes[i], prizes[i + 1]];
  if (op === 'del') {
    if (prizes.length <= 1) return alert('賞は1つ以上必要です');
    prizes.splice(i, 1);
  }
  renderPrizes();
  markDirty();
});
$('#btnAddPrize').addEventListener('click', () => {
  prizes.unshift({ id: newId(), name: '', count: 1, item: '' });
  renderPrizes();
  markDirty();
});
['#cfgCasino', '#cfgTitle', '#cfgOrg'].forEach((s) => $(s).addEventListener('input', markDirty));

$('#btnSave').addEventListener('click', () =>
  run(async () => {
    if (prizes.some((p) => !p.name.trim())) throw new Error('賞の名前が空欄になっています');
    if (state?.session.active && !confirm('抽選会の開催中です。賞の設定を変えると、投影画面の表示も変わります。保存しますか？')) return;
    await api.saveConfig({
      casinoName: $('#cfgCasino').value.trim(),
      title: $('#cfgTitle').value.trim(),
      orgName: $('#cfgOrg').value.trim(),
      prizes,
    });
    dirty = false;
    $('#saveMsg').textContent = '保存しました';
    $('#saveMsg').className = 'save-msg ok';
  })
);

addEventListener('beforeunload', (e) => {
  if (dirty) e.preventDefault();
});

// ---------- 一覧 ----------
function renderDraws() {
  const rows = draws.slice().reverse();
  $('#drawRows').innerHTML =
    rows
      .map(
        (d) => `<tr>
      <td>第${d.roundNo}回</td>
      <td>${escapeHtml(d.prizeName)}</td>
      <td>${escapeHtml(d.item)}</td>
      <td class="codes">${d.winners.map((c) => `<span class="code ${/^[HD]/.test(c) ? 'red' : ''}">${displayCode(c)}</span>`).join(' ')}${
          d.redraws?.length ? `<div class="help">再抽選：${d.redraws.map((r) => `${displayCode(r.from)}→${displayCode(r.to)}`).join('、')}</div>` : ''
        }</td>
      <td>${formatTime(d.createdAt)}</td>
    </tr>`
      )
      .join('') || '<tr><td colspan="5" class="empty">まだありません</td></tr>';
}

function renderParticipants() {
  const rows = participants.slice().reverse();
  $('#participantRows').innerHTML =
    rows
      .map(
        (p) => `<tr class="${p.won ? 'won' : ''}">
      <td><span class="code ${/^[HD]/.test(p.number) ? 'red' : ''}">${displayCode(p.number)}</span></td>
      <td>${formatTime(p.createdAt)}</td>
      <td>${p.manual ? '手動発行' : 'スマホ'}</td>
      <td>${p.won ? `第${p.wonRound}回 ${escapeHtml(p.wonPrize)}` : ''}</td>
    </tr>`
      )
      .join('') || '<tr><td colspan="4" class="empty">まだいません</td></tr>';
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');

$('#btnCsvWinners').addEventListener('click', () => {
  const rows = [['回', '賞', '景品', '当選番号', '時刻']];
  draws.forEach((d) => d.winners.forEach((c) => rows.push([d.roundNo, d.prizeName, d.item, displayCode(c), formatTime(d.createdAt)])));
  downloadCSV(`当選結果_${stamp()}.csv`, rows);
});
$('#btnCsvParticipants').addEventListener('click', () => {
  const rows = [['番号', '参加時刻', '方法', '当選', '回', '賞', '景品']];
  participants.forEach((p) =>
    rows.push([displayCode(p.number), formatTime(p.createdAt), p.manual ? '手動発行' : 'スマホ', p.won ? '当選' : '', p.wonRound || '', p.wonPrize || '', p.wonItem || ''])
  );
  downloadCSV(`参加者一覧_${stamp()}.csv`, rows);
});

// ---------- 使用量 ----------
function renderUsage() {
  if (api.mode === 'demo') {
    $('#usageText').innerHTML = 'デモモードではFirebaseを使っていません。';
    return;
  }
  const id = firebaseConfig.projectId;
  $('#usageText').innerHTML = `無料枠：1日あたり 読み込み5万回／書き込み2万回（日本時間17時にリセット）。<br>
    今日の使用量は Firebase コンソールで確認できます：<br>
    <a href="https://console.firebase.google.com/project/${encodeURIComponent(id)}/firestore/databases/-default-/usage" target="_blank" rel="noopener">使用量を開く ↗</a>`;
}

// ---------- リセット ----------
$('#btnReset').addEventListener('click', () => {
  if (!confirm('参加者・番号・当選履歴をすべて消します。元に戻せません。続けますか？')) return;
  const word = prompt('本当にリセットする場合は「リセット」と入力してください');
  if (word !== 'リセット') return alert('リセットを中止しました');
  run(async () => {
    await api.resetAll();
    $('#issued').hidden = true;
    alert('リセットしました');
  });
});

// ---------- 共通 ----------
async function run(fn) {
  document.body.classList.add('busy');
  try {
    await fn();
  } catch (e) {
    console.error(e);
    alert(friendlyError(e));
  } finally {
    document.body.classList.remove('busy');
  }
}
