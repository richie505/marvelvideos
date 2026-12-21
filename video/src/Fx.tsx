// Motion-graphics layer for ComicVideo: light leaks, wipes, 3D cover title, stat counters, stamps.
import React, { useEffect, useState } from "react";
import {
  AbsoluteFill,
  Easing,
  Img,
  continueRender,
  delayRender,
  interpolate,
  random,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { LightLeak } from "@remotion/light-leaks";
import { evolvePath } from "@remotion/paths";
import { Star } from "@remotion/shapes";
import { ThreeCanvas } from "@remotion/three";
import { noise2D } from "@remotion/noise";
import * as THREE from "three";

export const FONT = "'Inter Display', 'Inter', 'Arial Black', sans-serif";
const RED = "#e3262d";

export type Fx =
  | { type: "cover3d"; title: string; subtitle?: string }
  | { type: "counter"; from: number; to: number; prefix?: string; suffix?: string; label: string; at?: number }
  | { type: "stamp"; text: string; at?: number }
  | { type: "swap"; dir?: "ltr" | "rtl"; at?: number; fromX?: number; toX?: number }
  | { type: "focus"; x: number; y: number };

// ---------- Light leak burst at a section change ----------
// dark lines get a deep red leak, hot lines a warm gold one
export const LeakBurst: React.FC<{ seed: number; dark?: boolean }> = ({ seed, dark }) => (
  <AbsoluteFill style={{ mixBlendMode: "screen", opacity: 0.55, pointerEvents: "none" }}>
    <LightLeak seed={seed} hueShift={dark ? 40 : 0} durationInFrames={40} />
  </AbsoluteFill>
);

// ---------- Section transition: diagonal wipe of the incoming shot ----------
export const wipeClip = (p: number) => {
  // polygon edge sweeps left to right at a slant; p in 0..1
  const a = -20 + p * 140;
  const b = a - 20;
  return `polygon(0% 0%, ${a}% 0%, ${b}% 100%, 0% 100%)`;
};

// ---------- 3D cover intro (Three.js): the comic flies in and turns toward camera ----------
const CoverPlane: React.FC<{ src: string; aspect: number; t: number }> = ({ src, aspect, t }) => {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  const [handle] = useState(() => delayRender("cover texture"));
  useEffect(() => {
    new THREE.TextureLoader().load(
      src,
      (tx) => {
        tx.colorSpace = THREE.SRGBColorSpace;
        tx.anisotropy = 8;
        setTex(tx);
        continueRender(handle);
      },
      undefined,
      () => continueRender(handle),
    );
  }, [src, handle]);
  const h = 3.2;
  const w = h * aspect;
  const rotY = interpolate(t, [0, 1], [-1.05, 0.22]);
  const rotX = interpolate(t, [0, 1], [0.35, -0.04]);
  const z = interpolate(t, [0, 1], [-6, 0]);
  return (
    <group position={[-1.6, 0, z]} rotation={[rotX, rotY, interpolate(t, [0, 1], [0.12, -0.03])]}>
      {tex ? (
        <mesh key="cover">
          <boxGeometry args={[w, h, 0.04]} />
          <meshStandardMaterial attach="material-0" color="#ddd" />
          <meshStandardMaterial attach="material-1" color="#ddd" />
          <meshStandardMaterial attach="material-2" color="#ddd" />
          <meshStandardMaterial attach="material-3" color="#ddd" />
          <meshStandardMaterial attach="material-4" map={tex} roughness={0.55} />
          <meshStandardMaterial attach="material-5" color="#222" />
        </mesh>
      ) : null}
    </group>
  );
};

export const Cover3D: React.FC<{ src: string; width: number; height: number; title: string; subtitle?: string; frames: number }> = ({
  src,
  width,
  height,
  title,
  subtitle,
  frames,
}) => {
  const frame = useCurrentFrame();
  const { width: W, height: H, fps } = useVideoConfig();
  const t = interpolate(frame, [0, Math.min(frames, fps * 2.2)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });
  const drift = interpolate(frame, [0, frames], [0, 1]);
  const textIn = spring({ frame: frame - 18, fps, config: { damping: 14 } });
  const draw = interpolate(frame, [30, 55], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const ev = evolvePath(draw, "M 0 8 L 640 8");
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <Img
        src={src}
        style={{
          position: "absolute",
          width: "100%",
          height: "100%",
          objectFit: "cover",
          filter: "blur(30px) brightness(0.3) saturate(1.3)",
          transform: `scale(${1.2 + 0.05 * drift})`,
        }}
      />
      <ThreeCanvas width={W} height={H} camera={{ position: [0, 0, 6], fov: 40 }}>
        <ambientLight intensity={0.9} />
        <directionalLight position={[3, 2, 5]} intensity={1.6} />
        <pointLight position={[-4, -2, 3]} intensity={12} color={RED} />
        <CoverPlane src={src} aspect={width / height} t={t + drift * 0.06} />
      </ThreeCanvas>
      <div
        style={{
          position: "absolute",
          right: 140,
          top: H * 0.36,
          width: 700,
          opacity: textIn,
          transform: `translateY(${(1 - textIn) * 40}px)`,
        }}
      >
        <div style={{ fontFamily: FONT, fontWeight: 900, fontSize: Math.min(130, Math.round(1040 / Math.max(...title.split(" ").map((w) => w.length)))), color: "#fff", lineHeight: 1, textShadow: "0 8px 30px #000" }}>
          {title}
        </div>
        <svg width={660} height={18} style={{ display: "block", margin: "10px 0" }}>
          <path d="M 0 8 L 640 8" stroke={RED} strokeWidth={10} fill="none" {...ev} />
        </svg>
        {subtitle ? (
          <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 40, color: "#ddd", letterSpacing: 3 }}>{subtitle}</div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};

// ---------- Animated stat counter with a spinning star badge ----------
export const Counter: React.FC<{ fx: Extract<Fx, { type: "counter" }>; frames: number }> = ({ fx, frames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 11, mass: 0.6 } });
  const n = Math.round(
    interpolate(frame, [6, 6 + fps * 1.1], [fx.from, fx.to], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.quad),
    }),
  );
  const out = interpolate(frame, [frames - 10, frames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const hit = frame > 6 + fps * 1.1 ? spring({ frame: frame - (6 + fps * 1.1), fps, config: { damping: 8 } }) : 0;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          right: 110,
          top: 90,
          width: 360,
          height: 360,
          opacity: out,
          transform: `scale(${pop * (1 + 0.08 * Math.sin(hit * Math.PI))})`,
        }}
      >
        <div style={{ position: "absolute", inset: 0, transform: `rotate(${frame * 0.8}deg)` }}>
          <Star points={12} innerRadius={140} outerRadius={180} fill={RED} stroke="#000" strokeWidth={6} />
        </div>
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            fontFamily: FONT,
            color: "#fff",
            textShadow: "0 4px 0 #000",
          }}
        >
          <div style={{ fontWeight: 900, fontSize: 120, lineHeight: 1 }}>
            {fx.prefix ?? ""}
            {n}
            {fx.suffix ?? ""}
          </div>
          <div style={{ fontWeight: 800, fontSize: 30, letterSpacing: 4, marginTop: 6 }}>{fx.label}</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------- Comic "stamp" word that slams in ----------
