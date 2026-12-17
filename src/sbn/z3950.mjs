// Client Z39.50 minimale (Init, Search, Present) in JavaScript puro.
// Pensato per OPAC SBN: host opac.sbn.it, porte 2100/3950, database "nopac".

import net from 'node:net';
import {
  CLS, tlv, ctxPrim, ctxCons, seq, intBytes, strBytes, oidBytes, decodeOid,
  bitString, tlvLength, decode, readInt, find, walk,
} from './ber.mjs';

export const OID = {
  BIB1: '1.2.840.10003.3.1',
  UNIMARC: '1.2.840.10003.5.1',
  MARC21: '1.2.840.10003.5.10',
  SUTRS: '1.2.840.10003.5.101',
};

// Attributi "Use" BIB-1 più comuni
export const USE = {
  qualsiasi: 1016,
  titolo: 4,
  autore: 1003,
  soggetto: 21,
  isbn: 7,
  editore: 1018,
  anno: 31,
};

const PDU = { INIT_REQ: 20, INIT_RES: 21, SEARCH_REQ: 22, SEARCH_RES: 23, PRESENT_REQ: 24, PRESENT_RES: 25, CLOSE: 48 };

// SBN raccomanda di non usare caratteri diacritici nelle ricerche
export function stripDiacritics(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ');
}

function attrTerm(use, term) {
  const attrElem = seq([ctxPrim(120, intBytes(1)), ctxPrim(121, intBytes(use))]);
  const attrList = ctxCons(44, [attrElem]);
  return ctxCons(0, [ctxCons(102, [attrList, ctxPrim(45, strBytes(term))])]);
}

function andNode(a, b) {
  return ctxCons(1, [a, b, ctxCons(46, [ctxPrim(0, Buffer.alloc(0))])]);
}

// criteria: { autore: 'calvino', titolo: 'lezioni americane' } oppure { qualsiasi: '...' }
export function buildRpn(criteria) {
  const terms = [];
  for (const [field, value] of Object.entries(criteria)) {
    if (!value) continue;
    const use = USE[field] ?? USE.qualsiasi;
    const words = stripDiacritics(String(value)).toLowerCase()
      .split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0);
    for (const w of words) terms.push(attrTerm(use, w));
  }
  if (!terms.length) throw new Error('Ricerca vuota');
  return terms.reduce((acc, t) => (acc ? andNode(acc, t) : t), null);
}

export class Z3950Client {
  constructor({ host = 'opac.sbn.it', port = 2100, database = 'nopac', syntax = 'UNIMARC', timeout = 20000 } = {}) {
    Object.assign(this, { host, port, database, syntax, timeout });
    this.buffer = Buffer.alloc(0);
    this.pending = null;
  }

  get syntaxOid() { return OID[this.syntax] || OID.UNIMARC; }

