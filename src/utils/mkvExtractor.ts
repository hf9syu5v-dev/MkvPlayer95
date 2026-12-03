import { SubtitleCue, SubtitleTrack } from '../types';

// Matroska / EBML Element IDs
const ID_EBML = 0x1a45dfa3;
const ID_SEGMENT = 0x18538067;
const ID_INFO = 0x1549a966;
const ID_TIMECODE_SCALE = 0x2ad7b1;
const ID_DURATION = 0x4489;

const ID_TRACKS = 0x1654ae6b;
const ID_TRACK_ENTRY = 0xae;
const ID_TRACK_NUMBER = 0xd7;
const ID_TRACK_TYPE = 0x83;
const ID_NAME = 0x536e;
const ID_LANGUAGE = 0x22b59c;
const ID_LANGUAGE_IETF = 0x22b59d;
const ID_CODEC_ID = 0x86;

const ID_CLUSTER = 0x1f43b675;
const ID_TIMESTAMP = 0xe7;
const ID_SIMPLE_BLOCK = 0xa3;
const ID_BLOCK_GROUP = 0xa0;
const ID_BLOCK = 0xa1;
const ID_BLOCK_DURATION = 0x9b;

const TRACK_TYPE_SUBTITLE = 0x11; // 17

const IMAGE_SUB_CODECS = new Set([
  'S_HDMV/PGS',
  'S_VOBSUB',
  'S_DVBSUB',
  'S_HDMV/TEXTST',
]);

const TEXT_SUB_CODECS = new Set([
  'S_TEXT/UTF8',
  'S_TEXT/ASS',
  'S_TEXT/SSA',
  'S_TEXT/WEBVTT',
  'S_TEXT/ASCII',
]);

export interface MkvExtractResult {
  tracks: SubtitleTrack[];
  durationSec?: number;
  hasImageOnlySubtitles: boolean;
}

class BufferedFileReader {
  private file: File;
  private chunkSize: number;
  private buffer = new Uint8Array(0);
  private bufferStart = 0;
  public pos = 0;
  public readonly size: number;

  constructor(file: File, chunkSize = 4 * 1024 * 1024) {
    this.file = file;
    this.chunkSize = chunkSize;
    this.size = file.size;
  }

  private async ensure(needed: number, signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (this.pos + needed <= this.bufferStart + this.buffer.length && this.pos >= this.bufferStart) {
      return true;
    }
    if (this.pos >= this.size) {
      return false;
    }
    const readLen = Math.max(this.chunkSize, needed);
    const end = Math.min(this.size, this.pos + readLen);
    const slice = this.file.slice(this.pos, end);
    const ab = await slice.arrayBuffer();
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    this.buffer = new Uint8Array(ab);
    this.bufferStart = this.pos;
    return this.buffer.length >= needed;
  }

  async readByte(signal?: AbortSignal): Promise<number | null> {
    if (!(await this.ensure(1, signal))) return null;
    const b = this.buffer[this.pos - this.bufferStart];
    this.pos += 1;
    return b;
  }

  async readBytes(len: number, signal?: AbortSignal): Promise<Uint8Array> {
    if (len <= 0) return new Uint8Array(0);
    if (!(await this.ensure(len, signal))) {
      const avail = Math.max(0, this.size - this.pos);
      if (avail === 0) return new Uint8Array(0);
      await this.ensure(avail, signal);
      const out = this.buffer.slice(this.pos - this.bufferStart, this.pos - this.bufferStart + avail);
      this.pos += avail;
      return out;
    }
    const offset = this.pos - this.bufferStart;
    const out = this.buffer.slice(offset, offset + len);
    this.pos += len;
    return out;
  }

  skip(len: number): void {
    this.pos = Math.min(this.size, this.pos + Math.max(0, len));
  }

  seek(newPos: number): void {
    this.pos = Math.max(0, Math.min(this.size, newPos));
  }

  async readVintId(signal?: AbortSignal): Promise<number | null> {
    const b0 = await this.readByte(signal);
    if (b0 === null) return null;

    let length = 0;
    for (let i = 0; i < 4; i++) {
      if ((b0 & (0x80 >> i)) !== 0) {
        length = i + 1;
        break;
      }
    }
    if (length === 0) {
      // Fallback for invalid/8-byte IDs
      return null;
    }

    let id = b0;
    for (let i = 1; i < length; i++) {
      const next = await this.readByte(signal);
      if (next === null) return null;
      id = id * 256 + next;
    }
    return id;
  }

