# Foldoki Editor (Editor Vocale)

Programma per **Mac e Windows** per scrivere e correggere testi di libri **con la voce**,
con note, citazioni dal catalogo **OPAC SBN** e passaggio diretto a **InDesign**.

Tutto è **gratuito e gira sul computer**: nessun abbonamento, nessuna chiave API.
L'unica connessione esterna è quella al catalogo SBN (e il primo download del modello di dettatura).

| Funzione | Come funziona | Costo |
|---|---|---|
| Dettatura | Whisper in locale (transformers.js) | gratis |
| Comandi vocali | regole fisse in italiano (vedi scheda *Comandi*) | gratis |
| Rilettura con 3 voci | voci italiane del sistema operativo | gratis |
| Correzione | LanguageTool in locale | gratis |
| Citazioni | OPAC SBN via Z39.50 (opac.sbn.it, database `nopac`) | gratis |
| InDesign | file ICML con note native + pannello UXP | gratis |

## Interfaccia

Interfaccia scura in stile InDesign. Il testo si scrive su una **pagina verticale** del formato del libro
(14×21, 15×23, 17×24 o A5) con le **note a piè di pagina** sotto il testo.
Il pulsante **Pagine** (o «Mostra le pagine», Cmd+2) mostra l'anteprima impaginata: il testo scorre su più pagine
e ogni nota sta in fondo alla pagina in cui cade il richiamo, già con la tipografia finale, come in InDesign.

## Avvio

