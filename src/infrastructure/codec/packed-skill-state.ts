// src/infrastructure/codec/packed-skill-state.ts — 32-Byte/Node Binary Codec (3,840 Bytes for 120 Nodes)
// Compresses 120 Postgres rows (~63 KB w/ indexes) into ONE 3.84 KB BYTEA column (16x storage savings).

export const NODE_COUNT = 120;
export const BYTES_PER_NODE = 32;
export const PACKED_BLOB_BYTES = NODE_COUNT * BYTES_PER_NODE; // 3,840 bytes exact

export interface CompactNodeState {
  elo: number;
  rd: number;
  pMastery: number;
  fsrsS: number;
  fsrsD: number;
  lastEpochMin: number;
  reps: number;
  lapses: number;
  vol: number;
  archetypeMask: number;
  flags: number;
}

export function createDefaultCompactNode(): CompactNodeState {
  return {
    elo: 1200,
    rd: 260,
    pMastery: 0.2,
    fsrsS: 1.0,
    fsrsD: 5.0,
    lastEpochMin: 0,
    reps: 0,
    lapses: 0,
    vol: 0.06,
    archetypeMask: 0,
    flags: 0,
  };
}

export function packSkillStates(nodes: readonly CompactNodeState[]): Uint8Array {
  const buf = new ArrayBuffer(PACKED_BLOB_BYTES);
  const dv = new DataView(buf);
  const fallback = createDefaultCompactNode();

  for (let i = 0; i < NODE_COUNT; i++) {
    const n = nodes[i] ?? fallback;
    const o = i * BYTES_PER_NODE;
    dv.setFloat32(o + 0, n.elo, true);
    dv.setFloat32(o + 4, n.rd, true);
    dv.setFloat32(o + 8, n.pMastery, true);
    dv.setFloat32(o + 12, n.fsrsS, true);
    dv.setFloat32(o + 16, n.fsrsD, true);
    dv.setUint32(o + 20, n.lastEpochMin >>> 0, true);
    const reps = Math.max(0, Math.min(255, Math.round(n.reps)));
    const lapses = Math.max(0, Math.min(255, Math.round(n.lapses)));
    dv.setUint16(o + 24, (reps << 8) | lapses, true);
    dv.setUint16(o + 26, Math.round(Math.min(1, Math.max(0, n.vol)) * 65535), true);
    dv.setUint16(o + 28, n.archetypeMask & 0xffff, true);
    dv.setUint16(o + 30, n.flags & 0xffff, true);
  }
  return new Uint8Array(buf);
}

export function unpackSkillStates(bytes: Uint8Array): CompactNodeState[] {
  if (bytes.byteLength < PACKED_BLOB_BYTES) {
    throw new Error(
      `Invalid packed skill blob length: expected >= ${PACKED_BLOB_BYTES}, got ${bytes.byteLength}`,
    );
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: CompactNodeState[] = new Array(NODE_COUNT);

  for (let i = 0; i < NODE_COUNT; i++) {
    const o = i * BYTES_PER_NODE;
    const rl = dv.getUint16(o + 24, true);
    out[i] = {
      elo: dv.getFloat32(o + 0, true),
      rd: dv.getFloat32(o + 4, true),
      pMastery: dv.getFloat32(o + 8, true),
      fsrsS: dv.getFloat32(o + 12, true),
      fsrsD: dv.getFloat32(o + 16, true),
      lastEpochMin: dv.getUint32(o + 20, true),
      reps: (rl >> 8) & 0xff,
      lapses: rl & 0xff,
      vol: dv.getUint16(o + 26, true) / 65535,
      archetypeMask: dv.getUint16(o + 28, true),
      flags: dv.getUint16(o + 30, true),
    };
  }
  return out;
}
