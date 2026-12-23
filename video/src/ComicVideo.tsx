import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { noise2D } from "@remotion/noise";
import { Counter, Cover3D, Embers, FilmLook, Fx, HalftoneFlash, LeakBurst, RewindFx, SpeedLines, Stamp, wipeClip } from "./Fx";

export type Motion = "cut" | "push" | "pull" | "pan" | "hold" | "auto" | "swap";

export type Shot = {
  panel: string;
  motion: Motion;
  text: string;
  start: number;
  end: number;
  file: string;
  width: number;
  height: number;
  mood?: string; // narrator's tone tag on this line
  wps?: number; // speaking pace, words per second
  pause?: number; // seconds of silence before the line
  scene?: boolean; // a new scene starts here
  action?: boolean; // part of a fight / action run: fast whip transitions
  recap?: boolean; // flashback to an earlier issue: old-film look
  recapEdge?: "in" | "out"; // first shot of a recap run (rewind in) / first shot after it (fast-forward out)
  focus?: [number, number]; // panel point to aim at (tools/focus.py): figures, faces, bubbles
  fx?: Fx[];
};

export type ShotsFile = { duration: number; shots: Shot[]; env?: number[]; impacts?: { f: number; amp: number }[] };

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
// Organic handheld drift from noise; faster narration moves the camera faster.
// Loud, hot delivery adds a little shake; the voice's loudness gives a slight breathing push.
const Drift: React.FC<{ seed: number; pace: number; shake: number; voice: number; extra?: string; children: React.ReactNode }> = ({
  seed,
  pace,
  shake,
  voice,
  extra = "",
  children,
}) => {
  const frame = useCurrentFrame();
  const k = (frame / 90) * pace;
  const x = noise2D(`x${seed}`, k, 0) * 9 * pace + noise2D(`sx${seed}`, frame / 2.5, 0) * shake;
  const y = noise2D(`y${seed}`, k, 0) * 7 * pace + noise2D(`sy${seed}`, frame / 2.5, 0) * shake;
  const r = noise2D(`r${seed}`, k * 0.7, 0) * 0.25;
  const z = 1.03 + 0.012 * voice;
  return (
    <AbsoluteFill style={{ transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(${z}) ${extra}` }}>{children}</AbsoluteFill>
  );
};

const Panel: React.FC<{ shot: Shot; index: number; frames: number; project: string; maxUpscale: number; pace?: number }> = ({
  shot,
  index,
  frames,
  project,
  maxUpscale,
  pace = 1,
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
  const lock = shot.fx?.find((f) => f.type === "focus");
  const [fx, fy] = lock && lock.type === "focus" ? [lock.x, lock.y] : (shot.focus ?? FOCUS[index % FOCUS.length]);

  let z = 1;
  let blur = 0; // whip-pan motion blur during a swap glide
  let x: number;
  let y: number;
  const clampX = (v: number, iw: number) => Math.min(0, Math.max(W - iw, v));
  const clampY = (v: number, ih: number) => Math.min(0, Math.max(H - ih, v));

  if (motion === "swap") {
    // two characters facing off across a wide panel: shot / reverse-shot. Hold on the left
    // speaker for the first sentence, glide across as the second line starts, hold on the right one.
    const sw = shot.fx?.find((f) => f.type === "swap");
    const opt = sw && sw.type === "swap" ? sw : undefined;
    let at: number;
    if (opt?.at !== undefined) at = opt.at * fps;
    else {
      const words = shot.text.replace(/\[[^\]]*\]/g, "").trim().split(/\s+/);
      const firstEnd = words.findIndex((w) => /[.?!]["”]?$/.test(w));
      at = (firstEnd < 0 ? 0.5 : (firstEnd + 1) / words.length) * frames;
    }
    const g0 = interpolate(frame, [at - 7, at + 7], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
    blur = 14 * Math.sin(Math.PI * g0);
    const g = opt?.dir === "rtl" ? 1 - g0 : g0;
    z = 1 + 0.03 * t;
    const iw = baseW * z;
    const ih = baseH * z;
    const tall = baseH - H > baseW - W;
    // glide between two aimed points when given (panel x at screen centre), else edge to edge
    const xa = opt?.fromX !== undefined ? clampX(W / 2 - iw * opt.fromX, iw) : 0;
    const xb = opt?.toX !== undefined ? clampX(W / 2 - iw * opt.toX, iw) : W - iw;
    x = tall ? clampX(W / 2 - iw * fx, iw) : opt?.dir === "rtl" ? interpolate(g0, [0, 1], [xb, xa]) : interpolate(g0, [0, 1], [xa, xb]);
    y = tall ? interpolate(g, [0, 1], [0, H - ih]) : clampY(H / 2 - ih * fy, ih);
  } else if (motion === "pan") {
    // slow travel along the long side, centred on the subject so it never slides out of frame
    const tall = baseH - H > baseW - W;
    const d = interpolate(t, [0, 1], [-0.08, 0.08]);
    x = clampX(W / 2 - baseW * (tall ? fx : fx + d), baseW);
    y = clampY(H / 2 - baseH * (tall ? fy + d : fy), baseH);
  } else {
    const amount = Math.min(0.14, 0.03 * seconds * pace);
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
        style={{
          position: "absolute",
          left: x,
          top: y,
          width: baseW * z,
          height: baseH * z,
          filter: blur > 0.3 ? `blur(${blur}px)` : undefined,
        }}
      />
    </AbsoluteFill>
  );
};

const HOT = new Set(["dramatic", "intense"]);
const DARK = new Set(["ominous", "menacing", "grim"]);
const WRY = new Set(["wry", "dismissive"]);
const SOFT = new Set(["storyteller", "quietly", "serious"]);
const isBig = (s: Shot) => HOT.has(s.mood ?? "") || DARK.has(s.mood ?? "");

// How the shot comes in: from the narrator's pause, the scene, the action and the tone.
type Trans = { kind: "cut" | "fade" | "wipe" | "iris" | "zoom" | "whip" | "rewind" | "punch" | "slide" | "spin" | "split"; len: number; dir?: 1 | -1 };
// energetic tones get the fast moves (whip / punch); the narrator's tags decide, not the panel
const ENERGY = new Set(["dramatic", "intense", "excited", "angry"]);
const transIn = (s: Shot, first: boolean, index = 0, sceneNo = 0): Trans => {
  const p = s.pause ?? 0;
  const dir = (index % 2 ? -1 : 1) as 1 | -1;
  if (first) return { kind: "cut", len: 0 };
  if (s.recapEdge === "in") return { kind: "rewind", len: 14, dir: -1 };
  if (s.recapEdge === "out") return { kind: "rewind", len: 12, dir: 1 };
  if (s.recap) return { kind: "fade", len: 10 };
  if (s.scene)
    return [{ kind: "wipe", len: 14 }, { kind: "spin", len: 16 }, { kind: "iris", len: 16 }, { kind: "split", len: 14 }, { kind: "zoom", len: 14 }][sceneNo % 5] as Trans;
  if ((s.action || ENERGY.has(s.mood ?? "")) && p < 0.6)
    return index % 3 === 2 ? { kind: "punch", len: 7 } : { kind: "whip", len: 8, dir };
  if (p < 0.2) return index % 4 === 1 ? { kind: "slide", len: 9, dir } : { kind: "cut", len: 0 };
  if (p < 0.6) return DARK.has(s.mood ?? "") ? { kind: "zoom", len: 10 } : index % 2 ? { kind: "slide", len: 10, dir } : { kind: "fade", len: 6 };
  return isBig(s) ? { kind: "wipe", len: 12 } : index % 2 ? { kind: "split", len: 12 } : { kind: "fade", len: 12 };
};

const ShotLayer: React.FC<{
  shot: Shot;
  index: number;
  frames: number;
  from: number;
  env: number[];
  project: string;
  maxUpscale: number;
  fxOn: boolean;
  first: boolean;
  sceneNo: number;
}> = ({ shot, index, frames, from, env, project, maxUpscale, fxOn, first, sceneNo }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const voice = env[Math.min(env.length - 1, from + frame)] ?? 0;
  const mood = shot.mood ?? "neutral";
  const cover = fxOn ? shot.fx?.find((f) => f.type === "cover3d") : undefined;

  let style: React.CSSProperties = {};
  const tr = transIn(shot, first, index, sceneNo);
  if (fxOn && tr.kind !== "cut") {
    const p = interpolate(frame, [0, tr.len], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
    if (p < 1) {
      if (tr.kind === "wipe") style = { clipPath: wipeClip(p) };
      else if (tr.kind === "iris") style = { clipPath: `circle(${p * 80}% at 50% 50%)` };
      else if (tr.kind === "zoom") style = { opacity: p, transform: `scale(${1.25 - 0.25 * p})`, filter: `blur(${(1 - p) * 10}px)` };
      else if (tr.kind === "rewind")
        style = {
          transform: `translateX(${(1 - p) * 60 * (tr.dir ?? 1)}%) skewX(${(1 - p) * 14 * (tr.dir ?? 1)}deg)`,
          filter: `blur(${(1 - p) * 14}px) hue-rotate(${(1 - p) * 90}deg)`,
        };
      else if (tr.kind === "punch")
        style = { transform: `scale(${1.35 - 0.35 * p})`, filter: `blur(${(1 - p) * 12}px)` };
      else if (tr.kind === "slide")
        style = { transform: `translateX(${(1 - p) * 100 * (tr.dir ?? 1)}%)`, boxShadow: "0 0 60px 20px rgba(0,0,0,0.85)" };
      else if (tr.kind === "spin")
        style = { opacity: Math.min(1, p * 2), transform: `rotate(${(1 - p) * -12}deg) scale(${1.4 - 0.4 * p})`, filter: `blur(${(1 - p) * 8}px)` };
      else if (tr.kind === "split")
        style = { clipPath: `inset(0 ${(1 - p) * 50}% 0 ${(1 - p) * 50}%)` };
      else if (tr.kind === "whip")
        style = { transform: `translateX(${(1 - p) * 100 * (tr.dir ?? 1)}%)`, filter: `blur(${(1 - p) * 18}px)` };
      else style = { opacity: p };
    }
  }

  if (cover) {
    return (
      <AbsoluteFill style={{ backgroundColor: "#000", overflow: "hidden", ...style }}>
        <Cover3D
          src={staticFile(`${project}/${shot.file}`)}
          width={shot.width}
          height={shot.height}
          title={cover.title}
          subtitle={cover.subtitle}
          frames={frames}
        />
      </AbsoluteFill>
    );
  }
  if (!fxOn) {
    return (
      <AbsoluteFill style={{ backgroundColor: "#000", overflow: "hidden" }}>
        <Panel shot={shot} index={index} frames={frames} project={project} maxUpscale={maxUpscale} />
      </AbsoluteFill>
    );
  }

  const pace = Math.min(1.5, Math.max(0.6, (shot.wps ?? 2.6) / 2.6));
  let extra = "";
  let filter = "";
  let shake = 0;
  if (HOT.has(mood)) {
    // punch in on the line's first hit, then shake with the voice
    const punch = spring({ frame, fps, config: { damping: 12, mass: 0.6 } });
    extra = `scale(${interpolate(punch, [0, 1], [1.09, 1])})`;
    shake = 5 * voice;
    filter = "contrast(1.08) saturate(1.1)";
  } else if (DARK.has(mood)) {
    filter = "saturate(0.8) contrast(1.12) brightness(0.9)";
  } else if (WRY.has(mood)) {
    const snap = spring({ frame, fps, config: { damping: 10, mass: 0.5 } });
    extra = `rotate(${interpolate(snap, [0, 1], [-1.8, 0])}deg) scale(${interpolate(snap, [0, 1], [1.035, 1])})`;
  } else if (SOFT.has(mood)) {
    filter = "sepia(0.18) brightness(0.97)";
  }
  if (shot.recap) filter = "sepia(0.5) saturate(0.7) contrast(1.1) brightness(0.95)";
  const flash = HOT.has(mood) ? interpolate(frame, [0, 4], [0.45, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 0;
  const redTint = DARK.has(mood) ? 0.16 + 0.14 * voice : 0;

  return (
    <AbsoluteFill style={{ backgroundColor: "#000", overflow: "hidden", ...style }}>
      <AbsoluteFill style={{ filter: filter || undefined }}>
        <Drift seed={index} pace={pace} shake={shake} voice={voice} extra={extra}>
          <Panel shot={shot} index={index} frames={frames} project={project} maxUpscale={maxUpscale} pace={pace} />
        </Drift>
      </AbsoluteFill>
      {shot.recap ? <FilmLook seed={index} /> : null}
      {redTint ? <AbsoluteFill style={{ backgroundColor: "#7a0008", mixBlendMode: "multiply", opacity: redTint }} /> : null}
      {flash ? <AbsoluteFill style={{ backgroundColor: "#fff", opacity: flash }} /> : null}
    </AbsoluteFill>
  );
};

// Camera kick on an impact sound (stab, shot, blast, stamp): a short decaying shake, steady brightness.
export const shakeAt = (impacts: { f: number; amp: number }[], frame: number) => {
  let dx = 0, dy = 0, sc = 0;
  for (const im of impacts) {
    const t = frame - im.f;
    if (t < 0 || t > 14) continue;
    const k = Math.pow(1 - t / 14, 2) * im.amp;
    dx += k * 16 * Math.sin(t * 2.3);
    dy += k * 10 * Math.cos(t * 2.9);
    sc = Math.max(sc, k * 0.035);
  }
  return dx || dy ? `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${(1.03 + sc).toFixed(4)})` : undefined;
};

// Vignette that breathes with the narrator: tighter in the quiet, opening up as he speaks.
const VoiceVignette: React.FC<{ env: number[] }> = ({ env }) => {
  const frame = useCurrentFrame();
  const v = env[Math.min(env.length - 1, frame)] ?? 0;
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(ellipse at center, rgba(0,0,0,0) ${50 + 10 * v}%, rgba(0,0,0,${0.7 - 0.25 * v}) 100%)`,
        pointerEvents: "none",
      }}
    />
  );
};

