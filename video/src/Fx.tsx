// Motion-graphics layer for ComicVideo: section cards, light leaks, 3D cover intro, stat counters.
import React, { useEffect, useMemo, useState } from "react";
import {
  AbsoluteFill,
  Easing,
  Img,
  continueRender,
  delayRender,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { LightLeak } from "@remotion/light-leaks";
import { evolvePath } from "@remotion/paths";
import { Star } from "@remotion/shapes";
import { ThreeCanvas } from "@remotion/three";
import * as THREE from "three";

export const FONT = "'Inter Display', 'Inter', 'Arial Black', sans-serif";
const RED = "#e3262d";

export type Fx =
  | { type: "cover3d"; title: string; subtitle?: string }
  | { type: "counter"; from: number; to: number; prefix?: string; suffix?: string; label: string; at?: number }
  | { type: "stamp"; text: string; at?: number };

// ---------- Section card: chapter number + title with a drawn-on underline ----------
export const SectionCard: React.FC<{ index: number; title: string }> = ({ index, title }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const inS = spring({ frame, fps, config: { damping: 16, mass: 0.7 } });
  const out = interpolate(frame, [fps * 2.6, fps * 3.1], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const draw = interpolate(frame, [6, 26], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });
  const path = "M 0 10 C 120 2, 260 16, 420 8 S 640 4, 700 10";
  const ev = evolvePath(draw, path);
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          left: 90,
          bottom: 110,
          opacity: out,
          transform: `translateX(${(1 - inS) * -80}px)`,
        }}
      >
        <div
          style={{
            display: "inline-block",
            background: RED,
            color: "#fff",
            fontFamily: FONT,
            fontWeight: 800,
            fontSize: 26,
            letterSpacing: 6,
            padding: "6px 16px",
            transform: "skewX(-10deg)",
          }}
        >
          CHAPTER {String(index).padStart(2, "0")}
        </div>
        <div
          style={{
            fontFamily: FONT,
            fontWeight: 900,
            fontSize: 92,
            color: "#fff",
            lineHeight: 1.05,
            marginTop: 10,
            textShadow: "0 6px 24px rgba(0,0,0,0.85), 0 0 2px #000",
            letterSpacing: 1,
          }}
        >
          {title}
        </div>
        <svg width={720} height={24} style={{ display: "block", marginTop: 4 }}>
          <path d={path} stroke={RED} strokeWidth={8} fill="none" strokeLinecap="round" {...ev} />
        </svg>
      </div>
    </AbsoluteFill>
  );
};

// ---------- Light leak burst at a section change ----------
export const LeakBurst: React.FC<{ seed: number }> = ({ seed }) => (
  <AbsoluteFill style={{ mixBlendMode: "screen", opacity: 0.85, pointerEvents: "none" }}>
    <LightLeak seed={seed} hueShift={(seed * 47) % 360} durationInFrames={40} />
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
        <div style={{ fontFamily: FONT, fontWeight: 900, fontSize: 130, color: "#fff", lineHeight: 1, textShadow: "0 8px 30px #000" }}>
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

// Subtle vignette over everything.
export const Vignette: React.FC = () =>
  useMemo(
    () => (
      <AbsoluteFill
        style={{ background: "radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%)", pointerEvents: "none" }}
      />
    ),
    [],
  );
