// Firebase（Firestore + Authentication）用のデータアクセス
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, signInAnonymously, signInWithEmailAndPassword, signOut, onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, deleteDoc, collection, getDocs, onSnapshot,
  runTransaction, writeBatch,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

export function createFirebaseAdapter(config) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const ref = (path) => doc(db, ...path.split('/'));
  const opts = (o) => (o && o.merge ? { merge: true } : {});

  // ログイン状態の復元を待つ
  const authReady = new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, (u) => { unsub(); resolve(u); });
  });

  return {
    mode: 'firebase',

    async getDoc(path) {
      const s = await getDoc(ref(path));
      return s.exists() ? s.data() : null;
    },
    setDoc: (path, data, o) => setDoc(ref(path), data, opts(o)),
    deleteDoc: (path) => deleteDoc(ref(path)),
    async listDocs(coll) {
      const s = await getDocs(collection(db, coll));
      return s.docs.map((d) => ({ id: d.id, data: d.data() }));
    },
    onDoc(path, cb, onError) {
      return onSnapshot(ref(path), (s) => cb(s.exists() ? s.data() : null), (e) => {
        console.error(e);
        onError?.(e);
      });
    },
    onCollection(coll, cb, onError) {
      return onSnapshot(collection(db, coll), (s) => cb(s.docs.map((d) => ({ id: d.id, data: d.data() }))), (e) => {
        console.error(e);
        onError?.(e);
      });
    },
    transaction(fn) {
      return runTransaction(db, (t) =>
        fn({
          async get(path) {
            const s = await t.get(ref(path));
            return s.exists() ? s.data() : null;
          },
          set: (path, data, o) => t.set(ref(path), data, opts(o)),
          delete: (path) => t.delete(ref(path)),
        })
      );
    },
    async deleteMany(paths) {
      for (let i = 0; i < paths.length; i += 400) {
        const b = writeBatch(db);
        paths.slice(i, i + 400).forEach((p) => b.delete(ref(p)));
        await b.commit();
      }
    },

    // 参加者：匿名ログイン（同じブラウザなら同じIDが続く）
    async signInParticipant() {
      await authReady;
      const u = auth.currentUser;
      if (u && !u.isAnonymous) {
        // 運営PCで参加者画面を開いても、管理者が抽選対象に入らないようにする
        throw new Error('このブラウザは管理者としてログイン中のため、参加者として登録できません（管理画面でログアウトするか、別のスマホで開いてください）');
      }
      if (u) return u.uid;
      const cred = await signInAnonymously(auth);
      return cred.user.uid;
    },

    // 管理者：メール/パスワード
    async login(email, password) {
      await signInWithEmailAndPassword(auth, email, password);
    },
    logout: () => signOut(auth),
    onAdmin(cb) {
      return onAuthStateChanged(auth, (u) => cb(u && !u.isAnonymous ? { email: u.email } : null));
    },
  };
}
