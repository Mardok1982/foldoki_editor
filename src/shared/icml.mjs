// Esportazione in ICML (formato InCopy): si importa in InDesign con File > Inserisci.
// Mantiene stili di paragrafo, corsivo (stile di carattere "Corsivo") e note a piè di pagina native.

const esc = (s) => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // caratteri di controllo non ammessi in XML
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

const NO_CHAR = 'CharacterStyle/$ID/[No character style]';
const charStyle = (italic, italicStyle) => italic ? `CharacterStyle/${italicStyle}` : NO_CHAR;

export const DEFAULT_STYLES = {
  noteParagraph: 'Note',
  italic: 'Corsivo',
};

function runsXml(runs, styles) {
  let xml = '';
  for (const r of runs) {
    if (r.note) {
      xml += `<CharacterStyleRange AppliedCharacterStyle="${NO_CHAR}"><Footnote>`
        + `<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/${esc(styles.noteParagraph)}">`
        + `<CharacterStyleRange AppliedCharacterStyle="${NO_CHAR}"><Content><?ACE 4?></Content></CharacterStyleRange>`
        + runsXml(r.note.runs.map((x, i) => i === 0 && !x.note ? { ...x, text: ' ' + x.text.replace(/^\s+/, '') } : x), styles)
        + `</ParagraphStyleRange></Footnote></CharacterStyleRange>`;
    } else if (r.text) {
      xml += `<CharacterStyleRange AppliedCharacterStyle="${charStyle(r.italic, esc(styles.italic))}">`
        + `<Content>${esc(r.text)}</Content></CharacterStyleRange>`;
    }
  }
  return xml;
}

export function toIcml(doc, styles = DEFAULT_STYLES) {
  const st = { ...DEFAULT_STYLES, ...styles };
  const paraStyles = new Set(doc.paragraphs.map((p) => p.style || 'Corpo'));
  paraStyles.add(st.noteParagraph);

  let story = '';
  doc.paragraphs.forEach((p, i) => {
    story += `<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/${esc(p.style || 'Corpo')}">`;
    story += runsXml(p.runs, st);
    if (i < doc.paragraphs.length - 1) story += `<CharacterStyleRange AppliedCharacterStyle="${NO_CHAR}"><Br/></CharacterStyleRange>`;
    story += `</ParagraphStyleRange>\n`;
  });

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<?aid style="50" type="snippet" readerVersion="6.0" featureSet="513" product="8.0(370)" ?>
<?aid SnippetType="InCopyInterchange"?>
<Document DOMVersion="8.0" Self="d">
<RootCharacterStyleGroup Self="rcsg">
<CharacterStyle Self="${NO_CHAR}" Name="$ID/[No character style]"/>
<CharacterStyle Self="CharacterStyle/${esc(st.italic)}" Name="${esc(st.italic)}" FontStyle="Italic"/>
</RootCharacterStyleGroup>
<RootParagraphStyleGroup Self="rpsg">
<ParagraphStyle Self="ParagraphStyle/$ID/NormalParagraphStyle" Name="$ID/NormalParagraphStyle"/>
${[...paraStyles].map((n) => `<ParagraphStyle Self="ParagraphStyle/${esc(n)}" Name="${esc(n)}"/>`).join('\n')}
</RootParagraphStyleGroup>
<Story Self="ev_story" AppliedTOCStyle="n" TrackChanges="false" StoryTitle="${esc(doc.title || 'Testo')}" AppliedNamedGrid="n">
<StoryPreference OpticalMarginAlignment="false" OpticalMarginSize="12" FrameType="TextFrameType" StoryOrientation="Horizontal" StoryDirection="LeftToRightDirection"/>
${story}</Story>
</Document>
`;
}

// Testo semplice (es. per anteprima o copia/incolla): note in fondo, numerate
export function toPlainText(doc) {
  const notes = [];
  const runText = (runs) => runs.map((r) => {
    if (r.note) { notes.push(runText(r.note.runs)); return `[${notes.length}]`; }
    return r.text;
  }).join('');
  const body = doc.paragraphs.map((p) => runText(p.runs)).join('\n\n');
  return notes.length ? body + '\n\n— Note —\n' + notes.map((n, i) => `${i + 1}. ${n}`).join('\n') : body;
}
