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
};

export type ShotsFile = { duration: number; shots: Shot[] };

export type ComicProps = {
  project: string;
  music: string; // file in public/<project>/, empty for none
  musicVolume: number;
  maxUpscale: number; // above this, show the panel whole over a blurred copy instead of over-enlarging it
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

export const ComicVideo: React.FC<ComicProps> = ({ project, music, musicVolume, maxUpscale, data }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  if (!data) return null;

  const fade = interpolate(frame, [0, 12, durationInFrames - 18, durationInFrames], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <AbsoluteFill style={{ opacity: fade }}>
        {data.shots.map((shot, i) => {
          const from = Math.round(shot.start * fps);
          const to = i === data.shots.length - 1 ? durationInFrames : Math.round(data.shots[i + 1].start * fps);
          const frames = Math.max(1, to - from);
          return (
            <Sequence key={i} from={from} durationInFrames={frames} layout="none">
              <Panel shot={shot} index={i} frames={frames} project={project} maxUpscale={maxUpscale} />
            </Sequence>
          );
        })}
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
