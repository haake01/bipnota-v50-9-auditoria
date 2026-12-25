#!/usr/bin/env bash
# Pipeline manual oficial (Gradle daemon falha neste sandbox: ver build/gradle.log)
# aapt2 compile/link -> javac 17 -> d8 -> zipalign -> apksigner (debug.keystore existente)
set -euo pipefail
BASE="$(cd "$(dirname "$0")" && pwd)"
TC="$HOME/workspace/toolchains"
export JAVA_HOME="$TC/jdk17"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$TC/android-sdk/build-tools/34.0.0"
ANDROID_JAR="$TC/android-sdk/platforms/android-34/android.jar"
PROJ="$BASE/android/projeto"
OUT="$BASE/build/manual"
APK="$BASE/BipNota-v50.9-SC-debug.apk"
rm -rf "$OUT"; mkdir -p "$OUT/res-compiled" "$OUT/gen" "$OUT/classes" "$OUT/dex" "$OUT/test-classes"

echo "== aapt2 compile =="
"$BT/aapt2" compile --dir "$PROJ/app/src/main/res" -o "$OUT/res-compiled/res.zip"
echo "== aapt2 link (assets PWA + manifest) =="
"$BT/aapt2" link -o "$OUT/app-unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$PROJ/app/src/main/AndroidManifest.xml" \
  -A "$PROJ/app/src/main/assets" \
  --java "$OUT/gen" \
  --min-sdk-version 26 --target-sdk-version 34 \
  --version-code 59 --version-name v50.9-SC \
  "$OUT/res-compiled/res.zip"
echo "== javac =="
find "$PROJ/app/src/main/java" "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
cat "$OUT/sources.txt"
"$JAVA_HOME/bin/javac" -encoding UTF-8 -source 17 -target 17 \
  -cp "$ANDROID_JAR" -d "$OUT/classes" @"$OUT/sources.txt"
echo "== testes unitarios Java (classes puras) =="
"$JAVA_HOME/bin/javac" -encoding UTF-8 -cp "$OUT/classes" -d "$OUT/test-classes" \
  "$BASE/testes/TesteContratoAtlas.java"
"$JAVA_HOME/bin/java" -cp "$OUT/classes:$OUT/test-classes" TesteContratoAtlas
echo "== d8 =="
"$BT/d8" --lib "$ANDROID_JAR" --min-api 26 --output "$OUT/dex" \
  $(find "$OUT/classes" -name '*.class')
echo "== empacotar classes.dex =="
cp "$OUT/app-unsigned.apk" "$OUT/app-com-dex.apk"
(cd "$OUT/dex" && zip -q "$OUT/app-com-dex.apk" classes.dex)
echo "== zipalign =="
"$BT/zipalign" -f -p 4 "$OUT/app-com-dex.apk" "$OUT/app-aligned.apk"
echo "== apksigner (debug) =="
"$BT/apksigner" sign --ks "$TC/debug.keystore" --ks-pass pass:android \
  --key-pass pass:android --out "$APK" "$OUT/app-aligned.apk"
echo "== verificar =="
"$BT/apksigner" verify --verbose "$APK"
"$BT/aapt2" dump badging "$APK" > "$OUT/badging.txt"; sed -n '1,5p' "$OUT/badging.txt"
ls -l "$APK"
sha256sum "$APK"
echo "BUILD MANUAL OK: $APK"
