// Plays blocks of sound sent by the simulation worker.
class Player extends AudioWorkletProcessor {
  constructor() { super(); this.q = []; this.pos = 0; this.len = 0; this.last = [0, 0]; this.k = 0; this.go = false; this.drops = 0; this.port.onmessage = e => { if (e.data.port) { this.w = e.data.port; this.w.onmessage = m => { this.q.push(m.data); this.len += m.data.length / 2; }; } }; }
  process(_, [out]) {
    const L = out[0], R = out[1] ?? out[0];
    if (!this.go && this.len > 1500) this.go = true;
    for (let i = 0; i < L.length; i++) {
      if (this.go && this.q.length) { const b = this.q[0]; this.last[0] = L[i] = b[this.pos++]; this.last[1] = R[i] = b[this.pos++]; this.len--; if (this.pos >= b.length) { this.q.shift(); this.pos = 0; } }
      else { if (this.go) this.port.postMessage(++this.drops); this.go = false; L[i] = this.last[0] *= 0.995; R[i] = this.last[1] *= 0.995; }
    }
    if (++this.k % 3 === 0) this.w?.postMessage(this.len);
    return true;
  }
}
registerProcessor('player', Player);