Serve [Node.js](https://nodejs.org) 20 o successivo.

```bash
npm install
npm start
```

Alla **prima dettatura** il programma scarica il modello Whisper (circa 250 MB con il modello consigliato).
Dopo resta in cache e la dettatura funziona anche senza internet.

### Creare l'installabile

```bash
npm run dist:mac   # .dmg per Mac
npm run dist:win   # installer per Windows
```

## Correzione con LanguageTool (locale)

L'installabile per Mac **contiene già** LanguageTool (solo la parte italiana) e una versione ridotta di Java:
non c'è niente da installare. Il correttore parte da solo in sottofondo all'apertura del programma e si chiude con lui.
Il testo non esce dal computer.

Per lo sviluppo (`npm start`) si prepara una copia locale con:

```bash
scripts/prepare-languagetool.sh     # LanguageTool solo italiano in vendor/languagetool
scripts/prepare-jre-mac.sh          # Java ridotto in vendor/jre-arm64 e vendor/jre-x64 (su Mac)
```

In alternativa va bene anche LanguageTool installato con Homebrew (`brew install languagetool`).

Oltre a LanguageTool, Foldoki Editor applica **regole proprie** (`src/shared/italian-rules.mjs`) per gli errori
che la versione gratuita di LanguageTool spesso non vede: o/ho, a/ha, ai/hai, anno/hanno, e/è, c'è, po', qual è,
un altro, sé stesso. Sono collaudate su frasi giuste e sbagliate (`tests/test-italian-rules.mjs`).
Nessun correttore automatico è infallibile: resta necessaria la rilettura.

## Voci di rilettura

Il programma usa le voci italiane installate nel sistema. Per averne di più:
- **Mac:** Impostazioni di Sistema › Accessibilità › Contenuti letti › Voce di sistema › Gestisci voci, poi scegli le voci italiane (le versioni "Avanzata" o "Premium" sono le più naturali).
- **Windows:** Impostazioni › Ora e lingua › Voce › Aggiungi voci › Italiano.

Poi in *Impostazioni › Voci di rilettura* assegni le voci agli slot 1, 2 e 3.

## Pannello per InDesign

Il pannello si trova in `indesign-panel/`.

1. Installa **UXP Developer Tool** da Creative Cloud.
2. *Add Plugin* › scegli `indesign-panel/manifest.json` › *Load*.
3. In InDesign apri il pannello dal menu **Plug-in › Editor Vocale**.

Con Foldoki Editor aperto, il pannello mostra «Collegato». Metti il cursore in una cornice di testo e premi
**Importa nel punto selezionato**: paragrafi, stili, corsivi e **note a piè di pagina native** vengono creati direttamente,
in un'unica operazione annullabile. **Invia la selezione all'editor** fa il percorso inverso.

In alternativa, senza pannello: **Esporta ICML** e in InDesign *File › Inserisci*.

Gli stili usati (Corpo, Titolo 1, Titolo 2, Citazione, Note, Corsivo) si rinominano in *Impostazioni › Stili di InDesign*
perché corrispondano a quelli del modello dell'editore. Se uno stile non esiste, il pannello lo crea.

## Catalogo SBN

La ricerca usa il protocollo Z39.50 pubblico di OPAC SBN (host `opac.sbn.it`, porta 2100 o 3950, database `nopac`, record UNIMARC).
Ogni nota creata da una ricerca conserva il codice **BID** del record.

Prova rapida dal terminale:

```bash
npm run test:sbn-live -- calvino lezioni americane
```

Quando l'editore otterrà le API di ICCU basterà aggiungere un nuovo connettore in `src/sbn/`.

### Norme per le citazioni

In *Impostazioni › Norme per le citazioni* si imposta il modello, ad esempio:

```
{autori}, *{titolo}*, {curatela}, {luogo}, {editore}, {anno}
```

Le parti tra asterischi vanno in corsivo; i campi vuoti si eliminano da soli con la loro virgola.
Le citazioni ripetute diventano «Ibid.» (o «Ivi») se la nota precedente cita la stessa opera,
oppure la forma breve «Calvino, *Lezioni americane* cit.» se l'opera è già citata prima.

## App per telefono (cartella `mobile/`)

**Foldoki** per Android e iPhone: detti quando sei in giro, correggi a voce con gli stessi comandi del computer,
cerchi su SBN e inserisci le citazioni in nota. Arrivato al computer, **Invia** passa la bozza a Foldoki Editor
sulla stessa rete Wi-Fi (scheda **Telefono**: la prima volta si inquadra il codice QR). In alternativa si condivide il file `.evoc`.

- **Testo da PDF o foto**: i PDF digitali si leggono così come sono (PDF.js, incluso nell'app); PDF scansionati e foto di pagine passano dal riconoscimento del testo del telefono (ML Kit su Android, Vision su iPhone, in italiano). Si può segnare il numero di pagina e inserire il testo nella bozza o in una bozza nuova.
- Dettatura e voci: quelle del telefono (gratuite; il riconoscimento avviene sul telefono quando il sistema lo permette).
- Comandi vocali, regole di correzione, citazioni e modello del documento sono **lo stesso codice** del computer (`src/shared/`).
- Android: l'APK si costruisce con il workflow «App Android» e si trova nella pagina Release.
- iPhone: si costruisce dallo stesso progetto (Expo) con l'account sviluppatore Apple.

Sviluppo: `cd mobile && npm install && npx expo run:android` (o `run:ios` su Mac con Xcode).

## Struttura

```
main.js                 processo principale: finestre, SBN, LanguageTool, file, WebSocket per InDesign
preload.js              ponte sicuro tra interfaccia e processo principale
renderer/               interfaccia: editor, dettatura, comandi vocali, voci
src/sbn/                client Z39.50, lettura UNIMARC/MARC21
src/shared/             codice comune computer/telefono: comandi vocali, regole, citazioni, SBN, tipografia, ICML
mobile/                 app per telefono (Expo / React Native)
indesign-panel/         pannello UXP per InDesign
tests/                  test automatici
```

## Test

```bash
npm test                                  # tipografia, ICML, citazioni
SBN_TEST_PORT=9999 node tests/test-sbn.mjs   # client Z39.50 contro un server di prova (yaz-ztest)
node tests/test-commands.mjs              # interpretazione dei comandi vocali
```

## Licenze dei componenti

Electron (MIT), transformers.js (Apache 2.0), modelli Whisper (MIT), ws (MIT), LanguageTool (LGPL 2.1, licenza inclusa nella sua cartella), Java Eclipse Temurin (GPLv2 con Classpath Exception).
Tutti permettono l'uso commerciale. Le voci sono quelle già incluse nel sistema operativo.
