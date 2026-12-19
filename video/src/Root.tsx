import { Composition, staticFile } from "remotion";
import { ComicVideo, ComicProps, ShotsFile } from "./ComicVideo";
import { ComicShort, ShortFile, ShortProps } from "./Short";

const FPS = 30;

export const Root: React.FC = () => (
  <>
  <Composition
    id="ComicVideo"
    component={ComicVideo}
    fps={FPS}
    width={1920}
    height={1080}
    durationInFrames={FPS * 10}
    defaultProps={{ project: "demo", music: "", musicVolume: 0.1, maxUpscale: 2.2 } as ComicProps}
    calculateMetadata={async ({ props }) => {
      const res = await fetch(staticFile(`${props.project}/shots.json`));
      const data: ShotsFile = await res.json();
      return {
        durationInFrames: Math.ceil((data.duration + 0.6) * FPS),
        props: { ...props, data },
      };
    }}
  />
  <Composition
    id="ComicShort"
    component={ComicShort}
    fps={FPS}
    width={1080}
    height={1920}
    durationInFrames={FPS * 10}
    defaultProps={{ project: "demo" } as ShortProps}
    calculateMetadata={async ({ props }) => {
      const res = await fetch(staticFile(`${props.project}/shots.json`));
      const data: ShortFile = await res.json();
      return { durationInFrames: Math.ceil((data.duration + 0.4) * FPS), props: { ...props, data } };
    }}
  />
  </>
);
