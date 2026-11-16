import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import geojsonvt from 'geojson-vt';
import { zxyToTileId } from 'pmtiles';
import { GeoBBox } from '../types/history';

export interface VectorLayerInputSpec {
  layerName: string;
  minZoom: number;
  maxZoom: number;
  description?: string;
  featureCollection: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      id?: number;
      properties: Record<string, unknown>;
      geometry: {
        type: string;
        coordinates: any;
      };
    }>;
  };
}

export interface BuildPmtilesArchiveOptions {
  archiveName: string;
  description: string;
  minZoom: number;
  maxZoom: number;
  bounds?: GeoBBox;
  center?: [number, number, number];
  layers: VectorLayerInputSpec[];
}

/* ============================================================================
 * 1. PROTOBUF & MAPBOX VECTOR TILE (MVT v2.1) ENCODER
 * ========================================================================== */

class PbfWriter {
  private buf: Uint8Array;
  private pos = 0;

  constructor(initialCapacity = 4096) {
    this.buf = new Uint8Array(initialCapacity);
  }

  private ensure(extra: number): void {
    if (this.pos + extra <= this.buf.length) return;
    let nextCap = this.buf.length * 2;
    while (nextCap < this.pos + extra) {
      nextCap *= 2;
    }
    const next = new Uint8Array(nextCap);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
  }

  public writeByte(b: number): void {
    this.ensure(1);
    this.buf[this.pos++] = b & 0xff;
  }

  public writeVarint(val: number): void {
    // Support up to 53-bit non-negative JS safe integers
    let v = Math.floor(val);
    if (v < 0) v = 0;
    while (v >= 0x80) {
      this.writeByte((v & 0x7f) | 0x80);
      v = Math.floor(v / 128);
    }
    this.writeByte(v & 0x7f);
  }

  public writeSVarint(val: number): void {
    // 32-bit zigzag encoding for MVT commands / sint
    const n = val | 0;
    const zz = ((n << 1) ^ (n >> 31)) >>> 0;
    this.writeVarint(zz);
  }

  public writeSVarint64(val: number): void {
    const big = BigInt(Math.trunc(val));
    const zz = (big << 1n) ^ (big < 0n ? -1n : 0n);
    let cur = zz;
    while (cur >= 0x80n) {
      this.writeByte(Number(cur & 0x7fn) | 0x80);
      cur >>= 7n;
    }
    this.writeByte(Number(cur & 0x7fn));
  }

  public writeTag(fieldNumber: number, wireType: number): void {
    this.writeVarint((fieldNumber << 3) | wireType);
  }

  public writeBytesField(fieldNumber: number, bytes: Uint8Array): void {
    this.writeTag(fieldNumber, 2);
    this.writeVarint(bytes.length);
    this.ensure(bytes.length);
    this.buf.set(bytes, this.pos);
    this.pos += bytes.length;
  }

  public writeStringField(fieldNumber: number, str: string): void {
    const encoded = Buffer.from(str, 'utf8');
    this.writeBytesField(fieldNumber, encoded);
  }

  public writeUIntField(fieldNumber: number, val: number): void {
    this.writeTag(fieldNumber, 0);
    this.writeVarint(val);
  }

  public writeBoolField(fieldNumber: number, val: boolean): void {
    this.writeTag(fieldNumber, 0);
    this.writeByte(val ? 1 : 0);
  }

  public writeDoubleField(fieldNumber: number, val: number): void {
    this.writeTag(fieldNumber, 1);
    this.ensure(8);
    const dv = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 8);
    dv.setFloat64(0, val, true);
    this.pos += 8;
  }

  public writePackedVarintField(fieldNumber: number, values: number[]): void {
    if (values.length === 0) return;
    const sub = new PbfWriter(values.length * 2 + 8);
    for (let i = 0; i < values.length; i++) {
      sub.writeVarint(values[i]);
    }
    this.writeBytesField(fieldNumber, sub.finish());
  }

  public finish(): Uint8Array {
    return this.buf.subarray(0, this.pos);
  }
}

function encodeMvtValue(val: unknown): Uint8Array {
  const w = new PbfWriter(32);
  if (typeof val === 'string') {
    w.writeStringField(1, val);
  } else if (typeof val === 'boolean') {
    w.writeBoolField(7, val);
  } else if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      if (val >= 0) {
        w.writeUIntField(5, val);
      } else {
        w.writeTag(6, 0);
        w.writeSVarint64(val);
      }
    } else {
      w.writeDoubleField(3, val);
    }
  } else {
    w.writeStringField(1, String(val));
  }
  return w.finish();
}

