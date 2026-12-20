import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { noise2D } from "@remotion/noise";
import { Counter, Cover3D, Fx, LeakBurst, SectionCard, Stamp, Vignette, wipeClip } from "./Fx";

export type Motion = "cut" | "push" | "pull" | "pan" | "hold" | "auto";

export type Shot = {
  panel: string;
  motion: Motion;
  text: string;
  start: number;
  end: number;
  file: string;
  width: number;
  height: number;
  section?: string;
  sectionIndex?: number;
  sectionStart?: boolean;
  fx?: Fx[];
};

export type ShotsFile = { duration: number; shots: Shot[] };

export type ComicProps = {
  project: string;
  music: string; // file in public/<project>/, empty for none
  musicVolume: number;
  maxUpscale: number; // above this, show the panel whole over a blurred copy instead of over-enlarging it
  fx?: boolean; // motion graphics on (default true)
  data?: ShotsFile;
};

const ease = Easing.bezier(0.45, 0, 0.25, 1);

// Pick a motion when the beats file says "auto": vary it so no two shots feel the same.
function resolveMotion(shot: Shot, index: number, overflow: number, seconds: number): Motion {
  if (shot.motion !== "auto") return shot.motion;
  if (seconds < 1.8) return "cut";
  if (overflow > 1.25 && seconds > 2.5) return "pan";
  return index % 3 === 2 ? "pull" : "push";
}

// Points of interest for push/pull, cycled so the camera doesn't always aim at the centre.
const FOCUS: [number, number][] = [
  [0.5, 0.35],
  [0.4, 0.45],
  [0.6, 0.4],
  [0.5, 0.55],
];