export const Stamp: React.FC<{ text: string; frames: number }> = ({ text, frames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame, fps, config: { damping: 9, mass: 0.5 } });
  const out = interpolate(frame, [frames - 8, frames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "flex-end", paddingBottom: 120, pointerEvents: "none" }}>
      <div
        style={{
          fontFamily: FONT,
          fontWeight: 900,
          fontSize: 120,
          color: "#fff",
          background: RED,
          padding: "4px 36px",
          border: "6px solid #000",
          boxShadow: "10px 10px 0 #000",
          opacity: out,
          transform: `rotate(-4deg) scale(${interpolate(s, [0, 1], [2.4, 1])})`,
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
};


// ---------- Speed lines: streaks for whip transitions and shot/reverse-shot glides ----------
export const SpeedLines: React.FC<{ frames: number; dir?: 1 | -1; seed?: number }> = ({ frames, dir = 1, seed = 0 }) => {
  const frame = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  const env = interpolate(frame, [0, frames * 0.3, frames * 0.7, frames], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const lines = Array.from({ length: 34 }, (_, i) => {
    const y = random(`y${seed}-${i}`) * H;
    const len = 200 + random(`l${seed}-${i}`) * 700;
    const speed = 90 + random(`s${seed}-${i}`) * 120;
    const x0 = random(`x${seed}-${i}`) * (W + len) - len;
    const x = dir === 1 ? ((x0 + frame * speed) % (W + len)) - len : W - (((x0 + frame * speed) % (W + len)) - len) - len;
    const th = 1 + random(`t${seed}-${i}`) * 3;
    return <rect key={i} x={x} y={y} width={len} height={th} fill="#fff" opacity={0.25 + 0.5 * random(`o${seed}-${i}`)} />;
  });
  return (
    <AbsoluteFill style={{ opacity: env * 0.7, mixBlendMode: "screen", pointerEvents: "none" }}>
      <svg width={W} height={H}>{lines}</svg>
    </AbsoluteFill>
  );
};

// ---------- Embers rising: for Mephisto / Hell lines ----------
export const Embers: React.FC<{ frames: number; seed: number }> = ({ frames, seed }) => {
  const frame = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  const env = interpolate(frame, [0, Math.min(15, frames / 3), Math.max(Math.min(15, frames / 3) + 0.01, frames - 12), Math.max(frames, Math.min(15, frames / 3) + 0.02)], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const dots = Array.from({ length: 40 }, (_, i) => {
    const sp = 2 + random(`es${seed}-${i}`) * 5;
    const y = H + 40 - ((random(`ey${seed}-${i}`) * (H + 80) + frame * sp) % (H + 80));
    const x = random(`ex${seed}-${i}`) * W + noise2D(`ew${seed}-${i}`, frame / 40, 0) * 40;
    const r = 2 + random(`er${seed}-${i}`) * 5;
    const flick = 0.5 + 0.5 * noise2D(`ef${seed}-${i}`, frame / 6, 0);
    return (
      <div
        key={i}
        style={{
          position: "absolute",
          left: x,
          top: y,
          width: r * 2,
          height: r * 2,
          borderRadius: "50%",
          background: "radial-gradient(circle, #fff3c0 0%, #ff8a1e 40%, rgba(255,60,0,0) 70%)",
          opacity: flick,
          boxShadow: `0 0 ${r * 3}px #ff5a00`,
        }}
      />
    );
  });
  return <AbsoluteFill style={{ opacity: env * 0.8, mixBlendMode: "screen", pointerEvents: "none" }}>{dots}</AbsoluteFill>;
};

// ---------- Halftone dot flash on scene transitions ----------
export const HalftoneFlash: React.FC<{ frames: number }> = ({ frames }) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [0, frames], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const op = interpolate(p, [0, 0.35, 1], [0, 0.55, 0]);
  const size = interpolate(p, [0, 1], [26, 10]);
  return (
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        opacity: op,
        mixBlendMode: "multiply",
        backgroundImage: `radial-gradient(circle, #000 ${30 + 20 * (1 - p)}%, transparent ${32 + 20 * (1 - p)}%)`,
        backgroundSize: `${size}px ${size}px`,
        maskImage: `radial-gradient(circle at 50% 50%, transparent ${p * 60}%, #000 ${p * 60 + 25}%)`,
        WebkitMaskImage: `radial-gradient(circle at 50% 50%, transparent ${p * 60}%, #000 ${p * 60 + 25}%)`,
      }}
    />
  );
};