function cmd(id: number, count: number): number {
  return ((id & 0x7) | (count << 3)) >>> 0;
}

function zz32(n: number): number {
  const v = n | 0;
  return ((v << 1) ^ (v >> 31)) >>> 0;
}

function encodeGeoJsonVtGeometry(type: 1 | 2 | 3, geom: any): number[] {
  const out: number[] = [];
  let cx = 0;
  let cy = 0;

  if (type === 1) {
    // Point / MultiPoint: geom is Array<[x, y]>
    const pts = geom as Array<[number, number]>;
    if (!pts || pts.length === 0) return out;
    out.push(cmd(1, pts.length));
    for (let i = 0; i < pts.length; i++) {
      const px = Math.round(pts[i][0]);
      const py = Math.round(pts[i][1]);
      out.push(zz32(px - cx), zz32(py - cy));
      cx = px;
      cy = py;
    }
    return out;
  }

  if (type === 2) {
    // LineString / MultiLineString: geom is Array<Array<[x, y]>>
    const lines = geom as Array<Array<[number, number]>>;
    for (let l = 0; l < lines.length; l++) {
      const rawLine = lines[l];
      if (!rawLine || rawLine.length < 2) continue;
      // Deduplicate consecutive identical integer coordinates
      const clean: Array<[number, number]> = [];
      for (let i = 0; i < rawLine.length; i++) {
        const px = Math.round(rawLine[i][0]);
        const py = Math.round(rawLine[i][1]);
        if (
          clean.length === 0 ||
          clean[clean.length - 1][0] !== px ||
          clean[clean.length - 1][1] !== py
        ) {
          clean.push([px, py]);
        }
      }
      if (clean.length < 2) continue;

      out.push(cmd(1, 1));
      out.push(zz32(clean[0][0] - cx), zz32(clean[0][1] - cy));
      cx = clean[0][0];
      cy = clean[0][1];

      out.push(cmd(2, clean.length - 1));
      for (let i = 1; i < clean.length; i++) {
        const px = clean[i][0];
        const py = clean[i][1];
        out.push(zz32(px - cx), zz32(py - cy));
        cx = px;
        cy = py;
      }
    }
    return out;
  }

  // Polygon / MultiPolygon (type === 3): geom is Array<Array<[x, y]>>
  const rings = geom as Array<Array<[number, number]>>;
  for (let r = 0; r < rings.length; r++) {
    const rawRing = rings[r];
    if (!rawRing || rawRing.length < 4) continue;
    const clean: Array<[number, number]> = [];
    for (let i = 0; i < rawRing.length; i++) {
      const px = Math.round(rawRing[i][0]);
      const py = Math.round(rawRing[i][1]);
      if (
        clean.length === 0 ||
        clean[clean.length - 1][0] !== px ||
        clean[clean.length - 1][1] !== py
      ) {
        clean.push([px, py]);
      }
    }
    // Strip closing duplicate vertex (MVT ClosePath implicitly closes back to MoveTo)
    if (
      clean.length >= 2 &&
      clean[clean.length - 1][0] === clean[0][0] &&
      clean[clean.length - 1][1] === clean[0][1]
    ) {
      clean.pop();
    }
    if (clean.length < 3) continue;

    out.push(cmd(1, 1));
    out.push(zz32(clean[0][0] - cx), zz32(clean[0][1] - cy));
    cx = clean[0][0];
    cy = clean[0][1];

    out.push(cmd(2, clean.length - 1));
    for (let i = 1; i < clean.length; i++) {
      const px = clean[i][0];
      const py = clean[i][1];
      out.push(zz32(px - cx), zz32(py - cy));
      cx = px;
      cy = py;
    }
    // ClosePath does NOT move the MVT cursor `(cx, cy)` per MVT v2.1 specification
    out.push(cmd(7, 1));
  }
  return out;
}

export interface RawVtLayerSlice {
  layerName: string;
  extent?: number;
  features: Array<{
    id?: number | string;
    type: 1 | 2 | 3;
    geometry: any;
    tags?: Record<string, unknown> | null;
  }>;
}

/**
 * Encodes one or more `geojson-vt` layer slices into a Mapbox Vector Tile v2.1 binary PBF buffer.
 */
