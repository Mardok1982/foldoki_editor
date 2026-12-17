#!/usr/bin/env bash
# Crea un Java ridotto (solo i moduli usati da LanguageTool) per Mac Apple Silicon e Intel.
# Uso su un Mac Apple Silicon: scripts/prepare-jre-mac.sh   -> vendor/jre-arm64, vendor/jre-x64
set -euo pipefail
MODULES=java.base,java.compiler,java.desktop,java.instrument,java.naming,java.scripting,java.sql,jdk.attach,jdk.httpserver,jdk.jdi,jdk.management,jdk.unsupported,jdk.zipfs
TMP="$(mktemp -d)"
for a in aarch64 x64; do
  mkdir -p "$TMP/$a"
  curl -sSL "https://api.adoptium.net/v3/binary/latest/21/ga/mac/$a/jdk/hotspot/normal/eclipse" | tar -xz -C "$TMP/$a"
done
HOST="$(ls -d "$TMP"/aarch64/*/Contents/Home)"
for a in aarch64 x64; do
  JDK="$(ls -d "$TMP"/$a/*/Contents/Home)"
  OUT="vendor/jre-$([ $a = aarch64 ] && echo arm64 || echo x64)"
  rm -rf "$OUT"
  "$HOST/bin/jlink" --module-path "$JDK/jmods" --add-modules "$MODULES" \
    --strip-debug --no-header-files --no-man-pages --compress=zip-6 --output "$OUT"
  du -sh "$OUT"
done
rm -rf "$TMP"
