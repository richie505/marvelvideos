// Motion-graphics layer for ComicVideo: section cards, light leaks, 3D cover intro, stat counters.
import React, { useEffect, useState } from "react";
import {
  AbsoluteFill,
  Easing,
  Img,
  continueRender,
  delayRender,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { LightLeak } from "@remotion/light-leaks";
import { ThreeCanvas } from "@remotion/three";
import * as THREE from "three";

const RED = "#e3262d";

export type Fx = { type: "cover3d" };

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
const CoverPlane: React.FC<{ src: string; aspect: number; t: number; x: number }> = ({ src, aspect, t, x }) => {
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
    <group position={[x, 0, z]} rotation={[rotX, rotY, interpolate(t, [0, 1], [0.12, -0.03])]}>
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

export const Cover3D: React.FC<{ src: string; width: number; height: number; frames: number }> = ({ src, width, height, frames }) => {
  const frame = useCurrentFrame();
  const { width: W, height: H, fps } = useVideoConfig();
  const t = interpolate(frame, [0, Math.min(frames, fps * 2.2)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });
  const drift = interpolate(frame, [0, frames], [0, 1]);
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
        <CoverPlane src={src} aspect={width / height} t={t + drift * 0.06} x={0} />
      </ThreeCanvas>
    </AbsoluteFill>
  );
};