// ---------- Flashback (recap of earlier issues): old-film grade, grain, scratches, flicker ----------
export const FilmLook: React.FC<{ seed?: number }> = ({ seed = 0 }) => {
  const frame = useCurrentFrame();
  const flicker = 0.06 + 0.05 * random(`fl${seed}-${frame}`);
  const scratches = [0, 1, 2].map((k) => {
    const life = Math.floor((frame + k * 7) / 9);
    const show = random(`sc${seed}-${k}-${life}`) > 0.45;
    const x = random(`sx${seed}-${k}-${life}`) * 100;
    return show ? (
      <div key={k} style={{ position: "absolute", left: `${x}%`, top: 0, bottom: 0, width: 2, background: "rgba(255,245,220,0.35)" }} />
    ) : null;
  });
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <AbsoluteFill style={{ backgroundColor: "#3a2410", mixBlendMode: "soft-light", opacity: 0.45 }} />
      <svg width="100%" height="100%" style={{ position: "absolute", opacity: 0.22, mixBlendMode: "overlay" }}>
        <filter id={`grain${seed}`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={(frame % 24) + seed} />
        </filter>
        <rect width="100%" height="100%" filter={`url(#grain${seed})`} />
      </svg>
      {scratches}
      <AbsoluteFill style={{ backgroundColor: "#000", opacity: flicker }} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(20,10,0,0.75) 100%)" }} />
    </AbsoluteFill>
  );
};

// VHS-style rewind into a flashback: tracking bands, RGB split, a rewind glyph.
export const RewindFx: React.FC<{ frames: number; forward?: boolean }> = ({ frames, forward = false }) => {
  const frame = useCurrentFrame();
  const p = frame / frames;
  const o = interpolate(p, [0, 0.15, 0.7, 1], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const bands = [0, 1, 2, 3].map((k) => {
    const y = ((random(`rb${k}`) * 100 + (forward ? 1 : -1) * frame * (9 + k * 4)) % 110 + 110) % 110 - 5;
    return (
      <div
        key={k}
        style={{
          position: "absolute", left: 0, right: 0, top: `${y}%`, height: 18 + k * 10,
          background: "linear-gradient(90deg, rgba(255,0,60,0.35), rgba(255,255,255,0.55), rgba(0,200,255,0.35))",
          mixBlendMode: "screen", transform: `translateX(${(k % 2 ? 1 : -1) * 30}px)`,
        }}
      />
    );
  });
  const glyph = forward ? "\u25B6\u25B6" : "\u25C0\u25C0";
  return (
    <AbsoluteFill style={{ pointerEvents: "none", opacity: o }}>
      {bands}
      <AbsoluteFill style={{ background: "repeating-linear-gradient(0deg, rgba(0,0,0,0.18) 0 2px, rgba(0,0,0,0) 2px 5px)" }} />
      <div
        style={{
          position: "absolute", left: 70, top: 60, fontFamily: "Arial Black, sans-serif", fontSize: 92, color: "#fff",
          textShadow: "-5px 0 rgba(255,0,60,0.8), 5px 0 rgba(0,200,255,0.8)", opacity: Math.floor(frame / 4) % 2 ? 1 : 0.55,
        }}
      >
        {glyph}
      </div>
    </AbsoluteFill>
  );
};
