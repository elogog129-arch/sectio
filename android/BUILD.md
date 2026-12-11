# SectioCAD Android APK

`SectioCAD-v1.1-offline.apk` (repo root) — **fully offline**: Three.js, Tailwind and fonts are inlined into the bundled HTML is a self-contained WebView wrapper around
`app/assets/www/index.html` — the same single-file app as `sectio-cad-viewer-offline.html` (no internet needed).

- Package: `com.sectio.app` (label "SectioCAD")
- minSdk 24 (Android 7.0+), targetSdk 34
- Signed with a generated debug key. Install: enable "Install unknown apps" for
  your browser/file manager, then open the APK. Requires internet at runtime
  (Three.js/Tailwind/fonts load from CDNs).

## Rebuilding
The wrapper needs only JDK 17 + Android build-tools 34 / platform 34 (no Gradle):

```sh
aapt2 compile --dir android/app/res -o res.zip
aapt2 link -o base.apk -I $SDK/platforms/android-34/android.jar \
  --manifest android/app/AndroidManifest.xml -A android/app/assets \
  --java gen res.zip --auto-add-overlay
javac -source 1.8 -target 1.8 -classpath $PLATFORM -d classes gen/com/sectio/app/R.java android/app/java/com/sectio/app/MainActivity.java
d8 --release --lib $PLATFORM --output dexout classes/com/sectio/app/*.class
cd dexout && zip /path/to/base.apk classes.dex && cd -
zipalign -f 4 base.apk aligned.apk
apksigner sign --ks <your.keystore> --out SectioCAD.apk aligned.apk
```