export function encodeMvtTile(layers: RawVtLayerSlice[]): Uint8Array {
  const tileWriter = new PbfWriter(2048);

  for (const layer of layers) {
    if (!layer.features || layer.features.length === 0) continue;

    const keyIndex = new Map<string, number>();
    const keys: string[] = [];
    const valIndex = new Map<string, number>();
    const encodedValues: Uint8Array[] = [];
    const encodedFeatures: Uint8Array[] = [];

    for (const feat of layer.features) {
      const geomCmds = encodeGeoJsonVtGeometry(feat.type, feat.geometry);
      if (geomCmds.length === 0) continue;

      const tagsPacked: number[] = [];
      if (feat.tags) {
        for (const [k, v] of Object.entries(feat.tags)) {
          if (v === undefined || v === null) continue;
          let kIdx = keyIndex.get(k);
          if (kIdx === undefined) {
            kIdx = keys.length;
            keyIndex.set(k, kIdx);
            keys.push(k);
          }
          const vSig = `${typeof v}:${String(v)}`;
          let vIdx = valIndex.get(vSig);
          if (vIdx === undefined) {
            vIdx = encodedValues.length;
            valIndex.set(vSig, vIdx);
            encodedValues.push(encodeMvtValue(v));
          }
          tagsPacked.push(kIdx, vIdx);
        }
      }

      const fw = new PbfWriter(128 + geomCmds.length * 2);
      const rawId =
        typeof feat.id === 'number'
          ? feat.id
          : typeof feat.tags?.fid === 'number'
            ? (feat.tags.fid as number)
            : undefined;
      if (typeof rawId === 'number' && Number.isFinite(rawId) && rawId >= 0) {
        fw.writeUIntField(1, Math.trunc(rawId));
      }
      if (tagsPacked.length > 0) {
        fw.writePackedVarintField(2, tagsPacked);
      }
      fw.writeUIntField(3, feat.type);
      fw.writePackedVarintField(4, geomCmds);
      encodedFeatures.push(fw.finish());
    }

    if (encodedFeatures.length === 0) continue;

    const lw = new PbfWriter(1024);
    lw.writeUIntField(15, 2); // version = 2 (MVT v2.1)
    lw.writeStringField(1, layer.layerName);
    for (const ef of encodedFeatures) {
      lw.writeBytesField(2, ef);
    }
    for (const k of keys) {
      lw.writeStringField(3, k);
    }
    for (const ev of encodedValues) {
      lw.writeBytesField(4, ev);
    }
    lw.writeUIntField(5, layer.extent ?? 4096);

    tileWriter.writeBytesField(3, lw.finish());
  }

  return tileWriter.finish();
}

/* ============================================================================
 * 2. PMTILES v3 BINARY ARCHIVE SERIALIZER (SPEC v3 + HILBERT + GZIP)
 * ========================================================================== */

function lonToTileX(lon: number, z: number): number {
  const n = Math.pow(2, z);
  const clamped = Math.max(-179.9999, Math.min(179.9999, lon));
  return Math.max(0, Math.min(n - 1, Math.floor(((clamped + 180) / 360) * n)));
}

function latToTileY(lat: number, z: number): number {
  const n = Math.pow(2, z);
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return Math.max(0, Math.min(n - 1, Math.floor(y)));
}

interface RawDirectoryEntry {
  tileId: number;
  offset: number;
  length: number;
  runLength: number;
}

function serializePmtilesDirectory(entries: RawDirectoryEntry[]): Uint8Array {
  const w = new PbfWriter(Math.max(256, entries.length * 16));
  w.writeVarint(entries.length);

  // 1. Delta-encoded Hilbert tileIds
  let lastId = 0;
  for (let i = 0; i < entries.length; i++) {
    w.writeVarint(entries[i].tileId - lastId);
    lastId = entries[i].tileId;
  }
  // 2. Run lengths
  for (let i = 0; i < entries.length; i++) {
    w.writeVarint(entries[i].runLength);
  }
  // 3. Compressed tile byte lengths
  for (let i = 0; i < entries.length; i++) {
    w.writeVarint(entries[i].length);
  }
  // 4. Clustered byte offsets (0 means contiguous immediately after previous entry)
  for (let i = 0; i < entries.length; i++) {
    if (i > 0 && entries[i].offset === entries[i - 1].offset + entries[i - 1].length) {
      w.writeVarint(0);
    } else {
      w.writeVarint(entries[i].offset + 1);
    }
  }
  return zlib.gzipSync(w.finish(), { level: 9 });
}

