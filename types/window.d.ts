// What the window scripts (renderer/**/*.js) share: the desktop bridge from
// src/preload.cjs and the modules each script puts on the window. Modules not
// yet described here are `any`; give one a real type when its file is checked.

declare namespace Livery {
  /** The bridge src/preload.cjs exposes as window.desktop. */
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
    exportPNG(payload: unknown): Promise<any>;
    exportPDF(payload: unknown): Promise<any>;
    convertVector(payload: unknown): Promise<any>;
    onClosing(callback: (...args: unknown[]) => void): void;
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
}

// Modules the window scripts put on the window (see the load order in renderer/index.html).
declare var Model: any;
declare var Vector: any;
declare var StorageCodec: any;
declare var LibraryClient: any;
declare var DecalsModel: any;
declare var DecalsArt: any;
declare var DecalArtwork: any;
declare var FontLibrary: any;
declare var MaskPreview: any;
declare var PerspectivePreview: any;
declare var TemplateRepair: any;
declare var PanelStudio: any;
declare var Theme: any;
declare var LiverySettings: any;
declare var PaintCatalogue: any;
declare var UpdateUI: any;
declare var STOCK_CARS: any;
declare var SAMPLE_CAR_SVG: string;
declare var EyeDropper: any;
declare var DecalImport: { open(file: File): unknown };

// Shared scripts end with `if (typeof module !== 'undefined') module.exports = …`
// so the desktop side and the tests can require them too.
declare var module: { exports: unknown } | undefined;