  async readVintSize(signal?: AbortSignal): Promise<number | null> {
    const b0 = await this.readByte(signal);
    if (b0 === null) return null;

    let length = 0;
    for (let i = 0; i < 8; i++) {
      if ((b0 & (0x80 >> i)) !== 0) {
        length = i + 1;
        break;
      }
    }
    if (length === 0) return null;

    const mask = (1 << (8 - length)) - 1;
    let value = b0 & mask;
    let allOnes = value === mask;

    for (let i = 1; i < length; i++) {
      const next = await this.readByte(signal);
      if (next === null) return null;
      if (next !== 0xff) allOnes = false;
      value = value * 256 + next;
    }

    return allOnes ? -1 : value;
  }

  async readUint(len: number, signal?: AbortSignal): Promise<number> {
    const bytes = await this.readBytes(len, signal);
    let val = 0;
    for (let i = 0; i < bytes.length; i++) {
      val = val * 256 + bytes[i];
    }
    return val;
  }

  async readFloat(len: number, signal?: AbortSignal): Promise<number> {
    const bytes = await this.readBytes(len, signal);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (len === 4) return view.getFloat32(0, false);
    if (len === 8) return view.getFloat64(0, false);
    return 0;
  }

  async readString(len: number, signal?: AbortSignal): Promise<string> {
    const bytes = await this.readBytes(len, signal);
    const decoder = new TextDecoder('utf-8', { fatal: false });
    return decoder.decode(bytes).replace(/\0+$/g, '').trim();
  }
}

function decodeVintFromUint8(buf: Uint8Array, offset: number): { value: number; length: number } | null {
  if (offset >= buf.length) return null;
  const b0 = buf[offset];
  let length = 0;
  for (let i = 0; i < 8; i++) {
    if ((b0 & (0x80 >> i)) !== 0) {
      length = i + 1;
      break;
    }
  }
  if (length === 0 || offset + length > buf.length) return null;
  const mask = (1 << (8 - length)) - 1;
  let value = b0 & mask;
  for (let i = 1; i < length; i++) {
    value = value * 256 + buf[offset + i];
  }
  return { value, length };
}

function cleanSubtitlePayload(rawText: string, codecId: string): string {
  if (!rawText) return '';
  let text = rawText.replace(/\0/g, '').trim();

  if (codecId === 'S_TEXT/ASS' || codecId === 'S_TEXT/SSA') {
    // Matroska ASS block format: ReadOrder, Layer, Style, Name, MarginL, MarginR, MarginV, Effect, Text
    let commaCount = 0;
    let textStart = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === ',') {
        commaCount++;
        if (commaCount === 8) {
          textStart = i + 1;
          break;
        }
      }
    }
    if (commaCount >= 8) {
      text = text.slice(textStart);
    }
    text = text
      .replace(/\{[^}]*\}/g, '') // remove ASS override tags {\pos(...)}
      .replace(/\\N/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\\h/g, ' ');
  } else {
    // SRT / WebVTT
    text = text
      .replace(/<[^>]+>/g, '') // strip <i>, <b>, <font>
      .replace(/\{\\[^}]+\}/g, '');
  }

  return text.replace(/\r\n/g, '\n').trim();
}

function isEnglishLang(lang: string, name: string): boolean {
  const l = lang.toLowerCase();
  const n = name.toLowerCase();
  return (
    l === 'eng' ||
    l === 'en' ||
    l.startsWith('en-') ||
    n.includes('english') ||
    n.includes('英')
  );
}

interface RawTrackInfo {
  trackNumber: number;
  trackType: number;
  codecId: string;
  lang: string;
  name: string;
}

/**
 * Extracts embedded subtitle tracks directly from a local Matroska (.mkv) File using streaming EBML parsing.
 * Only reads subtitle block payloads; fast-skips all video/audio payloads for low memory and high speed.
 */
