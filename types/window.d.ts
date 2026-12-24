// What the window scripts (renderer/**/*.js) share: the desktop bridge from
// src/preload.cts and the modules each script puts on the window. Modules not
// yet described here are `any`; give one a real type when its file is checked.

declare namespace Livery {
  /** The bridge src/preload.cts exposes as window.desktop. */
  interface Desktop {
    load(): Promise<any>;
    version(): Promise<string>;
    ready(): void;
    save(data: unknown): Promise<any>;
    restore(data: unknown): Promise<any>;
    libraryItem(key: string): Promise<any>;
    libraryPreview(key: string): Promise<any>;
    libraryThumbnail(data: unknown): Promise<any>;
    libraryMissingMedia(hashes: string[]): Promise<string[]>;
    librarySnapshot(): Promise<any>;
    exportPackage(payload: unknown): Promise<any>;
    exportDecals(payload: unknown): Promise<any>;
    chooseBackupFolder(): Promise<any>;
    writeBackup(payload: unknown): Promise<any>;
    listBackups(folder: string): Promise<any>;
    readBackup(payload: unknown): Promise<any>;
    revealBackup(payload: unknown): Promise<any>;
    knownBackupFolder(): Promise<any>;
    libraryFiles(): Promise<any>;
    revealLibrary(): Promise<any>;
    /** Resolves to { ok, value } or { error }. */
    updateCheck(action: string, payload?: unknown): Promise<any>;
    onUpdateChange(callback: () => void): void;
    /** Saves a file for a vinyl cutter; false when cancelled. */
    exportCutFile(payload: { name: string; format: 'svg' | 'dxf'; text: string }): Promise<boolean>;
    exportPNG(payload: unknown): Promise<any>;
    exportPDF(payload: unknown): Promise<any>;
    convertVector(payload: unknown): Promise<any>;
    /** Exact 2D geometry (src/geometry.cts). Resolves to { ok, value } or { error }. */
    geometry(op: string, args: unknown[]): Promise<{ ok?: boolean; value?: any; error?: string }>;
    onClosing(callback: () => void): void;
    closeReady(): void;
  }
}

declare var desktop: Livery.Desktop;

/**
 * An element found by a CSS selector in Livery's own page. TypeScript only
 * knows such an element as a plain Element; Livery's are HTML elements, often
 * buttons, fields or folders, so their usual properties are allowed too.
 * SVG elements (the car drawing) still need an SVGElement cast.
 */
type PageElement = HTMLElement &
  Partial<Pick<HTMLInputElement, 'value' | 'checked' | 'disabled' | 'name' | 'type' | 'files'>> &
  Partial<Pick<HTMLDetailsElement, 'open'>>;

interface ParentNode {
  // A plain tag name ('select', 'path') keeps its exact element type.
  querySelector<K extends keyof HTMLElementTagNameMap>(selectors: K): HTMLElementTagNameMap[K] | null;
  querySelector<K extends keyof SVGElementTagNameMap>(selectors: K): SVGElementTagNameMap[K] | null;
  querySelector(selectors: string): PageElement | null;
  querySelectorAll<K extends keyof HTMLElementTagNameMap>(selectors: K): NodeListOf<HTMLElementTagNameMap[K]>;
  querySelectorAll<K extends keyof SVGElementTagNameMap>(selectors: K): NodeListOf<SVGElementTagNameMap[K]>;
  querySelectorAll(selectors: string): NodeListOf<PageElement>;
}
interface Element {
  closest(selectors: string): PageElement | null;
  // Caches Livery keeps on its own elements to skip redrawing what did not change.
  _html?: string;
  _markup?: string;
  _signature?: string;
  _project?: string;
  _pair?: any;
  _picsKey?: string;
  _packHtml?: string;
  _packPaper?: string;
  /** Set while Panel Studio is open in the dialog; tidies up before the dialog is reused. */
  _cleanupPanelStudio?: () => void;
}

// Modules the window scripts put on the window (see the load order in renderer/index.html).
declare var Model: typeof ModelExports;
declare var Vector: typeof VectorExports;
declare var StorageCodec: typeof StorageCodecExports;
declare var LibraryClient: typeof LibraryClientExports;
declare var DecalsModel: typeof DecalsModelExports;
declare var DecalsArt: typeof DecalsArtExports;
declare var DecalArtwork: typeof DecalArtworkExports;
declare var FontLibrary: typeof FontLibraryExports;
declare var MaskPreview: typeof MaskPreviewExports;
declare var PaintEffects: typeof PaintEffectsExports;
declare var Geometry: typeof GeometryExports;
declare var PerspectivePreview: typeof PerspectivePreviewExports;
declare var TemplateRepair: typeof TemplateRepairExports;
declare var PanelStudio: typeof PanelStudioExports;
declare var Theme: typeof ThemeExports;
declare var LiverySettings: typeof LiverySettingsExports;
declare var PaintCatalogue: typeof PaintCatalogueExports;
declare var UpdateUI: typeof UpdateUIExports;
/** The Showroom stock cars (renderer/stock-cars.js, loaded when the Showroom opens). */
declare var STOCK_CARS: { key: string; kind: string; template: any }[];
declare var SAMPLE_CAR_SVG: string;
declare var EyeDropper: any;
declare var DecalImport: typeof DecalImportExports;
