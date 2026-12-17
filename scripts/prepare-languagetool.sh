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

# risorse delle altre lingue (org/languagetool/*/<codice>)
LANGS=$(ls "$SRC/org/languagetool/resource" | grep -v '^it$' || true)
for kind in "$SRC"/org/languagetool/*/; do
  for l in $LANGS; do rm -rf "$kind$l"; done
done

# librerie delle altre lingue e dei test
cd "$SRC/libs"
for f in *-pos-dict.jar; do case "$f" in *ital*) ;; *) rm -f "$f";; esac; done
rm -f morfologik-ukrainian-lt.jar morfologik-crh-lt.jar lucene-gosen-ipadic.jar hanlp.jar languagetool-ga-dicts.jar \
      opennlp-*-models.jar junit.jar hamcrest-core.jar languagetool-core-tests.jar jwordsplitter.jar
cd - >/dev/null

# registra solo la lingua italiana
python3 - "$SRC" <<'PY'
import sys, pathlib
for p in pathlib.Path(sys.argv[1], 'META-INF').rglob('language-module.properties'):
    out = []
    for line in p.read_text().splitlines():
        if '=' in line and not line.lstrip().startswith('#'):
            k, v = line.split('=', 1)
            keep = [c for c in v.split(',') if 'Italian' in c]
            if not keep: continue
            line = k + '=' + ','.join(keep)
        out.append(line)
    p.write_text('\n'.join(out) + '\n')
    print(p.name, '->', out)
PY

rm -rf "$SRC"/testrules.* "$SRC"/CHANGES.* "$SRC"/languagetool-commandline.jar
mkdir -p "$(dirname "$OUT")" && rm -rf "$OUT" && mv "$SRC" "$OUT"
rm -rf "$TMP"
du -sh "$OUT"