function computeDatasetBoundsFromLayers(layers: VectorLayerInputSpec[]): GeoBBox {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  const visitCoords = (coords: any) => {
    if (!Array.isArray(coords) || coords.length === 0) return;
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      const lon = coords[0];
      const lat = coords[1];
      if (lon < minLon) minLon = lon;
      if (lat < minLat) minLat = lat;
      if (lon > maxLon) maxLon = lon;
      if (lat > maxLat) maxLat = lat;
      return;
    }
    for (let i = 0; i < coords.length; i++) {
      visitCoords(coords[i]);
    }
  };

  for (const layer of layers) {
    for (const f of layer.featureCollection.features) {
      visitCoords(f.geometry?.coordinates);
    }
  }

  if (!Number.isFinite(minLon) || minLon >= maxLon || minLat >= maxLat) {
    return { minLon: -15, minLat: 20, maxLon: 50, maxLat: 55 };
  }
  return {
    minLon: Math.max(-179.9, minLon - 0.5),
    minLat: Math.max(-85.0, minLat - 0.5),
    maxLon: Math.min(179.9, maxLon + 0.5),
    maxLat: Math.min(85.0, maxLat + 0.5),
  };
}

/**
 * Compiles multiple GeoJSON layers directly into a spec-compliant PMTiles v3 binary archive
 * containing Hilbert-ordered, content-deduplicated, Gzip-compressed MVT v2.1 vector tiles.
 */