  connect() {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: this.host, port: this.port });
      this.socket = sock;
      sock.setTimeout(this.timeout);
      sock.on('timeout', () => { sock.destroy(new Error('Timeout di connessione a SBN')); });
      sock.on('error', (e) => { if (this.pending) { this.pending.reject(e); this.pending = null; } else reject(e); });
      sock.on('data', (d) => this._onData(d));
      sock.on('connect', async () => {
        try { await this._init(); resolve(this); } catch (e) { reject(e); }
      });
    });
  }

  _onData(d) {
    this.buffer = Buffer.concat([this.buffer, d]);
    const len = tlvLength(this.buffer);
    if (len > 0 && this.pending) {
      const pdu = this.buffer.subarray(0, len);
      this.buffer = this.buffer.subarray(len);
      const [node] = decode(pdu);
      const p = this.pending;
      this.pending = null;
      p.resolve(node);
    }
  }

  _request(pdu) {
    return new Promise((resolve, reject) => {
      this.pending = { resolve, reject };
      this.socket.write(pdu);
    });
  }

  async _init() {
    const pdu = ctxCons(PDU.INIT_REQ, [
      ctxPrim(3, bitString([0, 1, 2], 3)),        // protocolVersion v1-v3
      ctxPrim(4, bitString([0, 1, 2], 16)),       // options: search, present, delSet
      ctxPrim(5, intBytes(1048576)),              // preferredMessageSize
      ctxPrim(6, intBytes(1048576)),              // exceptionalRecordSize
      ctxPrim(110, strBytes('EV')),
      ctxPrim(111, strBytes('Editor Vocale')),
      ctxPrim(112, strBytes('0.1')),
    ]);
    const res = await this._request(pdu);
    if (res.tag !== PDU.INIT_RES) throw new Error('Risposta Init inattesa');
    const result = find(res, CLS.CONTEXT, 12);
    if (!result || result.value[0] === 0) throw new Error('Il server Z39.50 ha rifiutato la connessione');
  }

  async search(criteria) {
    const pdu = ctxCons(PDU.SEARCH_REQ, [
      ctxPrim(13, intBytes(0)),
      ctxPrim(14, intBytes(1)),
      ctxPrim(15, intBytes(0)),
      ctxPrim(16, Buffer.from([0xff])),
      ctxPrim(17, strBytes('default')),
      ctxCons(18, [ctxPrim(105, strBytes(this.database))]),
      ctxPrim(104, oidBytes(this.syntaxOid)),
      ctxCons(21, [ctxCons(1, [tlv(CLS.UNIVERSAL, false, 6, oidBytes(OID.BIB1)), buildRpn(criteria)])]),
    ]);
    const res = await this._request(pdu);
    if (res.tag !== PDU.SEARCH_RES) throw new Error('Risposta Search inattesa');
    const diag = extractDiagnostic(res);
    const status = find(res, CLS.CONTEXT, 22);
    if (status && status.value[0] === 0) throw new Error(diag || 'Ricerca non riuscita');
    const count = find(res, CLS.CONTEXT, 23);
    return count ? readInt(count.value) : 0;
  }

  async present(start = 1, count = 10) {
    const pdu = ctxCons(PDU.PRESENT_REQ, [
      ctxPrim(31, strBytes('default')),
      ctxPrim(30, intBytes(start)),
      ctxPrim(29, intBytes(count)),
      ctxCons(19, [ctxPrim(0, strBytes('F'))]),
      ctxPrim(104, oidBytes(this.syntaxOid)),
    ]);
    const res = await this._request(pdu);
    if (res.tag !== PDU.PRESENT_RES) throw new Error('Risposta Present inattesa');
    const records = [];
    walk(res, (n) => {
      if (n.cls === CLS.UNIVERSAL && n.tag === 8 && n.children) {
        const oidNode = n.children.find((c) => c.cls === CLS.UNIVERSAL && c.tag === 6);
        const enc = n.children.find((c) => c.cls === CLS.CONTEXT && (c.tag === 1 || c.tag === 0));
        if (enc) records.push({ syntax: oidNode ? decodeOid(oidNode.value) : null, data: Buffer.from(enc.value) });
      }
    });
    if (!records.length) {
      const diag = extractDiagnostic(res);
      if (diag) throw new Error(diag);
    }
    return records;
  }

  close() {
    try { this.socket?.end(); } catch { /* ignore */ }
  }
}

function extractDiagnostic(node) {
  let msg = null;
  walk(node, (n) => {
    if (msg || !n.children) return;
    const oid = n.children.find((c) => c.cls === CLS.UNIVERSAL && c.tag === 6);
    const cond = n.children.find((c) => c.cls === CLS.UNIVERSAL && c.tag === 2);
    if (oid && cond && decodeOid(oid.value) === '1.2.840.10003.4.1') {
      const info = n.children.find((c) => c.cls === CLS.UNIVERSAL && (c.tag === 26 || c.tag === 27 || c.tag === 12));
      msg = `Diagnostica Z39.50 n. ${readInt(cond.value)}${info ? ': ' + info.value.toString('utf8') : ''}`;
    }
  });
  return msg;
}

// Ricerca completa: connette, cerca, scarica i primi `max` record, chiude.
export async function searchSbn(criteria, options = {}, max = 10) {
  const client = new Z3950Client(options);
  await client.connect();
  try {
    const total = await client.search(criteria);
    const records = total > 0 ? await client.present(1, Math.min(max, total)) : [];
    return { total, records };
  } finally {
    client.close();
  }
}
