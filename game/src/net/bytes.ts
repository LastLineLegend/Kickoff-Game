// Small binary writer and reader, and text-safe packing of bytes (a room or link message is JSON, so bytes travel as base64).
// One shared buffer each way: nothing is allocated per message except the final string.

export class Writer {
  buf: Uint8Array;
  view: DataView;
  n = 0;
  constructor(size = 8192) {
    this.buf = new Uint8Array(size);
    this.view = new DataView(this.buf.buffer);
  }
  reset(): this { this.n = 0; return this; }
  u8(v: number): void { this.buf[this.n++] = v; }
  i8(v: number): void { this.view.setInt8(this.n++, v); }
  u16(v: number): void { this.view.setUint16(this.n, v, true); this.n += 2; }
  i16(v: number): void { this.view.setInt16(this.n, v, true); this.n += 2; }
  u32(v: number): void { this.view.setUint32(this.n, v, true); this.n += 4; }
  f32(v: number): void { this.view.setFloat32(this.n, v, true); this.n += 4; }
  f64(v: number): void { this.view.setFloat64(this.n, v, true); this.n += 8; }
  bytes(): Uint8Array { return this.buf.subarray(0, this.n); }
  text(): string { return toBase64(this.buf, this.n); }
}

export class Reader {
  buf: Uint8Array;
  view: DataView;
  n = 0;
  end = 0;
  constructor(size = 8192) {
    this.buf = new Uint8Array(size);
    this.view = new DataView(this.buf.buffer);
  }
  // point at bytes written by a Writer (shares its memory)
  from(w: Writer): this {
    this.buf = w.buf; this.view = w.view; this.n = 0; this.end = w.n;
    return this;
  }
  // decode a message's text into this reader's own buffer; false when it is not well formed
  fromText(s: string): boolean {
    const need = (s.length * 3) >> 2;
    if (need > this.buf.length) {
      if (need > 65536) return false;
      this.buf = new Uint8Array(need + 1024);
      this.view = new DataView(this.buf.buffer);
    }
    const len = fromBase64(s, this.buf);
    this.n = 0;
    this.end = len < 0 ? 0 : len;
    return len >= 0;
  }
  get left(): number { return this.end - this.n; }
  u8(): number { return this.buf[this.n++]; }
  i8(): number { return this.view.getInt8(this.n++); }
  u16(): number { const v = this.view.getUint16(this.n, true); this.n += 2; return v; }
  i16(): number { const v = this.view.getInt16(this.n, true); this.n += 2; return v; }
  u32(): number { const v = this.view.getUint32(this.n, true); this.n += 4; return v; }
  f32(): number { const v = this.view.getFloat32(this.n, true); this.n += 4; return v; }
  f64(): number { const v = this.view.getFloat64(this.n, true); this.n += 8; return v; }
}

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const CODE = new Uint8Array(64);
const BACK = new Int16Array(128).fill(-1);
for (let i = 0; i < 64; i++) {
  CODE[i] = ABC.charCodeAt(i);
  BACK[ABC.charCodeAt(i)] = i;
}
let chars = new Uint8Array(4096);
const decoder = new TextDecoder('latin1');

export function toBase64(b: Uint8Array, len: number): string {
  const outLen = Math.ceil(len / 3) * 4;
  if (chars.length < outLen) chars = new Uint8Array(outLen + 1024);
  let o = 0;
  let i = 0;
  for (; i + 2 < len; i += 3) {
    const x = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
    chars[o++] = CODE[x >> 18]; chars[o++] = CODE[(x >> 12) & 63]; chars[o++] = CODE[(x >> 6) & 63]; chars[o++] = CODE[x & 63];
  }
  if (i < len) {
    const two = i + 1 < len;
    const x = (b[i] << 16) | (two ? b[i + 1] << 8 : 0);
    chars[o++] = CODE[x >> 18]; chars[o++] = CODE[(x >> 12) & 63];
    chars[o++] = two ? CODE[(x >> 6) & 63] : 61;
    chars[o++] = 61;
  }
  return decoder.decode(chars.subarray(0, o));
}

// Returns the number of bytes written, or -1 if the text is not base64.
export function fromBase64(s: string, out: Uint8Array): number {
  let len = s.length;
  if (len % 4 !== 0) return -1;
  while (len > 0 && s.charCodeAt(len - 1) === 61) len--;
  let o = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < len; i++) {
    const c = s.charCodeAt(i);
    const v = c < 128 ? BACK[c] : -1;
    if (v < 0) return -1;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 255;
    }
  }
  return o;
}
