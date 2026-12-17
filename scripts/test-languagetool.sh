#!/usr/bin/env bash
# Avvia LanguageTool (con il java indicato) e controlla che corregga una frase italiana.
set -euo pipefail
JAVA="$1"; LT="$2"
"$JAVA" -Xmx512m -cp "$LT/languagetool-server.jar" org.languagetool.server.HTTPServer --port 8099 --allow-origin > /tmp/lt.log 2>&1 &
PID=$!
for i in $(seq 1 60); do curl -s localhost:8099/v2/languages >/dev/null && break; sleep 1; done
R=$(curl -s --max-time 60 --data-urlencode "text=Perchè questo esempio contiene un errrore e qualche altro sbaglio, no?" -d language=it localhost:8099/v2/check || true)
if [ -z "$R" ]; then echo "Il server non risponde. Log:"; tail -60 /tmp/lt.log; exit 1; fi
kill $PID || true
echo "$R" | python3 -c "import json,sys; m=json.load(sys.stdin)['matches']; print(len(m),'segnalazioni:'); [print(' -',x['message'],'->',[r['value'] for r in x['replacements'][:3]]) for x in m]; sys.exit(0 if m else 1)"
if grep -qi "exception" /tmp/lt.log; then echo "Eccezioni nel log:"; grep -i -m5 -A3 exception /tmp/lt.log; fi
