'use client';

import React, { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { ArrowRight, Eye, EyeOff, Loader2 } from 'lucide-react';
import './auth-scene.css';

/**
 * The moving background of the sign-in and PIN screens: five fluid ribbons in the logo's colours and a white sheet with a wave
 * for an edge. Everything is drawn from one clock, so the ribbons flow without a seam between splash, sign-in, PIN and unlock.
 * It is decoration only: the form underneath is ready from the first frame, and any tap or key skips the splash.
 */
const RIBBONS: [string, string, string][] = [["#0b1230", "#172554", "#1e3a8a"], ["#4c1d95", "#7e22ce", "#a21caf"], ["#1d4ed8", "#0284c7", "#22b8f0"], ["#581c87", "#9333ea", "#c026d3"], ["#050a1f", "#0b1536", "#111d4a"]];
const STEPS = 28, SPLASH = 1150, FLOW = 1150;
const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n)), mix = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (k: number) => { const x = clamp(k); return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2; };
const still = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Smooth Bezier curve through sampled points: each sample is a control point and each midpoint is an anchor. */
const curve = (p: [number, number][]) => { let d = `${p[0]![0].toFixed(1)} ${p[0]![1].toFixed(1)}`; for (let i = 1; i < p.length - 1; i++) { const [x, y] = p[i]!, n = p[i + 1]!; d += ` Q${x.toFixed(1)} ${y.toFixed(1)} ${((x + n[0]) / 2).toFixed(1)} ${((y + n[1]) / 2).toFixed(1)}`; } const e = p.at(-1)!; return `${d} L${e[0].toFixed(1)} ${e[1].toFixed(1)}`; };
let splashShown = false;

