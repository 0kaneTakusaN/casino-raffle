// デモモード：localStorage を使って、同じブラウザのタブ間でデータを共有する
// （参加者はタブごとに別人として扱う）

const KEY = 'casino-raffle-demo-db';
const listeners = new Set();

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}
function save(db) {
  localStorage.setItem(KEY, JSON.stringify(db));
  notify();
}
function notify() {
  for (const l of [...listeners]) l();
}
window.addEventListener('storage', (e) => {
  if (e.key === KEY) notify();
});

const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

function applyWrite(db, [op, path, data, o]) {
  if (op === 'del') delete db[path];
  else db[path] = o && o.merge ? { ...(db[path] || {}), ...clone(data) } : clone(data);
}

function childrenOf(db, coll) {
  const prefix = coll + '/';
  return Object.keys(db)
    .filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
    .map((k) => ({ id: k.slice(prefix.length), data: clone(db[k]) }));
}

export function createDemoAdapter() {
  return {
    mode: 'demo',

    async getDoc(path) {
      return clone(load()[path]);
    },
    async setDoc(path, data, o) {
      const db = load();
      applyWrite(db, ['set', path, data, o]);
      save(db);
    },
    async deleteDoc(path) {
      const db = load();
      delete db[path];
      save(db);
    },
    async listDocs(coll) {
      return childrenOf(load(), coll);
    },
    onDoc(path, cb) {
      let last;
      const f = () => {
        const v = JSON.stringify(load()[path] ?? null);
        if (v !== last) {
          last = v;
          cb(JSON.parse(v));
        }
      };
      listeners.add(f);
      setTimeout(f, 0);
      return () => listeners.delete(f);
    },
    onCollection(coll, cb) {
      let last;
      const f = () => {
        const list = childrenOf(load(), coll);
        const v = JSON.stringify(list);
        if (v !== last) {
          last = v;
          cb(list);
        }
      };
      listeners.add(f);
      setTimeout(f, 0);
      return () => listeners.delete(f);
    },
    async transaction(fn) {
      const snapshot = load();
      const writes = [];
      const result = await fn({
        get: async (path) => clone(snapshot[path]),
        set: (path, data, o) => writes.push(['set', path, data, o]),
        delete: (path) => writes.push(['del', path]),
      });
      const db = load();
      writes.forEach((w) => applyWrite(db, w));
      save(db);
      return result;
    },
    async deleteMany(paths) {
      const db = load();
      paths.forEach((p) => delete db[p]);
      save(db);
    },

    async signInParticipant() {
      let uid = sessionStorage.getItem('demo-uid');
      if (!uid) {
        uid = 'demo-' + Math.random().toString(36).slice(2, 10);
        sessionStorage.setItem('demo-uid', uid);
      }
      return uid;
    },
    async login() {},
    async logout() {},
    onAdmin(cb) {
      setTimeout(() => cb({ email: 'demo' }), 0);
      return () => {};
    },
  };
}