// Organic handheld drift from Perlin-style noise, so held shots breathe.
const Drift: React.FC<{ seed: number; children: React.ReactNode }> = ({ seed, children }) => {
  const frame = useCurrentFrame();
  const k = frame / 90;
  const x = noise2D(`x${seed}`, k, 0) * 9;
  const y = noise2D(`y${seed}`, k, 0) * 7;
  const r = noise2D(`r${seed}`, k * 0.7, 0) * 0.25;
  return (
    <AbsoluteFill style={{ transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(1.025)` }}>{children}</AbsoluteFill>
  );
};

const Panel: React.FC<{ shot: Shot; index: number; frames: number; project: string; maxUpscale: number }> = ({
  shot,
  index,
  frames,
  project,
  maxUpscale,
}) => {
  const frame = useCurrentFrame();
  const { width: W, height: H, fps } = useVideoConfig();
  const src = staticFile(`${project}/${shot.file}`);
  const t = interpolate(frame, [0, Math.max(1, frames - 1)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: ease,
  });

  const cover = Math.max(W / shot.width, H / shot.height);
  const seconds = frames / fps;

  // Small panel: enlarging it to fill 16:9 would blur it, so frame it over a dark blurred copy.
  if (cover > maxUpscale) {
    const fit = Math.min((H * 0.94) / shot.height, (W * 0.94) / shot.width);
    const z = 1 + 0.04 * t;
    return (
      <AbsoluteFill style={{ backgroundColor: "#000", overflow: "hidden" }}>
        <Img
          src={src}
          style={{
            position: "absolute",
            width: "100%",
            height: "100%",
            objectFit: "cover",
            filter: "blur(40px) brightness(0.35)",
            transform: "scale(1.15)",
          }}
        />
        <Img
          src={src}
          style={{
            position: "absolute",
            width: shot.width * fit * z,
            height: shot.height * fit * z,
            left: (W - shot.width * fit * z) / 2,
            top: (H - shot.height * fit * z) / 2,
            boxShadow: "0 20px 60px rgba(0,0,0,0.7)",
          }}
        />
      </AbsoluteFill>
    );
  }

  const baseW = shot.width * cover;
  const baseH = shot.height * cover;
  const overflow = Math.max(baseW / W, baseH / H);
  const motion = resolveMotion(shot, index, overflow, seconds);
  const [fx, fy] = FOCUS[index % FOCUS.length];

  let z = 1;
  let x: number;
  let y: number;
  const clampX = (v: number, iw: number) => Math.min(0, Math.max(W - iw, v));
  const clampY = (v: number, ih: number) => Math.min(0, Math.max(H - ih, v));

  if (motion === "pan") {
    // reveal the long side of the panel: top to bottom for tall art, left to right for wide art
    const tall = baseH - H > baseW - W;
    x = tall ? (W - baseW) / 2 : interpolate(t, [0, 1], [0, W - baseW]);
    y = tall ? interpolate(t, [0, 1], [0, H - baseH]) : (H - baseH) / 2;
  } else {
    const amount = Math.min(0.12, 0.03 * seconds);
    if (motion === "push") z = 1 + amount * t;
    else if (motion === "pull") z = 1 + amount * (1 - t);
    else if (motion === "cut") z = 1 + 0.02 * t; // barely-there drift so the frame never looks frozen
    const iw = baseW * z;
    const ih = baseH * z;
    x = clampX(W / 2 - iw * fx, iw);
    y = clampY(H / 2 - ih * fy, ih);
  }

  return (
    <AbsoluteFill style={{ backgroundColor: "#000", overflow: "hidden" }}>
      <Img
        src={src}
        style={{ position: "absolute", left: x, top: y, width: baseW * z, height: baseH * z }}
      />
    </AbsoluteFill>
  );
};

const XF = 6; // crossfade frames between shots
const WIPE = 12; // wipe frames at a section change

const ShotLayer: React.FC<{
  shot: Shot;
  index: number;
  frames: number;
  project: string;
  maxUpscale: number;
  fxOn: boolean;
  first: boolean;
}> = ({ shot, index, frames, project, maxUpscale, fxOn, first }) => {
  const frame = useCurrentFrame();
  const cover = fxOn ? shot.fx?.find((f) => f.type === "cover3d") : undefined;
  let style: React.CSSProperties = {};
  if (fxOn && !first) {
    if (shot.sectionStart) {
      const p = interpolate(frame, [0, WIPE], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
      if (p < 1) style = { clipPath: wipeClip(p) };
    } else {
      style = { opacity: interpolate(frame, [0, XF], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) };
    }
  }
  const body =
    cover && cover.type === "cover3d" ? (
      <Cover3D
        src={staticFile(`${project}/${shot.file}`)}
        width={shot.width}
        height={shot.height}
        title={cover.title}
        subtitle={cover.subtitle}
        frames={frames}
      />
    ) : fxOn ? (
      <Drift seed={index}>
        <Panel shot={shot} index={index} frames={frames} project={project} maxUpscale={maxUpscale} />
      </Drift>
    ) : (
      <Panel shot={shot} index={index} frames={frames} project={project} maxUpscale={maxUpscale} />
    );
  return <AbsoluteFill style={{ backgroundColor: "#000", overflow: "hidden", ...style }}>{body}</AbsoluteFill>;
};

export const ComicVideo: React.FC<ComicProps> = ({ project, music, musicVolume, maxUpscale, fx = true, data }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  if (!data) return null;

  const fade = interpolate(frame, [0, 12, durationInFrames - 18, durationInFrames], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const spans = data.shots.map((shot, i) => {
    const from = Math.round(shot.start * fps);
    const to = i === data.shots.length - 1 ? durationInFrames : Math.round(data.shots[i + 1].start * fps);
    return { from, frames: Math.max(1, to - from) };
  });

  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <AbsoluteFill style={{ opacity: fade }}>
        {data.shots.map((shot, i) => {
          const { from, frames } = spans[i];
          const last = i === data.shots.length - 1;
          const tail = fx && !last ? (data.shots[i + 1].sectionStart ? WIPE : XF) : 0;
          return (
            <Sequence key={i} from={from} durationInFrames={frames + tail} layout="none">
              <ShotLayer shot={shot} index={i} frames={frames} project={project} maxUpscale={maxUpscale} fxOn={fx} first={i === 0} />
            </Sequence>
          );
        })}
        {fx ? <Vignette /> : null}
        {fx
          ? data.shots.map((shot, i) => {
              const { from, frames } = spans[i];
              const items: React.ReactNode[] = [];
              if (shot.sectionStart && i > 0) {
                items.push(
                  <Sequence key={`leak${i}`} from={Math.max(0, from - 12)} durationInFrames={40} layout="none">
                    <LeakBurst seed={i} />
                  </Sequence>,
                );
                if (shot.section && shot.sectionIndex)
                  items.push(
                    <Sequence key={`card${i}`} from={from + 8} durationInFrames={Math.round(fps * 3.2)} layout="none">
                      <SectionCard index={shot.sectionIndex} title={shot.section} />
                    </Sequence>,
                  );
              }
              (shot.fx ?? []).forEach((f, j) => {
                if (f.type === "cover3d") return;
                const at = from + Math.round((f.at ?? 0.2) * fps);
                const len = Math.min(Math.round(fps * 4), Math.max(Math.round(fps * 2.4), frames - (at - from)));
                items.push(
                  <Sequence key={`fx${i}_${j}`} from={at} durationInFrames={len} layout="none">
                    {f.type === "counter" ? <Counter fx={f} frames={len} /> : <Stamp text={f.text} frames={len} />}
                  </Sequence>,
                );
              });
              return items;
            })
          : null}
      </AbsoluteFill>
      <Audio src={staticFile(`${project}/voice.mp3`)} />
      {music ? (
        <Audio
          src={staticFile(`${project}/${music}`)}
          loop
          volume={(f) =>
            musicVolume *
            interpolate(f, [0, fps, durationInFrames - 2 * fps, durationInFrames], [0, 1, 1, 0], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            })
          }
        />
      ) : null}
    </AbsoluteFill>
  );
};
