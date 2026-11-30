// Shapes shared by the renderer, the SQLite worker and the tests. These are
// types only: the app still runs the plain JavaScript files as they are.

declare namespace Livery {
  type ViewName = 'front' | 'top' | 'left' | 'right' | 'rear' | 'angled';
  type LayerKind = 'rect' | 'ellipse' | 'polygon' | 'text' | 'image' | 'vector' | 'line';

  interface Point {
    x: number;
    y: number;
  }
  interface Box extends Point {
    w: number;
    h: number;
  }
  /** A point of a custom shape, with optional curve handles. */
  interface ShapePoint extends Point {
    in?: Point;
    out?: Point;
    smooth?: boolean;
  }
  interface LineStripe {
    width: number;
    colour?: string;
  }

  /** One piece of artwork on a view of the car. */
  interface Layer extends Box {
    id: string;
    kind: LayerKind;
    name: string;
    rotation: number;
    fill: string;
    finish: string;
    effect: string;
    opacity: number;
    visible: boolean;
    locked?: boolean;
    paintRef?: unknown;

    // Text
    text?: string;
    textFrom?: string;
    fieldFill?: string;
    font?: string;
    fontData?: { family: string; [key: string]: unknown };
    textFit?: unknown;
    textBend?: unknown;

    // Image and vector decals
    src?: string;
    svg?: string;
    crop?: Box;

    // Custom shapes and racing stripes
    points?: ShapePoint[];
    lineStripes?: LineStripe[];
    lineGap?: number;
    lineCap?: 'butt' | 'round';

    // Side by side (the pair) and groups
    pairLink?: string;
    pairMode?: 'mirror' | 'same';
    groupId?: string;
    groupName?: string;
    groupHidden?: boolean;
    groupPose?: Box & { [key: string]: unknown };

    // Transforms
    affine?: number[];
    projective?: number[];

    /** Fill, outline, shadow, fit and text settings not yet typed one by one. */
    [setting: string]: unknown;
  }
}
