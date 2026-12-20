// React 19 moved JSX under React.JSX; expose react-three-fiber's elements there.
import type { ThreeElements } from "@react-three/fiber";
declare module "react" {
  namespace JSX {
    interface IntrinsicElements extends ThreeElements {}
  }
}
