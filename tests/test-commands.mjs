import { parseCommand, applySpokenPunctuation, isHallucination } from '../src/shared/commands.mjs';
const samples = [
  'A capo.', 'Nota: Vedi il capitolo precedente.', 'Cerca in SBN autore Calvino titolo Lezioni americane.',
  'Cerca nel catalogo Leopardi zibaldone', 'Inserisci il primo pagina 45.', 'Inserisci il terzo.',
  'Cita il secondo a pagina 12 e 13', 'Cancella l\'ultima frase.', 'Sostituisci Torino con Milano.',
  'Rileggi tutto.', 'Basta!', 'Voce due.', 'Correggi.', 'Titolo: Capitolo primo.', 'Corsivo Lezioni americane.',
  'Il punto è che la leggerezza conta.', 'Virgola.', 'Sottotitoli creati dalla comunità Amara.org',
];
for (const s of samples) console.log(s.padEnd(55), JSON.stringify(isHallucination(s) ? 'SCARTATA' : parseCommand(s)));
console.log(applySpokenPunctuation('ciao virgola come stai punto interrogativo'));
