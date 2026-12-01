import { decryptSample } from './content-key.js';

interface Box {
  typ: string;
  off: number;
  size: number;
  hdr: number;
  children: Box[] | null;
}

const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf', 'udta', 'meta']);
const ENCRYPTION_BOXES = new Set(['senc', 'saio', 'saiz', 'sgpd', 'sbgp']);

function parseBoxes(data: Buffer, start: number, end: number): Box[] {
  const boxes: Box[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = data.readUInt32BE(offset);
    const typ = data.toString('latin1', offset + 4, offset + 8);
    let header = 8;
    if (size === 1) {
      size = Number(data.readBigUInt64BE(offset + 8));
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < header || offset + size > end) break;
    boxes.push({
      typ,
      off: offset,
      size,
      hdr: header,
      children: CONTAINERS.has(typ) ? parseBoxes(data, offset + header, offset + size) : null,
    });
    offset += size;
  }
  return boxes;
}

function* walk(boxes: Box[]): Generator<Box> {
  for (const box of boxes) {
    if (box.children) yield* walk(box.children);
    yield box;
  }
}

function cloneBox(box: Box): Box {
  return {
    typ: box.typ,
    off: box.off,
    size: box.size,
    hdr: box.hdr,
    children: box.children?.map(cloneBox) ?? null,
  };
}

function prune(box: Box): Box {
  if (!box.children) return box;
  box.children = box.children.filter((child) => !ENCRYPTION_BOXES.has(child.typ)).map(prune);
  return box;
}

function findBox(boxes: Box[] | null, typ: string): Box | undefined {
  return boxes?.find((box) => box.typ === typ);
}

/**
 * Rebuilds the moov box: drops encryption descriptor boxes, rewrites
 * encv/enca sample entries back to their original codec and fixes stco offsets.
 * Returns the serialized moov; `data` may be patched in place for stco.
 */
function rebuildMoov(data: Buffer, moov: Box): Buffer {
  const tree = prune(cloneBox(moov));
  const patches = new Map<number, Buffer>();

  for (const box of walk([tree])) {
    if (box.typ !== 'stsd') continue;
    const content = box.off + 8;
    const count = data.readUInt32BE(content + 4);
    let offset = content + 8;
    const entries: Buffer[] = [];
    for (let i = 0; i < count; i++) {
      const size = data.readUInt32BE(offset);
      const typ = data.toString('latin1', offset + 4, offset + 8);
      if (typ !== 'encv' && typ !== 'enca') {
        entries.push(Buffer.from(data.subarray(offset, offset + size)));
        offset += size;
        continue;
      }
      const headerSize = typ === 'encv' ? 78 : 28;
      const children = parseBoxes(data, offset + 8 + headerSize, offset + size);
      let original = 'mp4a';
      if (typ === 'encv') {
        const sinf = findBox(children, 'sinf');
        const frma = findBox(sinf?.children ?? null, 'frma');
        const codec = frma && frma.size === frma.hdr + 4
          ? data.toString('latin1', frma.off + frma.hdr, frma.off + frma.hdr + 4)
          : null;
        const avc = children.some((child) => child.typ === 'avcC');
        const hevc = children.some((child) => child.typ === 'hvcC');
        original = codec ?? (avc && !hevc ? 'avc1' : hevc && !avc ? 'hvc1' : '');
        if (!['avc1', 'avc3', 'hvc1', 'hev1'].includes(original) ||
            (original.startsWith('avc') ? !avc || hevc : !hevc || avc)) {
          throw new Error('无法确定加密视频的原始编码（codec）');
        }
      }
      const entry = Buffer.alloc(8 + headerSize);
      entry.writeUInt32BE(0, 0);
      entry.write(original, 4, 4, 'latin1');
      data.copy(entry, 8, offset + 8, offset + 8 + headerSize);
      const extra = Buffer.concat(
        children.filter((child) => child.typ !== 'sinf').map((child) => Buffer.from(data.subarray(child.off, child.off + child.size))),
      );
      const full = Buffer.concat([entry, extra]);
      full.writeUInt32BE(full.length, 0);
      entries.push(full);
      offset += size;
    }
    const header = Buffer.alloc(16);
    data.copy(header, 0, box.off, content + 8);
    header.writeUInt32BE(entries.length, 12);
    const fullStsd = Buffer.concat([header, ...entries]);
    fullStsd.writeUInt32BE(fullStsd.length, 0);
    patches.set(box.off, fullStsd);
  }

  const serialize = (box: Box): Buffer => {
    if (!box.children) return patches.get(box.off) ?? Buffer.from(data.subarray(box.off, box.off + box.size));
    const body = Buffer.concat(box.children.map(serialize));
    const header = Buffer.alloc(box.hdr);
    data.copy(header, 0, box.off, box.off + box.hdr);
    if (box.hdr === 8) header.writeUInt32BE(8 + body.length, 0);
    else {
      header.writeUInt32BE(1, 0);
      header.writeBigUInt64BE(BigInt(16 + body.length), 8);
    }
    return Buffer.concat([header, body]);
  };

  const first = serialize(tree);
  const delta = moov.size - first.length;
  if (delta !== 0) {
    for (const box of walk([tree])) {
      if (box.typ !== 'stco') continue;
      const count = data.readUInt32BE(box.off + 12);
      for (let i = 0; i < count; i++) {
        const at = box.off + 16 + i * 4;
        const value = data.readUInt32BE(at);
        if (value >= moov.off + moov.size) data.writeUInt32BE(value - delta, at);
      }
    }
  }
  return serialize(tree);
}

