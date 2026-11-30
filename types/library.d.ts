// Shapes of the saved library: what the SQLite library, the storage codec and the
// desktop side pass around. Types only; nothing here runs.

declare namespace Livery {
  /** The lists a library keeps its items in (StorageCodec.buckets). */
  type Bucket = 'templates' | 'liveries' | 'assets' | 'fonts' | 'projects';
  /** An item's row key: JSON of [bucket, id] (StorageCodec.keyOf), or '$meta'. */
  type ItemKey = string;
  /** A node's row key: JSON of [owner item key, ...path to the object]. */
  type NodeKey = string;
  /** A media row's key: the SHA-256 of the JSON-encoded string. */
  type MediaHash = string;

  /**
   * One saved item. Only id and name are checked by StorageCodec.validate; the
   * rest is whatever the item kind keeps, so other fields stay loosely typed.
   */
  interface LibraryItem {
    id: string;
    name: string;
    [field: string]: any;
  }

  /** The whole library as saved, once StorageCodec.validate has accepted it. */
  interface StoredLibrary {
    schema: 1;
    templates: LibraryItem[];
    liveries: LibraryItem[];
    assets: LibraryItem[];
    projects: LibraryItem[];
    fonts?: LibraryItem[];
    /** Settings and other top-level fields saved with the library ('$meta'). */
    [field: string]: any;
  }

  /**
   * A stored value: a tagged pair, never a magic property in user objects.
   * v: plain value; b: media by hash; r: separate node by key; f: a field of a
   * shared group node; a: array; o: object as [key, value] pairs.
   */
  type StoredValue =
    | ['v', string | number | boolean | null]
    | ['b', MediaHash]
    | ['r', NodeKey]
    | ['f', [NodeKey, string]]
    | ['a', StoredValue[]]
    | ['o', [string, StoredValue][]];

  /** Fields shared by every layer of an artwork group, stored once. */
  interface PackGroup {
    fields: Record<string, unknown>;
    signature: string;
    /** The layers disagree about the shared fields, so each keeps its own. */
    mixed?: boolean;
    ref?: ['r', NodeKey];
  }

  /** One item turned into rows by Codec.pack. */
  interface PackedItem {
    /** Key of the item's top node. */
    root: NodeKey;
    nodes: [NodeKey, string][];
    blobs: [MediaHash, string][];
  }

  /** What the Garage and library lists show without loading an item. */
  interface StorageSummary {
    views: string[];
    templateName?: string;
    layerCount: number;
    templateId?: string;
    colours?: string[];
  }

  /** A loaded-on-demand stand-in for an item (StorageCodec.summary). */
  interface ItemSummary {
    id?: string;
    name?: string;
    fontData?: { name?: string; family?: string };
    storageSummary: StorageSummary;
    /** id, name, creator, description, scale, updated and the other listed fields. */
    [field: string]: any;
  }

  /** An item row in a save: '$meta' has an empty identity and summary. */
  interface PatchItem {
    key: ItemKey;
    bucket: string;
    identity: string;
    position: number;
    root: string;
    summary: object;
  }

  /** A node row in a save. */
  interface PatchNode {
    key: NodeKey;
    owner: ItemKey;
    data: string;
  }

  /**
   * A save sent by the renderer's fast save (renderer/library-client.js) or
   * built by SQLiteLibrary.fullPatch. SQLiteLibrary.commit checks it again.
   */
  interface LibraryPatch {
    /** The revision the client last saw; a different one means another session saved. */
    revision: number;
    items: PatchItem[];
    nodes: PatchNode[];
    blobs: [MediaHash, string][];
    deleteItems: ItemKey[];
    deleteNodes: NodeKey[];
    /** Items rewritten over a summary placeholder: every other stored node of theirs is stale. */
    replaceOwners?: ItemKey[];
  }

  // Rows as SQLite returns them (type aliases, so they can be cast from SQLite's records).
  type ItemRow = {
    key: ItemKey;
    bucket: string;
    identity: string;
    position: number;
    root: string;
    summary: string;
    checksum: string;
  };
  type NodeRow = { key: NodeKey; owner: ItemKey; data: string; checksum: string };
  type BlobRow = { hash: MediaHash; data: Uint8Array };
  /** A row of previous_items or previous_nodes: the JSON of the old row, or null if it was new. */
  type PreviousRow = { key: string; value: string | null };
  /** A prepared statement that looks one row up by key, typed by the row it returns. */
  interface RowLookup<Row> {
    get(key: string): Row | undefined;
  }

  /** Hooks the tests use to interrupt a save at a chosen moment. */
  interface SQLiteOptions {
    beforeCommit?: () => void;
    beforePublish?: () => void;
  }

  /** The library with every item as a summary placeholder. */
  interface Catalog {
    data: StoredLibrary;
    revision: number;
    sqlite: true;
    /** '$meta' node rows, the baseline for the renderer's next fast save. */
    metaNodes: [NodeKey, string][];
  }

  /** What opening the library gives the renderer: the catalog, or an error and no data. */
  interface LoadResult {
    data: StoredLibrary | null;
    revision?: number;
    sqlite?: true;
    metaNodes?: [NodeKey, string][];
    warning?: string;
    error?: string;
  }

  /** One fully loaded item and its node rows. */
  interface ItemResult {
    /** The rebuilt item (or '$meta' object); its shape is whatever was saved. */
    value: any;
    nodes: [NodeKey, string][];
    revision: number;
  }

  /** A saved thumbnail, or the item to draw one from. */
  type PreviewResult = { thumbnail: string; revision: number } | { value: any; revision: number };

  /** A thumbnail the renderer drew; data is checked before it is stored. */
  interface ThumbnailRequest {
    key: ItemKey;
    data: unknown;
    revision: number;
  }

  interface CommitResult {
    revision: number;
    changedNodes: number;
    changedItems?: number;
  }

  /** A request to the library worker (src/library-worker.cjs). */
  type LibraryJob = { id: number } & (
    | { op: 'load' | 'snapshot'; data?: undefined }
    | { op: 'get' | 'preview'; data: ItemKey }
    | { op: 'thumbnail'; data: ThumbnailRequest }
    | { op: 'missing-media'; data: unknown }
    | { op: 'commit'; data: LibraryPatch }
    | { op: 'restore'; data: StoredLibrary }
  );

  /** The worker's answer to a LibraryJob with the same id. */
  type LibraryReply = { id: number; value?: unknown; error?: string };

  /** An EPS or PDF to turn into SVG (src/vector-converter.cjs). Checked before use. */
  interface VectorRequest {
    bytes: unknown;
    format: string;
    /** 1-based page; null asks how many pages there are first. */
    page?: number | null;
    /** 'decal' allows images and gradients and a larger result. */
    purpose?: 'template' | 'decal';
  }

  /** A page count (several pages and none chosen), or the converted page. */
  type VectorResult = { pages: number } | { pages: number; page: number; svg: string };
}
