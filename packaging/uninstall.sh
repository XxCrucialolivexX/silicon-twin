#!/bin/sh
# Desinstala Silicon Twin.
# Uso:  sudo ./uninstall.sh
set -eu

APP_DIR=/opt/silicon-twin
APP_FILE=$APP_DIR/Silicon-Twin.AppImage

if [ "$(id -u)" != "0" ]; then
  echo "Ejecútalo con sudo:  sudo $0" >&2
  exit 1
fi

# Quita primero el servicio y los ficheros de sistema (lo hace la propia app)
if [ -f "$APP_FILE" ]; then
  APPIMAGE_EXTRACT_AND_RUN=1 "$APP_FILE" --uninstall || true
fi

rm -f /usr/local/bin/silicon-twin
rm -f /usr/share/applications/silicon-twin.desktop
rm -f /usr/share/icons/hicolor/128x128/apps/silicon-twin.png
rm -rf "$APP_DIR"

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database /usr/share/applications || true
fi

echo "[ok] Silicon Twin desinstalada."
echo "     El módulo ryzen_smu no se desinstala, porque puede usarlo otro programa."
echo "     Para quitarlo:  sudo dkms remove ryzen_smu/<versión> --all"