interface TrackInfo {
  sizes: number[];
  offsets: number[];
  ivs: Buffer[];
}

function collectTracks(data: Buffer, top: Box[]): TrackInfo[] {
  const tracks: TrackInfo[] = [];
  for (const stbl of Array.from(walk(top)).filter((box) => box.typ === 'stbl')) {
    const stsz = findBox(stbl.children, 'stsz');
    const stco = findBox(stbl.children, 'stco');
    const stsc = findBox(stbl.children, 'stsc');
    const senc = findBox(stbl.children, 'senc');
    if (!stsz || !stco || !stsc) continue;

    const sampleSize = data.readUInt32BE(stsz.off + 12);
    const sampleCount = data.readUInt32BE(stsz.off + 16);
    const sizes: number[] = [];
    if (sampleSize === 0) {
      for (let i = 0; i < sampleCount; i++) sizes.push(data.readUInt32BE(stsz.off + 20 + i * 4));
    } else {
      sizes.push(...new Array<number>(sampleCount).fill(sampleSize));
    }

    const chunkCount = data.readUInt32BE(stco.off + 12);
    const chunkOffsets: number[] = [];
    for (let i = 0; i < chunkCount; i++) chunkOffsets.push(data.readUInt32BE(stco.off + 16 + i * 4));

    const stscCount = data.readUInt32BE(stsc.off + 12);
    const stscTable: Array<[number, number]> = [];
    for (let i = 0; i < stscCount; i++) {
      stscTable.push([
        data.readUInt32BE(stsc.off + 16 + i * 12),
        data.readUInt32BE(stsc.off + 20 + i * 12),
      ]);
    }

    const ivs: Buffer[] = [];
    if (senc) {
      const count = data.readUInt32BE(senc.off + 12);
      for (let i = 0; i < count; i++) {
        ivs.push(Buffer.from(data.subarray(senc.off + 16 + i * 8, senc.off + 24 + i * 8)));
      }
    }

    const perChunk = new Map<number, number>();
    for (let i = 0; i < stscTable.length; i++) {
      const [firstChunk, samples] = stscTable[i]!;
      const next = i + 1 < stscTable.length ? stscTable[i + 1]![0] : chunkCount + 1;
      for (let chunk = firstChunk - 1; chunk < next - 1; chunk++) perChunk.set(chunk, samples);
    }

    const offsets: number[] = [];
    let sample = 0;
    for (let chunk = 0; chunk < chunkCount; chunk++) {
      let offset = chunkOffsets[chunk]!;
      const count = perChunk.get(chunk) ?? 1;
      for (let s = 0; s < count && sample < sampleCount; s++) {
        offsets.push(offset);
        offset += sizes[sample]!;
        sample++;
      }
    }
    tracks.push({ sizes, offsets, ivs });
  }
  return tracks;
}

/**
 * Decrypts a complete CENC-AES-CTR encrypted MP4 in memory and returns a new
 * Buffer with a cleaned moov box. The input buffer is never modified.
 */
export function decryptMp4Buffer(source: Buffer, key: Buffer): Buffer {
  const data = Buffer.from(source);
  const top = parseBoxes(data, 0, data.length);
  const moov = top.find((box) => box.typ === 'moov');
  if (!moov) throw new Error('no moov box found in MP4');

  for (const track of collectTracks(data, top)) {
    for (let i = 0; i < track.offsets.length; i++) {
      const offset = track.offsets[i]!;
      const size = track.sizes[i]!;
      if (offset + size > data.length || i >= track.ivs.length) continue;
      const plain = decryptSample(key, track.ivs[i]!.subarray(0, 8), data.subarray(offset, offset + size));
      plain.copy(data, offset);
    }
  }

  const newMoov = rebuildMoov(data, moov);
  const out: Buffer[] = [];
  let offset = 0;
  while (offset < data.length) {
    let size = data.readUInt32BE(offset);
    const typ = data.toString('latin1', offset + 4, offset + 8);
    const header = size === 1 ? 16 : 8;
    if (size === 1) size = Number(data.readBigUInt64BE(offset + 8));
    else if (size === 0) size = data.length - offset;
    if (size < header || offset + size > data.length) break;
    out.push(typ === 'moov' ? newMoov : Buffer.from(data.subarray(offset, offset + size)));
    offset += size;
  }
  return Buffer.concat(out);
}
