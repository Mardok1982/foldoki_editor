// Prova del modello usato dall'app per telefono: una sessione di dettatura completa
import { emptyDoc, applyCommand, notesOf, toEditable, fromEditable, plain, replaceRange } from '../src/shared/docmodel.mjs';
import { parseCommand } from '../src/shared/commands.mjs';
import assert from 'node:assert';

let doc = emptyDoc(), cur = { p: 0, note: null };
const say = (t) => { const r = applyCommand(doc, cur, parseCommand(t)); assert.ok(r, 'comando non gestito: ' + t); ({ doc, cur } = r); return r; };
const show = () => doc.paragraphs.map((p) => `[${p.style}] ` + toEditable(p.runs, notesOf(doc).filter((x) => doc.paragraphs.indexOf(p) > x.pi).length + 1)).join(' / ')
  + '  ||  note: ' + notesOf(doc).map((x) => `${x.n}) ${plain(x.note.runs)}`).join(' ');

say('Titolo: Capitolo primo.');
say('come osserva Calvino nelle');
say('Corsivo Lezioni americane.');
say(', la leggerezza conta.');
say('Nota: Prima lezione.');
say('Questa frase va tolta.');
say("Cancella l'ultima frase.");
say('A capo.');
say('Seconda parte del testo con un errorre.');
say('Apri nota.');
say('Si veda anche la rapidità.');
say('Chiudi nota.');
say('Sostituisci errorre con errore.');
console.log(show());
assert.equal(doc.paragraphs[0].style, 'h1');
assert.equal(toEditable(doc.paragraphs[1].runs), 'Come osserva Calvino nelle *Lezioni americane*, la leggerezza conta.[1]');
assert.equal(toEditable(doc.paragraphs[2].runs, 2), 'Seconda parte del testo con un errore.[2]');
assert.equal(plain(notesOf(doc)[1].note.runs), 'Si veda anche la rapidità.');

say('Sposta la nota 2.');           // già in fondo al paragrafo corrente: resta 2
say('Cancella la nota 1.');
assert.equal(notesOf(doc).length, 1);
console.log(show());

// modifica a mano: *corsivo* e [n] restano note e corsivi
const p = doc.paragraphs[2];
const edited = toEditable(p.runs, 1).replace('Seconda parte', 'La seconda parte');
p.runs = fromEditable(edited, { 1: notesOf(doc)[0].note });
assert.equal(toEditable(p.runs, 1), 'La seconda parte del testo con un errore.[1]');

// correzione su un tratto di testo
doc = replaceRange(doc, 2, 0, 2, 'Questa');
assert.ok(plain(doc.paragraphs[2].runs).startsWith('Questa seconda'));
console.log(show());
console.log('OK');