export async function extractMkvSubtitles(
  file: File,
  options?: {
    signal?: AbortSignal;
    onProgress?: (percent: number, stage: string) => void;
  }
): Promise<MkvExtractResult> {
  const signal = options?.signal;
  const onProgress = options?.onProgress;
  const reader = new BufferedFileReader(file);

  const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
  let timecodeScaleNs = 1_000_000; // default 1ms per tick
  let durationSec: number | undefined;
  const rawTracks: RawTrackInfo[] = [];
  const cuesByTrackNum = new Map<number, SubtitleCue[]>();

  onProgress?.(0, '正在解析 MKV 容器头与字幕轨道...');

  // Verify EBML header
  const firstId = await reader.readVintId(signal);
  if (firstId !== ID_EBML) {
    return { tracks: [], hasImageOnlySubtitles: false };
  }
  const ebmlSize = await reader.readVintSize(signal);
  if (ebmlSize === null) return { tracks: [], hasImageOnlySubtitles: false };
  if (ebmlSize > 0) reader.skip(ebmlSize);

  let tracksParsed = false;
  let lastProgressReportPos = 0;

  // Read Top-level elements looking for Segment
  while (reader.pos < reader.size) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const id = await reader.readVintId(signal);
    if (id === null) break;
    const size = await reader.readVintSize(signal);
    if (size === null) break;

    if (id !== ID_SEGMENT) {
      if (size > 0) reader.skip(size);
      continue;
    }

    const segmentEnd = size < 0 ? reader.size : Math.min(reader.size, reader.pos + size);

    // Traverse inside Segment
    while (reader.pos < segmentEnd) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

      if (reader.pos - lastProgressReportPos >= 8 * 1024 * 1024) {
        lastProgressReportPos = reader.pos;
        const pct = Math.min(99, Math.round((reader.pos / reader.size) * 100));
        onProgress?.(pct, `正在扫描 MKV 内嵌字幕 (${pct}%)...`);
        await new Promise((r) => setTimeout(r, 0));
      }

      const childId = await reader.readVintId(signal);
      if (childId === null) break;
      const childSize = await reader.readVintSize(signal);
      if (childSize === null) break;

      const childEnd = childSize < 0 ? segmentEnd : Math.min(segmentEnd, reader.pos + childSize);

      if (childId === ID_INFO) {
        while (reader.pos < childEnd) {
          const infoId = await reader.readVintId(signal);
          const infoSize = await reader.readVintSize(signal);
          if (infoId === null || infoSize === null || infoSize < 0) break;
          if (infoId === ID_TIMECODE_SCALE) {
            timecodeScaleNs = await reader.readUint(infoSize, signal);
          } else if (infoId === ID_DURATION) {
            const rawDur = await reader.readFloat(infoSize, signal);
            durationSec = (rawDur * timecodeScaleNs) / 1e9;
          } else {
            reader.skip(infoSize);
          }
        }
        reader.seek(childEnd);
      } else if (childId === ID_TRACKS) {
        while (reader.pos < childEnd) {
          const tId = await reader.readVintId(signal);
          const tSize = await reader.readVintSize(signal);
          if (tId === null || tSize === null || tSize < 0) break;

          if (tId === ID_TRACK_ENTRY) {
            const entryEnd = Math.min(childEnd, reader.pos + tSize);
            const info: RawTrackInfo = {
              trackNumber: 0,
              trackType: 0,
              codecId: '',
              lang: 'und',
              name: '',
            };
            while (reader.pos < entryEnd) {
              const fId = await reader.readVintId(signal);
              const fSize = await reader.readVintSize(signal);
              if (fId === null || fSize === null || fSize < 0) break;

              if (fId === ID_TRACK_NUMBER) {
                info.trackNumber = await reader.readUint(fSize, signal);
              } else if (fId === ID_TRACK_TYPE) {
                info.trackType = await reader.readUint(fSize, signal);
              } else if (fId === ID_CODEC_ID) {
                info.codecId = await reader.readString(fSize, signal);
              } else if (fId === ID_LANGUAGE) {
                info.lang = await reader.readString(fSize, signal);
              } else if (fId === ID_LANGUAGE_IETF) {
                const ietf = await reader.readString(fSize, signal);
                if (ietf) info.lang = ietf;
              } else if (fId === ID_NAME) {
                info.name = await reader.readString(fSize, signal);
              } else {
                reader.skip(fSize);
              }
            }
            if (info.trackType === TRACK_TYPE_SUBTITLE && info.trackNumber > 0) {
              rawTracks.push(info);
              cuesByTrackNum.set(info.trackNumber, []);
            }
            reader.seek(entryEnd);
          } else {
            reader.skip(tSize);
          }
        }
        tracksParsed = true;
        reader.seek(childEnd);

        const textTracks = rawTracks.filter((t) => TEXT_SUB_CODECS.has(t.codecId));
        if (textTracks.length === 0 && rawTracks.length > 0) {
          // Only image subtitles exist; no need to scan clusters
          break;
        }
      } else if (childId === ID_CLUSTER) {
        // If Tracks wasn't encountered yet or there are no text subtitle tracks, check
        if (tracksParsed && !rawTracks.some((t) => TEXT_SUB_CODECS.has(t.codecId))) {
          reader.seek(childEnd);
          continue;
        }

        let clusterTimecode = 0;
        const textTrackMap = new Map<number, RawTrackInfo>();
        for (const t of rawTracks) {
          if (TEXT_SUB_CODECS.has(t.codecId)) {
            textTrackMap.set(t.trackNumber, t);
          }
        }

        while (reader.pos < childEnd) {
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          const cId = await reader.readVintId(signal);
          const cSize = await reader.readVintSize(signal);
          if (cId === null || cSize === null) break;

          if (cId === ID_CLUSTER) {
            // Unbounded cluster encountered new cluster start -> step back
            reader.seek(reader.pos - 5);
            break;
          }

          if (cSize < 0) break;
          const elemEnd = Math.min(childEnd, reader.pos + cSize);

          if (cId === ID_TIMESTAMP) {
            clusterTimecode = await reader.readUint(cSize, signal);
          } else if (cId === ID_SIMPLE_BLOCK) {
            // Peek header (up to 8 bytes) to check TrackNumber before allocating payload
            const headerLen = Math.min(cSize, 8);
            const hdr = await reader.readBytes(headerLen, signal);
            const tn = decodeVintFromUint8(hdr, 0);
            if (tn && textTrackMap.has(tn.value) && hdr.length >= tn.length + 3) {
              const relTime =
                ((hdr[tn.length] << 8) | hdr[tn.length + 1]) << 16 >> 16; // signed int16
              const payloadStartInHdr = tn.length + 3;
              const remainingLen = cSize - headerLen;
              const tail = remainingLen > 0 ? await reader.readBytes(remainingLen, signal) : new Uint8Array(0);
              const fullPayload = new Uint8Array(
                Math.max(0, hdr.length - payloadStartInHdr) + tail.length
              );
              fullPayload.set(hdr.slice(payloadStartInHdr), 0);
              fullPayload.set(tail, Math.max(0, hdr.length - payloadStartInHdr));

              const trackInfo = textTrackMap.get(tn.value)!;
              const rawText = utf8Decoder.decode(fullPayload);
              const cleaned = cleanSubtitlePayload(rawText, trackInfo.codecId);
              if (cleaned) {
                const startSec = ((clusterTimecode + relTime) * timecodeScaleNs) / 1e9;
                const list = cuesByTrackNum.get(tn.value)!;
                list.push({
                  id: list.length + 1,
                  start: Math.max(0, startSec),
                  end: Math.max(0, startSec + 3.5),
                  textEn: cleaned,
                });
              }
            }
            reader.seek(elemEnd);
          } else if (cId === ID_BLOCK_GROUP) {
            let blockTrackNum = -1;
            let blockRelTime = 0;
            let blockText = '';
            let blockDurationTicks: number | null = null;

            while (reader.pos < elemEnd) {
              const bgId = await reader.readVintId(signal);
              const bgSize = await reader.readVintSize(signal);
              if (bgId === null || bgSize === null || bgSize < 0) break;
              const bgElemEnd = Math.min(elemEnd, reader.pos + bgSize);

              if (bgId === ID_BLOCK) {
                const headerLen = Math.min(bgSize, 8);
                const hdr = await reader.readBytes(headerLen, signal);
                const tn = decodeVintFromUint8(hdr, 0);
                if (tn && textTrackMap.has(tn.value) && hdr.length >= tn.length + 3) {
                  blockTrackNum = tn.value;
                  blockRelTime =
                    ((hdr[tn.length] << 8) | hdr[tn.length + 1]) << 16 >> 16;
                  const payloadStartInHdr = tn.length + 3;
                  const remainingLen = bgSize - headerLen;
                  const tail =
                    remainingLen > 0 ? await reader.readBytes(remainingLen, signal) : new Uint8Array(0);
                  const fullPayload = new Uint8Array(
                    Math.max(0, hdr.length - payloadStartInHdr) + tail.length
                  );
                  fullPayload.set(hdr.slice(payloadStartInHdr), 0);
                  fullPayload.set(tail, Math.max(0, hdr.length - payloadStartInHdr));
                  const trackInfo = textTrackMap.get(tn.value)!;
                  blockText = cleanSubtitlePayload(utf8Decoder.decode(fullPayload), trackInfo.codecId);
                }
                reader.seek(bgElemEnd);
              } else if (bgId === ID_BLOCK_DURATION && blockTrackNum !== -1) {
                blockDurationTicks = await reader.readUint(bgSize, signal);
              } else {
                reader.seek(bgElemEnd);
              }
            }

            if (blockTrackNum !== -1 && blockText) {
              const startSec = Math.max(
                0,
                ((clusterTimecode + blockRelTime) * timecodeScaleNs) / 1e9
              );
              const durSec =
                blockDurationTicks !== null
                  ? (blockDurationTicks * timecodeScaleNs) / 1e9
                  : 3.5;
              const list = cuesByTrackNum.get(blockTrackNum)!;
              list.push({
                id: list.length + 1,
                start: startSec,
                end: startSec + Math.max(0.4, durSec),
                textEn: blockText,
              });
            }
            reader.seek(elemEnd);
          } else {
            reader.seek(elemEnd);
          }
        }
        reader.seek(childEnd);
      } else {
        reader.seek(childEnd);
      }
    }

    break; // Processed main Segment
  }

  onProgress?.(100, 'MKV 内嵌字幕读取完成');

  // Sort cues & prevent overlaps on SimpleBlock cues without BlockDuration
  const tracks: SubtitleTrack[] = rawTracks.map((rt) => {
    const isImage = IMAGE_SUB_CODECS.has(rt.codecId);
    const cues = (cuesByTrackNum.get(rt.trackNumber) || []).sort((a, b) => a.start - b.start);
    for (let i = 0; i < cues.length - 1; i++) {
      if (cues[i].end > cues[i + 1].start) {
        cues[i].end = Math.max(cues[i].start + 0.3, cues[i + 1].start - 0.02);
      }
    }
    const reindexed = cues.map((c, idx) => ({ ...c, id: idx + 1 }));

    const labelParts = [`内嵌轨 #${rt.trackNumber}`];
    if (rt.name) labelParts.push(rt.name);
    if (rt.lang && rt.lang !== 'und') labelParts.push(`[${rt.lang}]`);
    if (isImage) {
      labelParts.push(`(图片字幕 ${rt.codecId} - 暂不支持翻译)`);
    } else if (rt.codecId) {
      labelParts.push(`(${rt.codecId.replace('S_TEXT/', '')})`);
    }

    return {
      id: `mkv-track-${rt.trackNumber}`,
      name: labelParts.join(' '),
      lang: rt.lang || 'und',
      cues: reindexed,
      trackNumber: rt.trackNumber,
      codecId: rt.codecId,
      isEmbedded: true,
      isImageSubtitle: isImage,
    };
  });

  // Prioritize English text tracks first
  tracks.sort((a, b) => {
    if (a.isImageSubtitle !== b.isImageSubtitle) return a.isImageSubtitle ? 1 : -1;
    const aEn = isEnglishLang(a.lang, a.name);
    const bEn = isEnglishLang(b.lang, b.name);
    if (aEn !== bEn) return aEn ? -1 : 1;
    return (a.trackNumber || 0) - (b.trackNumber || 0);
  });

  const hasText = tracks.some((t) => !t.isImageSubtitle);
  const hasImageOnlySubtitles = tracks.length > 0 && !hasText;

  return { tracks, durationSec, hasImageOnlySubtitles };
}
