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
  /** A racing stripe's stripes, gap and line ends, in artwork units. */
  interface LineStyle {
    stripes: LineStripe[];
    gap: number;
    cap: 'butt' | 'round';
  }
  /** An SVG matrix: [a, b, c, d, e, f], or 9 numbers (row by row) for a perspective. */
  type Matrix = number[];

  interface GradientStop {
    offset: number;
    colour: string;
  }
  interface Gradient {
    angle: number;
    strength: number;
    /** What the gradient spans: the whole view, one part label, or one area. */
    scope: 'view' | 'label' | 'area';
    stops: GradientStop[];
  }
  /** The optional gradient settings of anything painted. */
  interface FillSettings {
    fillType?: 'solid' | 'gradient';
    gradient?: Gradient;
    /** How strongly the effect and finish show, 0.1 to 1. */
    effectStrength?: number;
  }
  /** The paint of a layer, region or the base colour, as paintOf() works it out. */
  interface Paint {
    fill: string;
    fillType: string;
    gradient?: Gradient;
    finish: string;
    effect: string;
    effectStrength?: number;
  }
  /**
   * Anything that carries paint: a layer (fill), a template region (colour) or
   * a project or livery (base). Also the style fields appearanceOf() copies.
   */
  interface Paintable {
    kind?: string;
    base?: string;
    fill?: string;
    colour?: string;
    fillType?: string;
    gradient?: Gradient;
    finish?: string;
    effect?: string;
    effectStrength?: number;
    opacity?: number;
    font?: string;
    fontData?: FontData;
    outlineWidth?: number;
    outlineColour?: string;
    shadowX?: number;
    shadowY?: number;
    shadowColour?: string;
    textFit?: string;
    textBend?: number;
  }
  /** A detached style snapshot: paint, opacity, line, outline, shadow, text and font. */
  interface Appearance {
    paint?: Paint;
    opacity?: number;
    line?: LineStyle;
    outline?: Partial<OutlineValues>;
    shadow?: Partial<ShadowValues>;
    text?: TextValues;
    font?: string;
    fontData?: FontData;
  }
  interface OutlineValues {
    outlineWidth: number;
    outlineColour: string;
  }
  interface ShadowValues {
    shadowX: number;
    shadowY: number;
    shadowColour: string;
  }
  interface TextValues {
    textFit?: 'space';
    textBend?: number;
  }
  /** Skew (degrees) and scale of a layer or group. */
  interface FitValues {
    skewX: number;
    skewY: number;
    scaleX: number;
    scaleY: number;
  }
  /** Taper of a layer or group (-0.8 to 0.8). */
  interface PinchValues {
    pinchX: number;
    pinchY: number;
  }
  /** The shared fitting of a whole group, centred on x, y. */
  interface GroupPose extends Box, Partial<FitValues>, Partial<PinchValues> {}

  /** An embedded font: a hashed family name and the font file as a data: URL. */
  interface FontData {
    name: string;
    family: string;
    src: string;
  }

  /** What every layer has, whatever its kind. */
  interface LayerBase extends Box, FillSettings, Partial<FitValues>, Partial<PinchValues> {
    id: string;
    name: string;
    rotation: number;
    fill: string;
    finish: string;
    effect: string;
    opacity: number;
    visible: boolean;
    locked?: boolean;
    paintRef?: string;

    // Outline and hard shadow
    outlineWidth?: number;
    outlineColour?: string;
    shadowX?: number;
    shadowY?: number;
    shadowColour?: string;

    // Side by side (the pair) and groups
    pairLink?: string;
    /** 'mirror' (the default) or 'same'. */
    pairMode?: string;
    groupId?: string;
    groupName?: string;
    groupHidden?: boolean;
    groupPose?: GroupPose;

    // Transforms
    affine?: number[];
    projective?: number[];
  }
  /** Fields of a text layer. */
  interface TextFields {
    text: string;
    font: string;
    /** Follows the race number, driver or team of the shown entry. */
    textFrom?: string;
    fieldFill?: string;
    fontData?: FontData;
    textFit?: string;
    textBend?: number;
  }
  /** Fields of an image decal. */
  interface ImageFields {
    src: string;
  }
  /** Fields of a vector decal. */
  interface VectorFields {
    svg: string;
    crop?: Box;
  }
  /** The points of a custom shape (and of a curved racing stripe). */
  interface PointFields {
    points: ShapePoint[];
  }
  /** Fields of a racing stripe. */
  interface LineFields {
    lineStripes: LineStripe[];
    lineGap: number;
    lineCap: 'butt' | 'round';
  }
  /** Fields another kind of layer has: on this kind they are always missing. */
  type Absent<T> = { [K in keyof T]?: undefined };

  type TextLayer = LayerBase & { kind: 'text' } & TextFields &
    Absent<ImageFields & VectorFields & PointFields & LineFields>;
  type ImageLayer = LayerBase & { kind: 'image' } & ImageFields &
    Absent<TextFields & VectorFields & PointFields & LineFields>;
  type VectorLayer = LayerBase & { kind: 'vector' } & VectorFields &
    Absent<TextFields & ImageFields & PointFields & LineFields>;
  type ShapeLayer = LayerBase & { kind: 'rect' | 'ellipse' } & Absent<
      TextFields & ImageFields & VectorFields & PointFields & LineFields
    >;
  type PolygonLayer = LayerBase & { kind: 'polygon' } & PointFields &
    Absent<TextFields & ImageFields & VectorFields & LineFields>;
  type LineLayer = LayerBase & { kind: 'line' } & LineFields &
    Partial<PointFields> &
    Absent<TextFields & ImageFields & VectorFields>;
  /**
   * One piece of artwork on a view of the car. Each kind has its own fields;
   * checking l.kind tells TypeScript which ones are there.
   */
  type Layer = TextLayer | ImageLayer | VectorLayer | ShapeLayer | PolygonLayer | LineLayer;
  /** Settings for a new layer of any kind (Model.layer). */
  type LayerProps = Partial<LayerBase & TextFields & ImageFields & VectorFields & PointFields & LineFields>;

  /** The layers of every view. */
  type ViewLayers = Record<ViewName, Layer[]>;

  /** A drawn area of a car template. */
  interface Region extends FillSettings {
    id: string;
    name: string;
    role: 'body' | 'protected' | 'detail' | 'hidden';
    /** SVG markup of the area. */
    markup: string;
    bounds: Box;
    colour?: string;
    finish?: string;
    effect?: string;
    partLabel?: string;
    paintVisible?: boolean;
    paintRef?: string;
    recovered?: boolean;
    sourceRegionId?: string;
    contourIndex?: number;
  }
  interface ReferencePhoto extends Box {
    src: string;
  }
  /** A part label placed on one contour of the original vector drawing. */
  interface PanelLabel {
    sourceRegionId: string;
    contourIndex: number;
    label: string;
    paintable?: boolean;
  }
  /** One view of a car template: its regions and where the car sits on the artboard. */
  interface CarView {
    regions: Region[];
    bounds?: Box;
    source?: 'photo' | 'svg';
    photo?: ReferencePhoto | null;
    showPhoto?: boolean;
    photoOpacity?: number;
    /** How wide the car is on the real shell, in mm. */
    realWidthMm?: number;
    vectorSource?: CarView;
    panelLabels?: PanelLabel[];
  }
  /** Fields every library item can have. */
  interface LibraryEntry {
    creator?: string;
    description?: string;
    updated?: string;
    /** Set while the item is only a stand-in that is loaded on demand. */
    storageSummary?: StorageSummary;
  }
  /** A car: its views, ready to paint. */
  interface Template extends LibraryEntry {
    id: string;
    name: string;
    scale?: string;
    views: Partial<Record<ViewName, CarView>>;
  }

  /** A named colour of a design, with an optional real paint. */
  interface LiveryColour {
    name: string;
    hex: string;
    ref?: string;
  }
  /** One car of a livery: race number, driver, team and an optional number colour. */
  interface Entry {
    id: string;
    number: string;
    driver: string;
    team: string;
    numberColour?: string;
  }
  /** The paint of one body part, saved with a livery by its part label. */
  interface PanelPaint extends FillSettings {
    label: string;
    colour: string;
    finish: string;
    effect: string;
    visible: boolean;
  }
  /** Vertical (x) and horizontal (y) guide lines of one view. */
  interface Guides {
    x: number[];
    y: number[];
  }

  /** The design fields a project and a saved livery share. */
  interface Design extends FillSettings, LibraryEntry {
    id: string;
    name: string;
    base: string;
    finish: string;
    effect: string;
    views: ViewLayers;
    notes: string;
    paints: string;
    updated: string;
    palette?: string[];
    liveryColours?: LiveryColour[];
    entries?: Entry[];
    paintRef?: string;
  }
  /** A livery being painted on its own copy of a car template. */
  interface Project extends Design {
    template: Template;
    guides?: Partial<Record<ViewName, Guides>>;
    trashedAt?: string;
    /** 'finished' once the Garage marks it done. */
    status?: string;
  }
  /** A livery saved to the library, ready to apply to any car. */
  interface SavedLivery extends Design {
    panelPaints: Partial<Record<ViewName, PanelPaint[]>>;
    /** The box of each named part per view, so artwork can follow it to another car. */
    parts?: Partial<Record<ViewName, Record<string, Box>>>;
    /** The car bounds of each view the artwork was made on. */
    bounds: Partial<Record<ViewName, Box>>;
  }
  /** A library asset: an image, one shape or a group of artwork. */
  interface Asset extends LibraryEntry {
    id: string;
    name: string;
    /** 'image', 'shape' or 'group'. */
    type: string;
    src?: string;
    width?: number;
    height?: number;
    layer?: Layer;
    layers?: Layer[];
  }
  interface FontAsset extends LibraryEntry {
    /** Missing on a font only offered in a menu, not saved to the library. */
    id?: string;
    name: string;
    fontData: FontData;
  }

  /** Automatic backups (Settings → Backups). */
  interface BackupSettings {
    folder?: string;
    /** 'off', 'daily' or 'weekly'. */
    every?: string;
    keep?: number;
    [key: string]: unknown;
  }
  /** Preferences saved with the library as store.settings. */
  interface Settings {
    theme?: string;
    customColors?: Record<string, string>;
    defaultScale?: string;
    undoSteps?: number;
    paintPreview?: boolean;
    snapDefault?: boolean;
    gridDefault?: boolean;
    showRulers?: boolean;
    showHints?: boolean;
    hintsDismissed?: string[];
    hintsDone?: string[];
    helpOpen?: boolean;
    libraryView?: string;
    garageSort?: string;
    compareOn?: boolean;
    compareView?: string;
    /** The two views the pair edits together. */
    pairViews?: string[];
    recentColours?: string[];
    ownedPaints?: string[];
    customPaints?: any[];
    inspectorFolders?: Record<string, boolean>;
    backup?: BackupSettings;
    lastBackup?: string;
    lastBackupError?: string;
    [key: string]: unknown;
  }
  /** Everything the window keeps in the library (the global `store`). */
  interface Store {
    schema: number;
    templates: Template[];
    liveries: SavedLivery[];
    assets: Asset[];
    fonts: FontAsset[];
    projects: Project[];
    /** The id of the open project. */
    current: string | null;
    settings?: Settings;
    [field: string]: unknown;
  }

  /** The parts of the vector decal module (renderer/decal-artwork.js) that model.js uses. */
  interface DecalArtworkApi {
    sanitize(source: string): { svg: string };
    dimensions(source: string, box?: Box): number[];
  }
}
