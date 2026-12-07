// QRコード表示（qrcode-generator を CDN から読み込み）
export function renderQR(el, text, cellSize = 6) {
  if (!el) return;
  if (typeof window.qrcode !== 'function') {
    el.innerHTML = `<div class="qr-fallback">QRコードを表示できません<br>${text}</div>`;
    return;
  }
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const img = new Image();
  img.src = qr.createDataURL(cellSize, cellSize * 2);
  img.alt = text;
  img.className = 'qr-img';
  el.replaceChildren(img);
}
