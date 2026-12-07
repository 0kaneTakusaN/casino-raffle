// トランプのカード（HTML）
import { parseCode, suitGlyph } from './core.js';

function frontInner(code) {
  if (!code) return '';
  const { suit, num } = parseCode(code);
  const s = suitGlyph(suit);
  return `
    <div class="corner tl"><span class="cn">${num}</span><span class="cs suit">${s}</span></div>
    <div class="center"><span class="big-suit suit">${s}</span><span class="big-num">${num}</span></div>
    <div class="corner br"><span class="cn">${num}</span><span class="cs suit">${s}</span></div>`;
}

export function cardHTML(code, { faceDown = false, extraClass = '' } = {}) {
  const red = code && parseCode(code).suit.red;
  return `<div class="pcard ${red ? 'red' : ''} ${faceDown ? 'face-down' : ''} ${extraClass}" data-code="${code || ''}">
    <div class="pcard-inner">
      <div class="pcard-face pcard-front">${frontInner(code)}</div>
      <div class="pcard-face pcard-back"><div class="back-emblem">♠♥<br>♣♦</div></div>
    </div>
  </div>`;
}

export function setCardFace(el, code) {
  el.dataset.code = code;
  el.classList.toggle('red', parseCode(code).suit.red);
  el.querySelector('.pcard-front').innerHTML = frontInner(code);
}