export const ComicVideo: React.FC<ComicProps> = ({ project, music, musicVolume, maxUpscale, fx = true, data }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  if (!data) return null;
  const env = data.env ?? [];

  const fade = interpolate(frame, [0, 12, durationInFrames - 18, durationInFrames], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const spans = data.shots.map((shot, i) => {
    const from = Math.round(shot.start * fps);
    const to = i === data.shots.length - 1 ? durationInFrames : Math.round(data.shots[i + 1].start * fps);
    return { from, frames: Math.max(1, to - from) };
  });

  // scene number for each shot (picks the scene transition style)
  const sceneNo: number[] = [];
  data.shots.forEach((s, i) => sceneNo.push((i ? sceneNo[i - 1] : 0) + (s.scene ? 1 : 0)));

  // light leaks only on the narrator's big beats (hot or dark lines after a real pause), never too often
  const leaks: number[] = [];
  if (fx)
    data.shots.forEach((s, i) => {
      const want = s.scene || (isBig(s) && (s.pause ?? 0) >= 0.1);
      if (i > 0 && want && (!leaks.length || spans[i].from - spans[leaks[leaks.length - 1]].from > fps * 12)) leaks.push(i);
    });

  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <AbsoluteFill style={{ opacity: fade, transform: shakeAt(fx ? data.impacts ?? [] : [], frame) }}>
        {data.shots.map((shot, i) => {
          const { from, frames } = spans[i];
          const last = i === data.shots.length - 1;
          const tail = fx && !last ? transIn(data.shots[i + 1], false, i + 1, sceneNo[i + 1]).len : 0;
          return (
            <Sequence key={i} from={from} durationInFrames={frames + tail} layout="none">
              <ShotLayer
                shot={shot}
                index={i}
                frames={frames}
                from={from}
                env={env}
                project={project}
                maxUpscale={maxUpscale}
                fxOn={fx}
                first={i === 0}
                sceneNo={sceneNo[i]}
              />
            </Sequence>
          );
        })}
        {fx ? <VoiceVignette env={env} /> : null}
        {fx
          ? data.shots.map((shot, i) =>
              (shot.fx ?? []).map((f, j) => {
                if (f.type !== "counter" && f.type !== "stamp") return null;
                const { from, frames } = spans[i];
                const at = from + Math.round((f.at ?? 0.2) * fps);
                const len = Math.min(Math.round(fps * 4), Math.max(Math.round(fps * 2.4), frames - (at - from)));
                return (
                  <Sequence key={`fx${i}_${j}`} from={at} durationInFrames={len} layout="none">
                    {f.type === "counter" ? <Counter fx={f} frames={len} /> : <Stamp text={f.text} frames={len} />}
                  </Sequence>
                );
              }),
            )
          : null}
        {fx
          ? data.shots.map((shot, i) => {
              const { from, frames } = spans[i];
              const out: React.ReactNode[] = [];
              const tr = transIn(shot, i === 0, i, sceneNo[i]);
              if (tr.kind === "whip" || tr.kind === "punch")
                out.push(
                  <Sequence key={`sl${i}`} from={from} durationInFrames={12} layout="none">
                    <SpeedLines frames={12} dir={tr.dir} seed={i} />
                  </Sequence>,
                );
              if (shot.recapEdge)
                out.push(
                  <Sequence key={`rw${i}`} from={Math.max(0, from - 4)} durationInFrames={24} layout="none">
                    <RewindFx frames={24} forward={shot.recapEdge === "out"} />
                  </Sequence>,
                );
              if (shot.scene)
                out.push(
                  <Sequence key={`ht${i}`} from={from} durationInFrames={18} layout="none">
                    <HalftoneFlash frames={18} />
                  </Sequence>,
                );
              const sw = shot.fx?.find((f) => f.type === "swap");
              if (shot.motion === "swap") {
                const at = sw && sw.type === "swap" && sw.at !== undefined ? Math.round(sw.at * fps) : Math.round(frames / 2);
                out.push(
                  <Sequence key={`sw${i}`} from={from + Math.max(0, at - 8)} durationInFrames={16} layout="none">
                    <SpeedLines frames={16} dir={sw && sw.type === "swap" && sw.dir === "rtl" ? 1 : -1} seed={i + 500} />
                  </Sequence>,
                );
              }
              if (DARK.has(shot.mood ?? ""))
                out.push(
                  <Sequence key={`em${i}`} from={from} durationInFrames={frames} layout="none">
                    <Embers frames={frames} seed={i} />
                  </Sequence>,
                );
              return out;
            })
          : null}
        {leaks.map((i) => (
          <Sequence key={`leak${i}`} from={Math.max(0, spans[i].from - 12)} durationInFrames={40} layout="none">
            <LeakBurst seed={i} dark={DARK.has(data.shots[i].mood ?? "")} />
          </Sequence>
        ))}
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
