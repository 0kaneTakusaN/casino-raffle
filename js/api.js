// 抽選会のロジック（Firebase / デモ 共通）
//
// データ構成
//   config/main        表示文言・賞の設定
//   state/main         進行状況 { session, current, seq }
//   meta/pool          払い出し済みの番号 { used: [...] }
//   meta/winners       当選済みの番号 { numbers: [...] }
//   participants/{番号} 参加者 { number, uid, manual, createdAt, won, wonPrize, ... }
//   devices/{uid}      端末→番号 の対応 { number }
//   draws/{id}         抽選結果 { roundNo, prizeIndex, prizeName, item, winners, ... }

import {
  ALL_CODES, MAX_PARTICIPANTS, randomInt, sample, newId,
  normalizeConfig, normalizeState, DEFAULT_STATE,
} from './core.js';

const P = {
  config: 'config/main',
  state: 'state/main',
  pool: 'meta/pool',
  winners: 'meta/winners',
  participant: (c) => 'participants/' + c,
  device: (uid) => 'devices/' + uid,
  draw: (id) => 'draws/' + id,
};

const clearWin = { won: false, wonPrize: null, wonItem: null, wonRound: null, wonDrawId: null, wonAt: null };

export function createApi(a) {
  // 空いている番号を1つ選んで、participants と pool を書き込む（トランザクション内）
  async function allocate(tx, extra) {
    const pool = await tx.get(P.pool);
    const used = pool?.used || [];
    if (used.length >= MAX_PARTICIPANTS) return null;
    const usedSet = new Set(used);
    const free = ALL_CODES.filter((c) => !usedSet.has(c));
    const code = free[randomInt(free.length)];
    tx.set(P.pool, { used: [...used, code] });
    tx.set(P.participant(code), { number: code, createdAt: Date.now(), won: false, ...extra });
    return code;
  }

  return {
    mode: a.mode,

    // ---------- 監視 ----------
    watchConfig: (cb) => a.onDoc(P.config, (d) => cb(normalizeConfig(d))),
    watchState: (cb) => a.onDoc(P.state, (d) => cb(normalizeState(d))),
    watchPool: (cb) => a.onDoc(P.pool, (d) => cb(d?.used || [])),
    watchWinners: (cb) => a.onDoc(P.winners, (d) => cb(d?.numbers || [])),
    watchParticipant: (code, cb) => a.onDoc(P.participant(code), cb),
    watchParticipants: (cb) =>
      a.onCollection('participants', (list) => cb(list.map((x) => x.data).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0)))),
    watchDraws: (cb) =>
      a.onCollection('draws', (list) => cb(list.map((x) => x.data).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0)))),

    // ---------- 認証 ----------
    login: (email, pw) => a.login(email, pw),
    logout: () => a.logout(),
    onAdmin: (cb) => a.onAdmin(cb),

    // ---------- 参加者 ----------
    // 自動で番号を割り振る。同じ端末なら前と同じ番号を返す
    async join() {
      const uid = await a.signInParticipant();
      return a.transaction(async (tx) => {
        const dev = await tx.get(P.device(uid));
        if (dev) return { code: dev.number };
        const code = await allocate(tx, { uid, manual: false });
        if (!code) return { full: true };
        tx.set(P.device(uid), { number: code, createdAt: Date.now() });
        return { code };
      });
    },

    // ---------- 管理 ----------
    async issueManual() {
      const code = await a.transaction((tx) => allocate(tx, { uid: null, manual: true }));
      if (!code) throw new Error('番号がすべて使われています（400人）');
      return code;
    },

    saveConfig: (cfg) => a.setDoc(P.config, normalizeConfig(cfg)),

    startSession() {
      return a.transaction(async (tx) => {
        const s = normalizeState(await tx.get(P.state));
        tx.set(P.state, {
          ...s,
          session: { active: true, roundNo: (s.session.roundNo || 0) + 1, prizeIndex: 0, startedAt: Date.now() },
          current: null,
        });
      });
    },

    endSession() {
      return a.transaction(async (tx) => {
        const s = normalizeState(await tx.get(P.state));
        tx.set(P.state, { ...s, session: { ...s.session, active: false }, current: null });
      });
    },

    goToPrize(index) {
      return a.transaction(async (tx) => {
        const s = normalizeState(await tx.get(P.state));
        tx.set(P.state, { ...s, session: { ...s.session, prizeIndex: index }, current: null });
      });
    },

    // 今の賞の当選者をまとめて抽選
    runDraw() {
      return a.transaction(async (tx) => {
        const s = normalizeState(await tx.get(P.state));
        const cfg = normalizeConfig(await tx.get(P.config));
        const pool = (await tx.get(P.pool))?.used || [];
        const winners = (await tx.get(P.winners))?.numbers || [];

        if (!s.session.active) throw new Error('抽選会が始まっていません');
        const pi = s.session.prizeIndex;
        const prize = cfg.prizes[pi];
        if (!prize) throw new Error('すべての賞の抽選が終わっています');
        if (s.current && s.current.prizeIndex === pi) throw new Error('この賞はもう抽選済みです（「次の賞へ」か「取り消し」を押してください）');

        const wonSet = new Set(winners);
        const eligible = pool.filter((c) => !wonSet.has(c));
        if (!eligible.length) throw new Error('抽選できる参加者がいません');
        const picks = sample(eligible, Math.min(prize.count, eligible.length));

        const now = Date.now();
        const id = newId();
        const seq = (s.seq || 0) + 1;
        tx.set(P.draw(id), {
          id, roundNo: s.session.roundNo, prizeIndex: pi, prizeId: prize.id,
          prizeName: prize.name, item: prize.item, winners: picks, redraws: [], createdAt: now,
        });
        tx.set(P.winners, { numbers: [...winners, ...picks] });
        picks.forEach((c) =>
          tx.set(P.participant(c), {
            won: true, wonPrize: prize.name, wonItem: prize.item, wonRound: s.session.roundNo, wonDrawId: id, wonAt: now,
          }, { merge: true })
        );
        tx.set(P.state, {
          ...s,
          seq,
          current: {
            drawId: id, prizeIndex: pi, prizeName: prize.name, item: prize.item,
            winners: picks, kind: 'draw', slot: null, replaced: null, seq, at: now,
          },
        });
        return picks;
      });
    },

    // 当選者が不在のとき、その1枠だけ引き直す
    redraw(slot) {
      return a.transaction(async (tx) => {
        const s = normalizeState(await tx.get(P.state));
        const cur = s.current;
        if (!cur) throw new Error('再抽選できる抽選がありません');
        const draw = await tx.get(P.draw(cur.drawId));
        const pool = (await tx.get(P.pool))?.used || [];
        const winners = (await tx.get(P.winners))?.numbers || [];
        if (!draw) throw new Error('抽選データが見つかりません');

        const old = cur.winners[slot];
        const wonSet = new Set(winners);
        const eligible = pool.filter((c) => !wonSet.has(c));
        if (!eligible.length) throw new Error('ほかに抽選できる参加者がいません');
        const next = eligible[randomInt(eligible.length)];

        const now = Date.now();
        const seq = (s.seq || 0) + 1;
        const newWinners = cur.winners.slice();
        newWinners[slot] = next;

        tx.set(P.draw(cur.drawId), {
          ...draw,
          winners: newWinners,
          redraws: [...(draw.redraws || []), { from: old, to: next, at: now }],
        });
        // 不在だった番号は当選から外し、次以降の抽選の対象に戻す
        tx.set(P.winners, { numbers: [...winners.filter((c) => c !== old), next] });
        tx.set(P.participant(old), clearWin, { merge: true });
        tx.set(P.participant(next), {
          won: true, wonPrize: cur.prizeName, wonItem: cur.item, wonRound: s.session.roundNo, wonDrawId: cur.drawId, wonAt: now,
        }, { merge: true });
        tx.set(P.state, {
          ...s,
          seq,
          current: { ...cur, winners: newWinners, kind: 'redraw', slot, replaced: old, seq, at: now },
        });
        return next;
      });
    },

    // 表示中の抽選をなかったことにする
    undo() {
      return a.transaction(async (tx) => {
        const s = normalizeState(await tx.get(P.state));
        const cur = s.current;
        if (!cur) throw new Error('取り消せる抽選がありません');
        const winners = (await tx.get(P.winners))?.numbers || [];
        const remove = new Set(cur.winners);
        tx.set(P.winners, { numbers: winners.filter((c) => !remove.has(c)) });
        cur.winners.forEach((c) => tx.set(P.participant(c), clearWin, { merge: true }));
        tx.delete(P.draw(cur.drawId));
        tx.set(P.state, { ...s, seq: (s.seq || 0) + 1, session: { ...s.session, prizeIndex: cur.prizeIndex }, current: null });
      });
    },

    // 全データ削除（設定は残す）
    async resetAll() {
      const [ps, ds, dr] = await Promise.all([a.listDocs('participants'), a.listDocs('devices'), a.listDocs('draws')]);
      await a.deleteMany([
        ...ps.map((x) => P.participant(x.id)),
        ...ds.map((x) => P.device(x.id)),
        ...dr.map((x) => P.draw(x.id)),
      ]);
      await a.setDoc(P.pool, { used: [] });
      await a.setDoc(P.winners, { numbers: [] });
      await a.setDoc(P.state, DEFAULT_STATE);
    },

    // デモ用：ダミー参加者を追加
    async addDummyParticipants(n) {
      for (let i = 0; i < n; i++) {
        const code = await a.transaction((tx) => allocate(tx, { uid: 'dummy', manual: false }));
        if (!code) break;
      }
    },
  };
}
