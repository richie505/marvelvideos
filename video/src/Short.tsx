import { AbsoluteFill, Audio, Easing, Img, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Shot, ShotsFile, shakeAt } from "./ComicVideo";
import { Embers, LeakBurst, SpeedLines } from "./Fx";

const HOT = new Set(["dramatic", "intense"]);
const DARK = new Set(["ominous", "menacing", "grim"]);
const WHIP = 7; // frames of the whip-in between panels

const ease = Easing.bezier(0.45, 0, 0.25, 1);
const BOX_W = 1000; // panel area between the hook and the captions
const BOX_H = 980;
const BOX_CY = 930;

// One panel in the vertical frame: whole, over a blurred copy. Very wide panels are shown larger and panned.
const ShortPanel: React.FC<{ shot: Shot; index: number; frames: number; project: string }> = ({ shot, index, frames, project }) => {
  const frame = useCurrentFrame();
  const { width: W } = useVideoConfig();
  const src = staticFile(`${project}/${shot.file}`);
  const t = interpolate(frame, [0, Math.max(1, frames - 1)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
  let s = Math.min(BOX_W / shot.width, BOX_H / shot.height);
  let x: number;
  const panH = 620;
  const sw = (shot.fx ?? []).find((f) => f.type === "swap") as { dir?: string; at?: number } | undefined;
  if (shot.width * (panH / shot.height) > 1300) {
    s = panH / shot.height;
    const iw = shot.width * s;
    const rtl = sw ? sw.dir === "rtl" : index % 2 === 1;
    const [a, b] = rtl ? [W - 40 - iw, 40] : [40, W - 40 - iw];
    if (shot.motion === "swap") {
      // shot/reverse-shot: hold on the first speaker, glide fast to the second when they answer
      const at = sw?.at !== undefined ? sw.at * 30 : frames / 2;
      x = interpolate(frame, [at - 7, at + 7], [a, b], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
    } else x = interpolate(t, [0, 1], [a, b]);
  } else {
    s *= 1 + 0.05 * t;
    x = (W - shot.width * s) / 2;
  }
  const { fps } = useVideoConfig();
  const mood = shot.mood ?? "";
  // dramatic lines land with a punch-in, dark lines sink into a red grade
  const punch = HOT.has(mood) ? 1 + 0.09 * (1 - spring({ frame, fps, config: { damping: 12, stiffness: 160 } })) : 1;
  s *= punch;
  if (!(shot.width * (panH / shot.height) > 1300)) x = (W - shot.width * s) / 2;
  const iw = shot.width * s;
  const ih = shot.height * s;
  // whip in from alternating sides
  const dir = index % 2 === 0 ? 1 : -1;
  const w = index === 0 ? 1 : interpolate(frame, [0, WHIP], [0, 1], { extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  const off = (1 - w) * dir * W * 0.6;
  const blur = (1 - w) * 18;
  const grade = DARK.has(mood) ? "saturate(0.8) contrast(1.1)" : HOT.has(mood) ? "contrast(1.12) saturate(1.1)" : "none";
  const flash = HOT.has(mood) ? interpolate(frame, [0, 6], [0.5, 0], { extrapolateRight: "clamp" }) : 0;
  return (
    <AbsoluteFill style={{ backgroundColor: "#000", overflow: "hidden", transform: `translateX(${off}px)`, filter: blur > 0.5 ? `blur(${blur}px)` : undefined }}>
      <Img src={src} style={{ position: "absolute", width: "100%", height: "100%", objectFit: "cover", filter: "blur(36px) brightness(0.4)", transform: "scale(1.2)" }} />
      <Img src={src} style={{ position: "absolute", left: x, top: BOX_CY - ih / 2, width: iw, height: ih, boxShadow: "0 20px 60px rgba(0,0,0,0.8)", border: "4px solid #000", filter: grade }} />
      {DARK.has(mood) && <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, rgba(120,0,0,0) 40%, rgba(110,0,0,0.45) 100%)", mixBlendMode: "multiply" }} />}
      {flash > 0 && <AbsoluteFill style={{ backgroundColor: "#fff", opacity: flash }} />}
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
      <AbsoluteFill style={{ transform: shakeAt(data.impacts ?? [], frame) }}>
      {data.shots.map((shot, i) => {
        const from = Math.round(shot.start * fps);
        const to = i === data.shots.length - 1 ? durationInFrames : Math.round(data.shots[i + 1].start * fps);
        return (
          <Sequence key={i} from={from} durationInFrames={Math.max(1, to - from)} layout="none">
            <ShortPanel shot={shot} index={i} frames={Math.max(1, to - from)} project={project} />
            {i > 0 && (
              <Sequence durationInFrames={12} layout="none">
                <SpeedLines frames={12} dir={i % 2 === 0 ? 1 : -1} seed={i} />
              </Sequence>
            )}
            {shot.motion === "swap" && (
              <Sequence from={Math.max(0, Math.round((((shot.fx ?? []).find((f) => f.type === "swap") as { at?: number } | undefined)?.at ?? (to - from) / 2 / fps) * fps) - 8)} durationInFrames={16} layout="none">
                <SpeedLines frames={16} dir={-1} seed={i + 500} />
              </Sequence>
            )}
            {DARK.has(shot.mood ?? "") && <Embers frames={Math.max(1, to - from)} seed={i} />}
          </Sequence>
        );
      })}
      </AbsoluteFill>
      <div
        style={{
          position: "absolute",
          top: 150,
          left: 50,
          right: 50,
          textAlign: "center",
          fontFamily: FONT,
          fontWeight: 900,
          fontSize: 78,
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
      <Sequence durationInFrames={40} layout="none">
        <LeakBurst seed={7} dark={DARK.has(data.shots[0]?.mood ?? "")} />
      </Sequence>
      <Captions words={data.words} />
      <Audio src={staticFile(`${project}/voice.mp3`)} />
    </AbsoluteFill>
  );
};
