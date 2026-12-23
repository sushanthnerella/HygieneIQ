'use client';
import { useEffect, useState } from 'react';

let ctx: AudioContext | null = null;
/** Browsers only allow sound after a tap, so the waiter taps "Turn on sound" once per shift. */
export function enableSound() { ctx ??= new AudioContext(); void ctx.resume(); beep(); }
export const soundOn = () => ctx?.state === 'running';
function beep() {
  if (!ctx || ctx.state !== 'running') return;
  [0, 0.22, 0.44].forEach((at, i) => {
    const o = ctx!.createOscillator(), g = ctx!.createGain();
    o.frequency.value = i === 1 ? 1175 : 880;
    g.gain.setValueAtTime(0.0001, ctx!.currentTime + at);
    g.gain.exponentialRampToValueAtTime(0.4, ctx!.currentTime + at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx!.currentTime + at + 0.2);
    o.connect(g).connect(ctx!.destination);
    o.start(ctx!.currentTime + at); o.stop(ctx!.currentTime + at + 0.21);
  });
}
/** Rings and vibrates until nothing is waiting. */
export function useRing(active: boolean) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!active) return;
    const go = () => { beep(); navigator.vibrate?.([300, 100, 300]); };
    go();
    const i = setInterval(go, 2000);
    return () => clearInterval(i);
  }, [active]);
  return { on, enable: () => { enableSound(); setOn(true); } };
}
