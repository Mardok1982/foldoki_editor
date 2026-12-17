#!/usr/bin/env bash
# Scarica LanguageTool e tiene solo ciò che serve per l'italiano.
# Uso: scripts/prepare-languagetool.sh [cartella di destinazione]   (predefinita: vendor/languagetool)
set -euo pipefail
OUT="${1:-vendor/languagetool}"
TMP="$(mktemp -d)"
curl -sSL -o "$TMP/lt.zip" https://languagetool.org/download/LanguageTool-stable.zip
unzip -q "$TMP/lt.zip" -d "$TMP"
SRC="$(ls -d "$TMP"/LanguageTool-*/ | head -1)"
echo "LanguageTool: $(basename "$SRC")"

# risorse delle altre lingue (org/languagetool/*/<codice>): restano solo i piccoli elenchi
# di parole comuni che LanguageTool usa all'avvio per riconoscere la lingua
LANGS=$(ls "$SRC/org/languagetool/resource" | grep -v '^it$' || true)
for kind in "$SRC"/org/languagetool/*/; do
  for l in $LANGS; do
    [ -d "$kind$l" ] || continue
    if [ "$(basename "$kind")" = "resource" ]; then
      find "$kind$l" -type f ! -name 'common_words.txt' -delete
    else
      rm -rf "$kind$l"
    fi
  done
done

# librerie delle altre lingue e dei test
cd "$SRC/libs"
for f in *-pos-dict.jar; do case "$f" in *ital*) ;; *) rm -f "$f";; esac; done
rm -f morfologik-ukrainian-lt.jar morfologik-crh-lt.jar lucene-gosen-ipadic.jar hanlp.jar languagetool-ga-dicts.jar \
      opennlp-*-models.jar junit.jar hamcrest-core.jar languagetool-core-tests.jar jwordsplitter.jar
cd - >/dev/null

rm -rf "$SRC"/testrules.* "$SRC"/CHANGES.* "$SRC"/languagetool-commandline.jar
mkdir -p "$(dirname "$OUT")" && rm -rf "$OUT" && mv "$SRC" "$OUT"
rm -rf "$TMP"
du -sh "$OUT"
