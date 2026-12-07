// Firebase か デモモード かを選んで API を返す
import { firebaseConfig } from './firebase-config.js';
import { createApi } from './api.js';

let apiPromise = null;

export function getApi() {
  if (!apiPromise) {
    apiPromise = (async () => {
      let adapter;
      // URL に ?demo を付けると、本番データに触れずにデモモードで動く
      const forceDemo = new URLSearchParams(location.search).has('demo');
      if (firebaseConfig && firebaseConfig.apiKey && !forceDemo) {
        const m = await import('./adapter-firebase.js');
        adapter = m.createFirebaseAdapter(firebaseConfig);
      } else {
        const m = await import('./adapter-demo.js');
        adapter = m.createDemoAdapter();
      }
      return createApi(adapter);
    })();
  }
  return apiPromise;
}

export function showModeBadge(api) {
  if (api.mode !== 'demo') return;
  // 画面間のリンクもデモモードのままにする
  if (new URLSearchParams(location.search).has('demo')) {
    document.querySelectorAll('a[href$=".html"]').forEach((a) => (a.href = a.getAttribute('href') + '?demo'));
  }
  const el = document.createElement('div');
  el.className = 'mode-badge';
  el.textContent = 'デモモード（このブラウザ内だけで動作）';
  document.body.appendChild(el);
}
