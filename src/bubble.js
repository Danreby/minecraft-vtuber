// The speech bubble beside the head: plain page text over the model, so it stays sharp at any source
// size, wraps, and never leaves the picture however close the camera is.
import * as THREE from 'three';

const _head = new THREE.Vector3(), _edge = new THREE.Vector3(), _right = new THREE.Vector3();

export class SpeechBubble {
  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'bubble';
    document.body.appendChild(this.el);
    this.text = '';
  }

  update(text, headGroup, camera) {
    if (text !== this.text) {
      this.text = text;
      if (text) this.el.textContent = text;   // the old words stay while it fades out
      this.el.classList.toggle('show', !!text);
    }
    if (!text) return;
    // Beside the forehead, on the right of the picture. The head is 8 pixels wide and tall, pivoting at the neck.
    headGroup.getWorldPosition(_head);
    const scale = headGroup.getWorldScale(_edge).x;
    _head.y += 5 * scale;
    _right.setFromMatrixColumn(camera.matrixWorld, 0);
    _edge.copy(_head).addScaledVector(_right, 5.5 * scale).project(camera);
    const W = window.innerWidth, H = window.innerHeight, m = 0.02 * Math.min(W, H);
    const w = this.el.offsetWidth, h = this.el.offsetHeight;
    const x = Math.max(m, Math.min(W - w - m, (_edge.x + 1) / 2 * W + m));
    const y = Math.max(m, Math.min(H - h - m, (1 - _edge.y) / 2 * H - h));
    this.el.style.left = `${x.toFixed(1)}px`;
    this.el.style.top = `${y.toFixed(1)}px`;
  }
}