export function AuthScene({ mode, heading, sub, logo: logoSrc, corner, leaving, children }: { logo: string; mode: "login" | "pin"; heading: string; sub?: string; corner?: ReactNode; leaving: boolean; children: ReactNode }) {
  const box = useRef<HTMLElement>(null), logo = useRef<HTMLImageElement>(null), svg = useRef<SVGSVGElement>(null), want = useRef({ mode, leaving });
  want.current = { mode, leaving };
  const first = useRef(!splashShown && !still());
  useEffect(() => { splashShown = true; }, []);
  useLayoutEffect(() => {
    const el = box.current!, paths = [...svg.current!.querySelectorAll("path")], grads = [...svg.current!.querySelectorAll("linearGradient")], calm = still();
    let W = 0, H = 0, tall = 0, frame = 0, start = 0, last = 0, m = want.current.mode === "pin" ? 1 : 0, out = 0, skip = 0;
    const wait = first.current ? SPLASH : 0, flow = first.current ? FLOW : 700;
    const measure = () => {
      const w = el.clientWidth;
      // A phone keyboard makes the window shorter. The waves keep their place instead of jumping.
      tall = w === W ? Math.max(tall, innerHeight) : innerHeight; W = w; H = el.clientHeight;
      svg.current!.setAttribute("viewBox", `0 0 ${W} ${H}`);
    };
    const head = (k: number) => mix(clamp(tall * 0.37, 215, 370), clamp(tall * 0.255, 138, 270), k);
    let odd = false;
    const draw = (now: number) => {
      // Once everything has settled, half the frames are enough for a slow drift and save the phone's battery.
      if (start && !want.current.leaving && now - start + skip > wait + flow + 900 && m === (want.current.mode === "pin" ? 1 : 0) && (odd = !odd)) { frame = requestAnimationFrame(draw); return; }
      start ||= now; const dt = last ? Math.min(now - last, 60) : 16; last = now;
      const goal = want.current.mode === "pin" ? 1 : 0; m = calm ? goal : Math.abs(goal - m) < 0.001 ? goal : m + (goal - m) * (1 - Math.exp(-dt / 210));
      out = want.current.leaving ? clamp(out + dt / 260) : 0;
      const at = now - start + skip, T = calm ? 0 : now / 1000, desk = W >= 1024, h = desk ? H : head(m), c = ease(out);
      if (!desk) el.style.setProperty("--head", `${h.toFixed(1)}px`);
      const swing = Math.sin(Math.PI * m) * 0.2; // the sweep between sign-in and PIN
      for (let k = 0; k < 5; k++) {
        const e = calm ? 1 : ease((at - wait - k * 70) / flow), pts: [number, number][] = [];
        for (let i = 0; i <= STEPS; i++) {
          const u = i / STEPS, gap = 0.035 + 0.115 * u + 0.012 * Math.sin(T * 0.5 + k);
          const wave = 0.29 + 0.13 * Math.sin(Math.PI * (u * 1.3 + 0.05) + m * 1.15 + 0.16 * Math.sin(T * 0.42 + k * 0.7)) - 0.3 * u * u * (1 - 0.75 * m) + swing * (u - 0.4) + 0.016 * Math.sin(T * 0.8 + u * 5 + k);
          const from = 1.12 + u * 1.7 + k * 0.05; // steep and below the screen, so the left edge arrives first
          pts.push([u * W, mix(mix(from * H, (wave + k * gap) * h, e), k === 4 ? -0.1 * H : (wave + k * gap) * h, c)]);
        }
        paths[k]!.setAttribute("d", `M${curve(pts)} L${W} ${H + 2} L0 ${H + 2} Z`);
        grads[k]!.setAttribute("gradientTransform", `translate(${(0.22 * Math.sin(T * 0.35 + k * 0.9)).toFixed(3)} 0)`);
      }
      const s = calm ? 1 : ease((at - wait - 160) / flow), panel = Math.min(580, W * 0.44);
      for (let j = 0; j < 3; j++) { // two coloured edges trail the white sheet
        const lag = calm ? 1 : ease((at - wait - 160 + (2 - j) * 70) / flow), back = (2 - j) * (desk ? 13 : 7) * (1 + 1.8 * Math.sin(Math.PI * s)), pts: [number, number][] = [];
        for (let i = 0; i <= STEPS; i++) {
          const u = i / STEPS, w = Math.sin(Math.PI * (u * 1.35 + 0.55 + m * 0.5) + T * 0.45 + j * 0.25) * (desk ? 30 : 13) + Math.sin(u * 7 + T * 0.6) * (desk ? 7 : 3);
          if (desk) pts.push([mix(mix(W + 90 + 120 * Math.sin(Math.PI * u), W - panel + w - back, lag), W + 120, c), u * H]); else pts.push([u * W, mix(mix(H + 60 + 80 * u, h + w - back, lag), H + 70, c)]);
        }
        paths[5 + j]!.setAttribute("d", desk ? `M${curve(pts)} L${W + 130} ${H} L${W + 130} 0 Z` : `M${curve(pts)} L${W} ${H + 80} L0 ${H + 80} Z`);
      }
      if (!calm) frame = requestAnimationFrame(draw);
    };
    measure();
    const seen = new ResizeObserver(() => { measure(); if (calm) draw(performance.now()); }); seen.observe(el);
    let move: Animation | undefined;
    if (!calm) {
      const r = logo.current!.getBoundingClientRect(), dx = W / 2 - (r.left + r.width / 2), dy = innerHeight / 2 - (r.top + r.height / 2), big = `translate(${dx}px, ${dy}px) scale(${W >= 1024 ? 1.7 : 2.1})`;
      move = logo.current!.animate(first.current ? [{ opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(1.2)`, easing: "cubic-bezier(0.2, 0.9, 0.2, 1.1)" }, { opacity: 1, transform: big, offset: 0.27, easing: "linear" }, { opacity: 1, transform: big, offset: 0.5, easing: "cubic-bezier(0.65, 0, 0.2, 1)" }, { opacity: 1, transform: "none" }] : [{ opacity: 0, transform: "scale(0.85)" }, { opacity: 1, transform: "none" }], { duration: first.current ? SPLASH + FLOW : 420, easing: "ease-out" });
    }
    // Whoever is in a hurry goes straight to the form.
    const hurry = () => { if (!first.current || skip || !start) return; const left = wait - (performance.now() - start); if (left > 0) { skip = left; if (move) move.currentTime = Math.max(Number(move.currentTime ?? 0), SPLASH); el.style.setProperty("--wait", "0ms"); } };
    addEventListener("pointerdown", hurry); addEventListener("keydown", hurry);
    draw(performance.now());
    const calmDown = setTimeout(() => { el.style.setProperty("--wait", "0ms"); el.style.setProperty("--late", "0ms"); }, wait + flow + 900);
    return () => { clearTimeout(calmDown); cancelAnimationFrame(frame); seen.disconnect(); move?.cancel(); removeEventListener("pointerdown", hurry); removeEventListener("keydown", hurry); };
  }, []);
  return <main ref={box} suppressHydrationWarning className="auth" data-mode={mode} data-leaving={leaving || undefined} style={{ "--wait": first.current ? `${SPLASH + 250}ms` : "120ms", "--late": first.current ? "420ms" : "0ms" } as React.CSSProperties}>
    <svg ref={svg} className="auth-waves" preserveAspectRatio="none" aria-hidden><defs>{RIBBONS.map((c, k) => <linearGradient key={k} id={`rb${k}`} x1="-0.2" x2="1.2" y1="0" y2="0.25">{c.map((x, i) => <stop key={i} offset={i / 2} stopColor={x} />)}</linearGradient>)}</defs>{RIBBONS.map((_, k) => <path key={k} fill={`url(#rb${k})`} />)}<path fill="#a21caf" /><path fill="#22b8f0" /><path fill="#fff" /></svg>
    <header className="auth-head"><img ref={logo} src={logoSrc} alt="Frency World" className="auth-logo" />{corner && <div className="auth-corner">{corner}</div>}
      <div key={heading} className="auth-title"><h1>{heading}</h1>{sub && <p>{sub}</p>}</div></header>
    <section className="auth-sheet" aria-label="Sign in"><div key={mode} className="auth-body">{children}</div></section></main>;
}

/** After a successful sign-in the last wave slides up and uncovers the first screen, which is already loaded and usable behind it. */
export const curtain = { due: false };
export function Curtain() {
  const due = useRef(curtain.due);
  useEffect(() => { curtain.due = false; }, []);
  return due.current && !still() ? <div className="auth-curtain" aria-hidden><svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M0 0H100V88C82 100 66 78 46 88S14 100 0 90Z" fill="#a21caf" /><path d="M0 0H100V84C82 97 66 74 46 85S14 96 0 86Z" fill="#0b1536" /></svg></div> : null;
}

/** Text field with a floating label and a line that fills with colour while typing. */
export function LineField({ icon: Icon, label, value, onValue, type = 'text', ...rest }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; onValue: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const id = React.useId();
  const [show, setShow] = React.useState(false);
  const secret = type === 'password';
  return (
    <div className="auth-field">
      <Icon className="auth-field-icon" />
      <input {...rest} id={id} type={secret && show ? 'text' : type} value={value} onChange={(e) => onValue(e.target.value)} placeholder=" " />
      <label htmlFor={id}>{label}</label>
      <i aria-hidden />
      {secret && (
        <button type="button" aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>
          {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </button>
      )}
    </div>
  );
}

export function GoButton({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button type="submit" disabled={busy} aria-busy={busy} className="auth-go">
      <span>{children}</span>
      {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <ArrowRight className="h-5 w-5" aria-hidden />}
    </button>
  );
}