export function buildPmtilesArchiveFromLayers(options: BuildPmtilesArchiveOptions): Uint8Array {
  const { archiveName, description, minZoom, maxZoom, layers } = options;
  const bounds = options.bounds ?? computeDatasetBoundsFromLayers(layers);

  const vtIndices = layers.map((l) => {
    const VtCtor = geojsonvt as any;
    const vtOptions = {
      maxZoom: Math.max(l.maxZoom, maxZoom),
      indexMaxZoom: Math.min(7, Math.max(l.maxZoom, maxZoom)),
      indexMaxPoints: 0,
      tolerance: 2.2,
      extent: 4096,
      buffer: 64,
      promoteId: 'fid',
    };
    const index = new VtCtor(l.featureCollection, vtOptions);
    return { spec: l, index };
  });

  const rawTilePayloads: Array<{ tileId: number; mvtGz: Uint8Array; hash: string }> = [];
  const gzByHash = new Map<string, Uint8Array>();

  for (let z = minZoom; z <= maxZoom; z++) {
    const x0 = z === 0 ? 0 : lonToTileX(bounds.minLon, z);
    const x1 = z === 0 ? 0 : lonToTileX(bounds.maxLon, z);
    const y0 = z === 0 ? 0 : latToTileY(bounds.maxLat, z);
    const y1 = z === 0 ? 0 : latToTileY(bounds.minLat, z);

    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const slices: RawVtLayerSlice[] = [];
        for (const { spec, index } of vtIndices) {
          if (z < spec.minZoom || z > spec.maxZoom) continue;
          const vtTile = index.getTile(z, x, y);
          if (vtTile && vtTile.features && vtTile.features.length > 0) {
            slices.push({
              layerName: spec.layerName,
              extent: 4096,
              features: vtTile.features as any,
            });
          }
        }
        if (slices.length === 0) continue;

        const mvtBytes = encodeMvtTile(slices);
        if (mvtBytes.length === 0) continue;

        const hash = crypto.createHash('sha1').update(mvtBytes).digest('hex');
        let mvtGz = gzByHash.get(hash);
        if (!mvtGz) {
          mvtGz = zlib.gzipSync(mvtBytes, { level: 9 });
          gzByHash.set(hash, mvtGz);
        }
        rawTilePayloads.push({
          tileId: zxyToTileId(z, x, y),
          mvtGz,
          hash,
        });
      }
    }
  }

  // Ensure at least one valid root/anchor tile exists so PMTiles readers never encounter an empty directory
  if (rawTilePayloads.length === 0) {
    const emptyGz = zlib.gzipSync(new Uint8Array(0));
    rawTilePayloads.push({
      tileId: zxyToTileId(minZoom, 0, 0),
      mvtGz: emptyGz,
      hash: 'empty',
    });
  }

  // Sort strictly ascending by Hilbert tileId (`clustered = 1`)
  rawTilePayloads.sort((a, b) => a.tileId - b.tileId);

  // Deduplicate identical compressed tile blobs while maintaining monotonic clustered offsets where possible
  const offsetByHash = new Map<string, { offset: number; length: number }>();
  const dataChunks: Uint8Array[] = [];
  let currentDataOffset = 0;

  const dirEntries: RawDirectoryEntry[] = [];
  for (const item of rawTilePayloads) {
    let stored = offsetByHash.get(item.hash);
    if (!stored) {
      stored = { offset: currentDataOffset, length: item.mvtGz.length };
      offsetByHash.set(item.hash, stored);
      dataChunks.push(item.mvtGz);
      currentDataOffset += item.mvtGz.length;
    }
    dirEntries.push({
      tileId: item.tileId,
      offset: stored.offset,
      length: stored.length,
      runLength: 1,
    });
  }

  // Coalesce adjacent Hilbert tiles that share the exact same deduplicated content into single `runLength > 1` entries
  const coalescedEntries: RawDirectoryEntry[] = [];
  for (const entry of dirEntries) {
    const prev = coalescedEntries[coalescedEntries.length - 1];
    if (
      prev &&
      prev.offset === entry.offset &&
      prev.length === entry.length &&
      prev.tileId + prev.runLength === entry.tileId
    ) {
      prev.runLength += 1;
    } else {
      coalescedEntries.push({ ...entry });
    }
  }

  const rootDirGz = serializePmtilesDirectory(coalescedEntries);

  const vectorLayersMeta = layers.map((l) => {
    const fields: Record<string, string> = {};
    const sample = l.featureCollection.features[0]?.properties || {};
    for (const [k, v] of Object.entries(sample)) {
      fields[k] =
        typeof v === 'number' ? 'Number' : typeof v === 'boolean' ? 'Boolean' : 'String';
    }
    return {
      id: l.layerName,
      description: l.description || l.layerName,
      minzoom: l.minZoom,
      maxzoom: l.maxZoom,
      fields,
    };
  });

  const jsonMetadataObj = {
    name: archiveName,
    description,
    version: '1.0.0',
    type: 'overlay',
    format: 'pbf',
    vector_layers: vectorLayersMeta,
  };
  const jsonMetaGz = zlib.gzipSync(Buffer.from(JSON.stringify(jsonMetadataObj), 'utf8'), {
    level: 9,
  });

  const HEADER_SIZE = 127;
  const rootDirOffset = HEADER_SIZE;
  const rootDirLength = rootDirGz.length;
  const jsonMetaOffset = rootDirOffset + rootDirLength;
  const jsonMetaLength = jsonMetaGz.length;
  const tileDataOffset = jsonMetaOffset + jsonMetaLength;
  const tileDataLength = currentDataOffset;

  const totalArchiveBytes = tileDataOffset + tileDataLength;
  const archive = new Uint8Array(totalArchiveBytes);
  const dv = new DataView(archive.buffer);

  // Magic "PMTiles" + Spec Version 3
  const magic = [0x50, 0x4d, 0x54, 0x69, 0x6c, 0x65, 0x73, 0x03];
  for (let i = 0; i < magic.length; i++) {
    archive[i] = magic[i];
  }

  const setU64 = (byteOffset: number, val: number) => {
    dv.setBigUint64(byteOffset, BigInt(val), true);
  };

  setU64(8, rootDirOffset);
  setU64(16, rootDirLength);
  setU64(24, jsonMetaOffset);
  setU64(32, jsonMetaLength);
  setU64(40, 0); // leafDirectoryOffset
  setU64(48, 0); // leafDirectoryLength
  setU64(56, tileDataOffset);
  setU64(64, tileDataLength);
  setU64(72, rawTilePayloads.length); // numAddressedTiles
  setU64(80, coalescedEntries.length); // numTileEntries
  setU64(88, offsetByHash.size); // numTileContents

  archive[96] = 1; // clustered = true
  archive[97] = 2; // internalCompression = Gzip (2)
  archive[98] = 2; // tileCompression = Gzip (2)
  archive[99] = 1; // tileType = Mvt (1)
  archive[100] = minZoom & 0xff;
  archive[101] = maxZoom & 0xff;

  const safeMinLon = Math.min(bounds.minLon, bounds.maxLon - 0.1);
  const safeMaxLon = Math.max(bounds.maxLon, safeMinLon + 0.1);
  const safeMinLat = Math.min(bounds.minLat, bounds.maxLat - 0.1);
  const safeMaxLat = Math.max(bounds.maxLat, safeMinLat + 0.1);

  dv.setInt32(102, Math.round(safeMinLon * 1e7), true);
  dv.setInt32(106, Math.round(safeMinLat * 1e7), true);
  dv.setInt32(110, Math.round(safeMaxLon * 1e7), true);
  dv.setInt32(114, Math.round(safeMaxLat * 1e7), true);

  const centerZoom = options.center
    ? options.center[2]
    : Math.round((minZoom + maxZoom) * 0.5);
  const centerLon = options.center
    ? options.center[0]
    : (safeMinLon + safeMaxLon) * 0.5;
  const centerLat = options.center
    ? options.center[1]
    : (safeMinLat + safeMaxLat) * 0.5;

  archive[118] = centerZoom & 0xff;
  dv.setInt32(119, Math.round(centerLon * 1e7), true);
  dv.setInt32(123, Math.round(centerLat * 1e7), true);

  archive.set(rootDirGz, rootDirOffset);
  archive.set(jsonMetaGz, jsonMetaOffset);

  let cursor = tileDataOffset;
  for (const chunk of dataChunks) {
    archive.set(chunk, cursor);
    cursor += chunk.length;
  }

  return archive;
}

