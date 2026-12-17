// Funzioni di testo comuni (computer e telefono).

// SBN raccomanda di non usare caratteri diacritici nelle ricerche
export function stripDiacritics(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ');
}
