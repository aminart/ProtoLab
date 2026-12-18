#!/bin/bash
# Fabrique ProtoLab.app (Mac) à partir du build PyInstaller (dist/ProtoLab/, voir ProtoLab.spec).
#
#   pyinstaller --noconfirm ProtoLab.spec && scripts/build_mac_app.sh
#
# Comme l'exe sous Windows, ProtoLab s'ouvre dans une fenêtre du Terminal : la garder ouverte pendant
# l'utilisation, la fermer pour arrêter ProtoLab. Le navigateur s'ouvre sur l'application.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="$(tr -d '[:space:]' < VERSION)"
APP="dist/ProtoLab.app"
[ -x dist/ProtoLab/ProtoLab ] || { echo "dist/ProtoLab/ProtoLab introuvable : lancer d'abord pyinstaller ProtoLab.spec"; exit 1; }

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp -R dist/ProtoLab "$APP/Contents/Resources/ProtoLab"
cp icone/protolab.icns "$APP/Contents/Resources/ProtoLab.icns"

# Le programme de l'app ouvre le serveur dans le Terminal (une fenêtre à garder ouverte).
cat > "$APP/Contents/MacOS/ProtoLab" <<'SH'
#!/bin/bash
SERVER="$(cd "$(dirname "$0")/../Resources/ProtoLab" && pwd)/ProtoLab"
exec open -a Terminal "$SERVER"
SH
chmod +x "$APP/Contents/MacOS/ProtoLab"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>ProtoLab</string>
  <key>CFBundleDisplayName</key><string>ProtoLab</string>
  <key>CFBundleIdentifier</key><string>fr.aminart.protolab</string>
  <key>CFBundleExecutable</key><string>ProtoLab</string>
  <key>CFBundleIconFile</key><string>ProtoLab</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundleVersion</key><string>${VERSION}</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

# Signature « ad hoc » (sans compte développeur Apple) : obligatoire pour lancer un programme sur un Mac Apple.
codesign --force --deep --sign - "$APP"
echo "$APP prêt (ProtoLab $VERSION)"
