/**
 * Phase 6 — Gesture-Gated Procedural WebAudio Ambience & Interaction SFX
 *
 * STRICT AUTOPLAY COMPLIANCE:
 *   - ZERO AudioContext creation until explicit user gesture (`unlock()`).
 *   - Mute toggle cleanly silences master gain node.
 *   - Synthesizes subtle architectural breeze/water plaza ambience, UI ticks,
 *     and non-structural glass/barrier impact crunch + debris clatter.
 */

export function createAudioV5() {
  let ctx = null;
  let master = null;
  let ambGain = null;
  let muted = false;
  let unlocked = false;

  function unlock() {
    if (unlocked) {
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      return true;
    }
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      ctx = new AudioCtx();
      master = ctx.createGain();
      master.gain.value = muted ? 0.0 : 0.42;
      master.connect(ctx.destination);

      // Filtered pink-noise architectural breeze + water plaza ambience
      const len = ctx.sampleRate * 3;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.950 * b2 + w * 0.048;
        ch[i] = (b0 + b1 + b2 + w * 0.018) * 0.25;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'bandpass';
      lp.frequency.value = 340;
      lp.Q.value = 0.65;

      ambGain = ctx.createGain();
      ambGain.gain.value = 0.14;

      src.connect(lp);
      lp.connect(ambGain);
      ambGain.connect(master);
      src.start();

      unlocked = true;
      return true;
    } catch {
      return false;
    }
  }

  function setMuted(m) {
    muted = Boolean(m);
    if (master && ctx) {
      master.gain.setTargetAtTime(muted ? 0.0 : 0.42, ctx.currentTime, 0.04);
    }
    return muted;
  }

  function playClick(pitch = 1.0) {
    if (!unlocked || muted || !ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(620 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(280 * pitch, now + 0.05);
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.055);
      osc.connect(g);
      g.connect(master);
      osc.start(now);
      osc.stop(now + 0.06);
    } catch {}
  }

  function playImpact() {
    if (!unlocked || muted || !ctx) return;
    try {
      const now = ctx.currentTime;
      // Low thud
      const sub = ctx.createOscillator();
      const subG = ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(115, now);
      sub.frequency.exponentialRampToValueAtTime(36, now + 0.35);
      subG.gain.setValueAtTime(0.45, now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      sub.connect(subG); subG.connect(master);
      sub.start(now); sub.stop(now + 0.4);

      // Filtered noise glass/debris shatter burst
      const len = Math.floor(ctx.sampleRate * 0.65);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.14));
      }
      const n = ctx.createBufferSource();
      n.buffer = buf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1800;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.28, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
      n.connect(hp); hp.connect(ng); ng.connect(master);
      n.start(now);
    } catch {}
  }

  return {
    unlock,
    setMuted,
    toggleMute: () => setMuted(!muted),
    isMuted: () => muted,
    isUnlocked: () => unlocked,
    playClick,
    playImpact,
    dispose() {
      if (ctx) { ctx.close().catch(() => {}); ctx = null; }
      unlocked = false;
    }
  };
}
