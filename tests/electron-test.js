// Prova automatica dell'interfaccia: EV_TEST=1 npx electron .  (usata solo in sviluppo)
const fs = require('node:fs');
module.exports = (win, mods) => {
  const log = (...a) => console.log('[test]', ...a);
  win.webContents.on('console-message', (e) => { if (['warning', 'error'].includes(e.level)) log('console', e.message); });
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    try {
      for (let i = 0; i < 40 && !(await js('!!window.__ev')); i++) await new Promise((r) => setTimeout(r, 250));
      await js(`window.api.setSettings({ ...window.__ev.settings(), sbn: { method: 'z3950', host: '127.0.0.1', port: ${process.env.SBN_TEST_PORT || 9999}, database: 'Default', syntax: 'MARC21', max: 5 } }).then(s => { location.reload(); })`).catch(() => {});
      for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 250));
      for (let i = 0; i < 40 && !(await js('!!window.__ev')); i++) await new Promise((r) => setTimeout(r, 250));
      const said = [
        'Titolo: Capitolo primo.',
        'Come osserva Calvino nelle',
        'Corsivo Lezioni americane.',
        ', la leggerezza è "una reazione al peso di vivere".',
        'Nota: Il passo è nella prima lezione.',
        'A capo.',
        'Perchè la leggerezza si associa alla precisione e alla determinazione.',
        'Questa frase va cancellata.',
        "Cancella l'ultima frase.",
        'Sostituisci precisione con esattezza.',
        'Cerca in SBN autore Calvino titolo lezioni.',
      ];
      const filler = 'Nella vita, scriveva, ci sono cose che non si possono dire se non con leggerezza, perché il peso delle parole rischia di schiacciare ciò che esse vorrebbero sollevare; e tuttavia la leggerezza non è superficialità, ma planare sulle cose dall\'alto, non avere macigni sul cuore.';
      for (let k = 0; k < 9; k++) {
        said.push('A capo.', filler + ' ' + filler);
        if (k % 2 === 0) said.push('Nota: Si veda anche la lezione sulla rapidità, dove il tema ritorna con altre immagini e altri esempi tratti dalla tradizione.');
        if (k === 4) said.push('A capo.', 'Sottotitolo: La rapidità.');
      }
      for (const s of said) { await js(`window.__ev.handleSpeech(${JSON.stringify(s)}, {})`); await new Promise((r) => setTimeout(r, 300)); }
      await new Promise((r) => setTimeout(r, 1500));
      await js(`window.__ev.handleSpeech('Inserisci il primo pagina 45.', {})`);
      await new Promise((r) => setTimeout(r, 300));
      await js(`window.__ev.handleSpeech('Inserisci il primo pagina 46.', {})`);
      await new Promise((r) => setTimeout(r, 800));
      log('HTML', await js('document.getElementById("editor").innerHTML'));
      const doc = await js('window.__ev.editor.toDoc()');
      log(JSON.stringify(doc, null, 1));
      const clean = mods.typo.cleanDocument(doc, {});
      log(mods.icml.toPlainText(clean));
      fs.writeFileSync('/tmp/ev-test.icml', mods.icml.toIcml(clean));
      await js(`document.getElementById('paperWrap').scrollTop = 0`);
      await new Promise((r) => setTimeout(r, 300));
      fs.writeFileSync('/tmp/ev-screen.png', (await win.webContents.capturePage()).toPNG());
      await js(`window.__ev.handleSpeech('Mostra le pagine.', {})`);
      await new Promise((r) => setTimeout(r, 800));
      log('pagine:', await js(`document.getElementById('pageInfo').textContent`));
      await js(`document.getElementById('paperWrap').scrollTop = document.querySelectorAll('.bpage')[1].offsetTop - 20`);
      await new Promise((r) => setTimeout(r, 300));
      fs.writeFileSync('/tmp/ev-pages.png', (await win.webContents.capturePage()).toPNG());
      log('screenshot salvato');
    } catch (e) { log('ERRORE', e.message); }
    setTimeout(() => require('electron').app.exit(0), 500);
  });
};
