// Invio delle bozze a Foldoki Editor sul computer, sulla stessa rete Wi-Fi.
async function withTimeout(promise, ms) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), ms); })]).finally(() => clearTimeout(t));
}

export function parsePairing(data) {
  try {
    const p = JSON.parse(data);
    if (p.app !== 'foldoki' || !p.token || !Array.isArray(p.hosts) || !p.port) return null;
    return { name: p.name || 'Computer', hosts: p.hosts, port: p.port, token: p.token };
  } catch { return null; }
}

async function call(pairing, pathName, init = {}) {
  let lastErr;
  for (const host of pairing.hosts) {
    try {
      const res = await withTimeout(fetch(`http://${host}:${pairing.port}${pathName}`, {
        ...init, headers: { ...(init.headers || {}), authorization: 'Bearer ' + pairing.token, 'content-type': 'application/json' },
      }), 5000);
      const body = await res.json().catch(() => ({}));
      if (res.status === 401) throw Object.assign(new Error(body.error || 'Chiave non valida: abbina di nuovo il telefono'), { fatal: true });
      if (!res.ok) throw new Error(body.error || `Errore ${res.status}`);
      return body;
    } catch (e) {
      if (e.fatal) throw e;
      lastErr = e;
    }
  }
  throw new Error(`Non trovo ${pairing.name}. Telefono e computer sono sulla stessa rete Wi-Fi, e Foldoki Editor è aperto?` + (lastErr ? '' : ''));
}

export const ping = (pairing) => call(pairing, '/foldoki/ping');
export const sendDraft = (pairing, draft, device) => call(pairing, '/foldoki/bozze', {
  method: 'POST', body: JSON.stringify({ id: draft.id, device: device || 'Telefono', doc: { ...draft.doc, title: draft.title } }),
});
