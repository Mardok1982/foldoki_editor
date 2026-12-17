// Codifica/decodifica BER minimale per Z39.50 (ASN.1).
// Nessuna dipendenza esterna.

export const CLS = { UNIVERSAL: 0x00, APPLICATION: 0x40, CONTEXT: 0x80, PRIVATE: 0xc0 };

function encodeLength(len) {
  if (len < 0x80) return Buffer.from([len]);
  const bytes = [];
  while (len > 0) { bytes.unshift(len & 0xff); len >>= 8; }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function encodeTag(cls, constructed, tag) {
  const first = cls | (constructed ? 0x20 : 0);
  if (tag < 31) return Buffer.from([first | tag]);
  const out = [];
  let t = tag;
  out.unshift(t & 0x7f);
  t >>= 7;
  while (t > 0) { out.unshift((t & 0x7f) | 0x80); t >>= 7; }
  return Buffer.from([first | 0x1f, ...out]);
}

export function tlv(cls, constructed, tag, content) {
  const body = Buffer.isBuffer(content) ? content : Buffer.concat(content);
  return Buffer.concat([encodeTag(cls, constructed, tag), encodeLength(body.length), body]);
}

// Helpers per tipi comuni
export const ctxPrim = (tag, content) => tlv(CLS.CONTEXT, false, tag, content);
export const ctxCons = (tag, children) => tlv(CLS.CONTEXT, true, tag, children);
export const seq = (children) => tlv(CLS.UNIVERSAL, true, 16, children);

export function intBytes(n) {
  if (n === 0) return Buffer.from([0]);
  const bytes = [];
  let v = n;
  while (v > 0) { bytes.unshift(v & 0xff); v = Math.floor(v / 256); }
  if (bytes[0] & 0x80) bytes.unshift(0);
  return Buffer.from(bytes);
}

export const strBytes = (s) => Buffer.from(String(s), 'utf8');

export function oidBytes(oid) {
  const parts = oid.split('.').map(Number);
  const out = [40 * parts[0] + parts[1]];
  for (const p of parts.slice(2)) {
    const chunk = [];
    let v = p;
    chunk.unshift(v & 0x7f);
    v >>= 7;
    while (v > 0) { chunk.unshift((v & 0x7f) | 0x80); v >>= 7; }
    out.push(...chunk);
  }
  return Buffer.from(out);
}

export function decodeOid(buf) {
  const parts = [Math.floor(buf[0] / 40), buf[0] % 40];
  let v = 0;
  for (let i = 1; i < buf.length; i++) {
    v = (v << 7) | (buf[i] & 0x7f);
    if (!(buf[i] & 0x80)) { parts.push(v); v = 0; }
  }
  return parts.join('.');
}

export function bitString(bits, total) {
  const nBytes = Math.ceil(total / 8);
  const bytes = Buffer.alloc(nBytes);
  for (const b of bits) bytes[b >> 3] |= 0x80 >> (b & 7);
  return Buffer.concat([Buffer.from([nBytes * 8 - total]), bytes]);
}

// Legge l'intestazione di un TLV: { tag, cls, constructed, header, len (-1 = indefinita) } o null se incompleta
function header(buf, i) {
  const start = i;
  if (i >= buf.length) return null;
  const first = buf[i++];
  let tag = first & 0x1f;
  if (tag === 0x1f) {
    tag = 0;
    let b;
    do { if (i >= buf.length) return null; b = buf[i++]; tag = (tag << 7) | (b & 0x7f); } while (b & 0x80);
  }
  if (i >= buf.length) return null;
  let len = buf[i++];
  if (len === 0x80) len = -1;
  else if (len & 0x80) {
    const n = len & 0x7f;
    if (i + n > buf.length) return null;
    len = 0;
    for (let k = 0; k < n; k++) len = len * 256 + buf[i++];
  }
  return { cls: first & 0xc0, constructed: !!(first & 0x20), tag, header: i - start, len };
}

// Fine (esclusiva) del TLV che inizia in i, o -1 se il buffer è incompleto.
function tlvEnd(buf, i) {
  const h = header(buf, i);
  if (!h) return -1;
  let p = i + h.header;
  if (h.len >= 0) return p + h.len <= buf.length ? p + h.len : -1;
  // lunghezza indefinita: figli fino a 00 00
  while (true) {
    if (p + 1 >= buf.length) return -1;
    if (buf[p] === 0 && buf[p + 1] === 0) return p + 2;
    const e = tlvEnd(buf, p);
    if (e < 0) return -1;
    p = e;
  }
}

// Restituisce la lunghezza totale del primo TLV nel buffer, o -1 se incompleto.
export function tlvLength(buf, offset = 0) {
  const e = tlvEnd(buf, offset);
  return e < 0 ? -1 : e - offset;
}

// Decodifica in albero: { cls, constructed, tag, value (Buffer), children? }
export function decode(buf, offset = 0, end = buf.length) {
  const nodes = [];
  let i = offset;
  while (i < end) {
    if (buf[i] === 0 && buf[i + 1] === 0) break; // fine contenuto indefinito
    const h = header(buf, i);
    const bodyStart = i + h.header;
    const tEnd = tlvEnd(buf, i);
    const bodyEnd = h.len >= 0 ? bodyStart + h.len : tEnd - 2;
    const node = { cls: h.cls, constructed: h.constructed, tag: h.tag, value: buf.subarray(bodyStart, bodyEnd) };
    if (h.constructed) node.children = decode(buf, bodyStart, bodyEnd);
    // OCTET STRING costruita (a pezzi): ricompone il valore
    if (h.constructed && node.children.every((c) => !c.constructed && c.cls === 0 && c.tag === 4) && node.children.length) {
      node.value = Buffer.concat(node.children.map((c) => c.value));
    }
    nodes.push(node);
    i = tEnd;
  }
  return nodes;
}

export function readInt(value) {
  let n = 0;
  for (const b of value) n = n * 256 + b;
  if (value.length && value[0] & 0x80) n -= 2 ** (8 * value.length);
  return n;
}

export function find(node, cls, tag) {
  return (node.children || []).find((c) => c.cls === cls && c.tag === tag);
}

export function walk(node, fn) {
  fn(node);
  for (const c of node.children || []) walk(c, fn);
}