/* ============================================================================
 * 3. TIPPECANOE `.geojsonl` + CLI / NATIVE PMTILES HYBRID COMPILER
 * ========================================================================== */

let cachedHasTippecanoe: boolean | null = null;

export function isTippecanoeAvailable(): boolean {
  if (cachedHasTippecanoe !== null) return cachedHasTippecanoe;
  try {
    const res = spawnSync('tippecanoe', ['--version'], { stdio: 'ignore' });
    cachedHasTippecanoe = res.status === 0;
  } catch {
    cachedHasTippecanoe = false;
  }
  return cachedHasTippecanoe;
}

/**
 * Emits Tippecanoe-ready `.geojsonl` (newline-delimited GeoJSON with `tippecanoe` layer directives)
 * and compiles `.pmtiles` via `tippecanoe` CLI when installed, or via the built-in MVT+PMTiles v3 compiler.
 */
export function compileTippecanoeOrNativePmtiles(
  options: BuildPmtilesArchiveOptions & {
    outputPmtilesPath: string;
    stagingGeojsonlPath?: string;
  },
): { compiler: 'tippecanoe' | 'native-mvt-pmtiles-v3'; byteLength: number } {
  const outDir = path.dirname(options.outputPmtilesPath);
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  if (options.stagingGeojsonlPath) {
    const stagingDir = path.dirname(options.stagingGeojsonlPath);
    if (!fs.existsSync(stagingDir)) {
      fs.mkdirSync(stagingDir, { recursive: true });
    }
    const lines: string[] = [];
    for (const layer of options.layers) {
      for (const feat of layer.featureCollection.features) {
        lines.push(
          JSON.stringify({
            type: 'Feature',
            id: feat.id,
            tippecanoe: {
              layer: layer.layerName,
              minzoom: layer.minZoom,
              maxzoom: layer.maxZoom,
            },
            properties: feat.properties,
            geometry: feat.geometry,
          }),
        );
      }
    }
    fs.writeFileSync(options.stagingGeojsonlPath, `${lines.join('\n')}\n`, 'utf8');
  }

  if (isTippecanoeAvailable() && options.stagingGeojsonlPath) {
    const args = [
      '-o',
      options.outputPmtilesPath,
      '--force',
      '--read-parallel',
      '--detect-shared-borders',
      '--hilbert',
      '--coalesce-smallest-as-needed',
      '--no-tiny-polygon-reduction-at-maximum-zoom',
      '--use-attribute-for-id=fid',
      '-Z',
      String(options.minZoom),
      '-z',
      String(options.maxZoom),
      options.stagingGeojsonlPath,
    ];
    const run = spawnSync('tippecanoe', args, { stdio: 'inherit' });
    if (run.status === 0 && fs.existsSync(options.outputPmtilesPath)) {
      const stat = fs.statSync(options.outputPmtilesPath);
      return { compiler: 'tippecanoe', byteLength: stat.size };
    }
  }

  const bytes = buildPmtilesArchiveFromLayers(options);
  fs.writeFileSync(options.outputPmtilesPath, bytes);
  return { compiler: 'native-mvt-pmtiles-v3', byteLength: bytes.byteLength };
}
