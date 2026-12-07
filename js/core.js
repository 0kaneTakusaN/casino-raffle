// 共通の定数・ユーティリティ

export const SUITS = [
  { key: 'S', symbol: '♠', name: 'スペード', red: false },
  { key: 'H', symbol: '♥', name: 'ハート', red: true },
  { key: 'D', symbol: '♦', name: 'ダイヤ', red: true },
  { key: 'C', symbol: '♣', name: 'クローバー', red: false },
];

export const MAX_PARTICIPANTS = SUITS.length * 100; // 400

// 全番号（S00〜C99）
export const ALL_CODES = SUITS.flatMap((s) =>
  Array.from({ length: 100 }, (_, i) => s.key + String(i).padStart(2, '0'))
);

// 演出の長さ（ミリ秒）。投影画面のアニメーションとスマホ側の発表タイミングを揃える
export const REVEAL_MS = 3400;
export const REDRAW_REVEAL_MS = 2200;

export function parseCode(code) {
  const suit = SUITS.find((s) => s.key === code[0]) || SUITS[0];
  return { suit, num: code.slice(1) };
}

// 表示用（♠07）。︎ を付けて絵文字化を防ぐ
export function suitGlyph(suit) {
  return suit.symbol + '︎';
}
export function displayCode(code) {
  if (!code) return '';
  const { suit, num } = parseCode(code);
  return suit.symbol + num;
}

// 偏りのない乱数（0〜n-1）
export function randomInt(n) {
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] >= limit);
  return buf[0] % n;
}

export function sample(arr, k) {
  const a = arr.slice();
  const out = [];
  for (let i = 0; i < k && a.length; i++) {
    out.push(a.splice(randomInt(a.length), 1)[0]);
  }
  return out;
}

export function newId() {
  const buf = new Uint8Array(8);
  crypto.getRandomValues(buf);
  return Date.now().toString(36) + Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const DEFAULT_CONFIG = {
  casinoName: 'GRAND CASINO',
  title: 'ラッキー抽選会',
  orgName: '',
  // 上から順に抽選する（一番下が最後＝1等）
  prizes: [
    { id: 'p3', name: '3等', count: 3, item: '' },
    { id: 'p2', name: '2等', count: 2, item: '' },
    { id: 'p1', name: '1等', count: 1, item: '' },
  ],
};

export function normalizeConfig(d) {
  const c = { ...DEFAULT_CONFIG, ...(d || {}) };
  c.prizes = (c.prizes || []).map((p) => ({
    id: p.id || newId(),
    name: p.name || '',
    count: Math.max(1, parseInt(p.count, 10) || 1),
    item: p.item || '',
  }));
  return c;
}

export const DEFAULT_STATE = {
  session: { active: false, roundNo: 0, prizeIndex: 0, startedAt: null },
  current: null,
  seq: 0,
};

export function normalizeState(d) {
  const s = d || {};
  return {
    ...DEFAULT_STATE,
    ...s,
    session: { ...DEFAULT_STATE.session, ...(s.session || {}) },
    current: s.current || null,
  };
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

export function formatTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// Excelで文字化けしないようBOM付きUTF-8で保存
export function downloadCSV(filename, rows) {
  const csv = rows
    .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function participantUrl() {
  return new URL('./', location.href).href;
}

// 失敗時のメッセージを日本語に
export function friendlyError(e) {
  const code = e?.code || '';
  const msg = e?.message || String(e);
  if (code.includes('permission-denied')) return '権限がありません（管理者アカウントでログインしているか、Firestoreのルール設定を確認してください）';
  if (code.includes('unavailable') || code.includes('network')) return 'ネットワークにつながりません。接続を確認してください';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found') || code.includes('invalid-email'))
    return 'メールアドレスかパスワードが違います';
  if (code.includes('admin-restricted-operation') || code.includes('operation-not-allowed'))
    return 'Firebaseで「匿名」または「メール/パスワード」ログインが有効になっていません';
  return msg;
}
