import { AbsoluteFill, Audio, Easing, Img, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Shot, ShotsFile } from "./ComicVideo";

const ease = Easing.bezier(0.45, 0, 0.25, 1);
const BOX_W = 1000; // panel area between the hook and the captions
const BOX_H = 1040;
const BOX_CY = 900;

// One panel in the vertical frame: whole, over a blurred copy. Very wide panels are shown larger and panned.
const ShortPanel: React.FC<{ shot: Shot; index: number; frames: number; project: string }> = ({ shot, index, frames, project }) => {
  const frame = useCurrentFrame();
  const { width: W } = useVideoConfig();
  const src = staticFile(`${project}/${shot.file}`);
  const t = interpolate(frame, [0, Math.max(1, frames - 1)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
  let s = Math.min(BOX_W / shot.width, BOX_H / shot.height);
  let x: number;
  const panH = 620;
  if (shot.width * (panH / shot.height) > 1300) {
    s = panH / shot.height;
    const iw = shot.width * s;
    const [a, b] = index % 2 === 0 ? [40, W - 40 - iw] : [W - 40 - iw, 40];
    x = interpolate(t, [0, 1], [a, b]);
  } else {
    s *= 1 + 0.05 * t;
    x = (W - shot.width * s) / 2;
  }
  const iw = shot.width * s;
  const ih = shot.height * s;
  return (
    <AbsoluteFill style={{ backgroundColor: "#000", overflow: "hidden" }}>
      <Img src={src} style={{ position: "absolute", width: "100%", height: "100%", objectFit: "cover", filter: "blur(36px) brightness(0.4)", transform: "scale(1.2)" }} />
      <Img src={src} style={{ position: "absolute", left: x, top: BOX_CY - ih / 2, width: iw, height: ih, boxShadow: "0 20px 60px rgba(0,0,0,0.8)", border: "4px solid #000" }} />
    </AbsoluteFill>
  );
};

export type Word = { text: string; start: number; end: number };
export type ShortFile = ShotsFile & { hook: string; words: Word[] };
export type ShortProps = { project: string; data?: ShortFile };

const FONT = "'Inter Display', 'Inter', 'Arial Black', sans-serif";
const GROUP = 3; // words shown together in a caption

// Captions: a few words at a time, the spoken word highlighted.
const Captions: React.FC<{ words: Word[] }> = ({ words }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const i = words.findIndex((w, k) => t >= w.start && t < (words[k + 1]?.start ?? w.end + 0.6));
  if (i < 0) return null;
  const g = Math.floor(i / GROUP) * GROUP;
  const group = words.slice(g, g + GROUP);
  return (
    <div
      style={{
        position: "absolute",
        top: 1480,
        left: 60,
        right: 60,
        textAlign: "center",
        fontFamily: FONT,
        fontWeight: 900,
        fontSize: 84,
        lineHeight: 1.1,
        textTransform: "uppercase",
        color: "white",
        WebkitTextStroke: "4px black",
        paintOrder: "stroke fill",
        textShadow: "0 6px 18px rgba(0,0,0,0.8)",
      }}
    >
      {group.map((w, k) => (
        <span key={k} style={{ color: g + k === i ? "#FFD600" : "white" }}>
          {w.text.replace(/[".,!?;:]+$/g, "")}{" "}
        </span>
      ))}
    </div>
  );
};

export const ComicShort: React.FC<ShortProps> = ({ project, data }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  if (!data) return null;
  const pop = interpolate(frame, [0, 8], [0.85, 1], { extrapolateRight: "clamp" });
  const fade = interpolate(frame, [durationInFrames - 12, durationInFrames], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ backgroundColor: "#000", opacity: fade }}>
      {data.shots.map((shot, i) => {
        const from = Math.round(shot.start * fps);
        const to = i === data.shots.length - 1 ? durationInFrames : Math.round(data.shots[i + 1].start * fps);
        return (
          <Sequence key={i} from={from} durationInFrames={Math.max(1, to - from)} layout="none">
            <ShortPanel shot={shot} index={i} frames={Math.max(1, to - from)} project={project} />
          </Sequence>
        );
      })}
      <div
        style={{
          position: "absolute",
          top: 150,
          left: 50,
          right: 50,
          textAlign: "center",
          fontFamily: FONT,
          fontWeight: 900,
          fontSize: 92,
          lineHeight: 1.05,
          color: "#FFD600",
          WebkitTextStroke: "5px black",
          paintOrder: "stroke fill",
          textShadow: "0 8px 24px rgba(0,0,0,0.9)",
          transform: `scale(${pop})`,
        }}
      >
        {data.hook}
      </div>
      <Captions words={data.words} />
      <Audio src={staticFile(`${project}/voice.mp3`)} />
    </AbsoluteFill>
  );
};
