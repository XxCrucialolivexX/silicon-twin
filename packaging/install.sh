#!/bin/sh
# Instala Silicon Twin como una aplicación del sistema.
# Uso:  sudo ./install.sh [ruta/al/Silicon-Twin.AppImage] [ruta/al/icono.png]
set -eu

APP_DIR=/opt/silicon-twin
APP_FILE=$APP_DIR/Silicon-Twin.AppImage
BIN_LINK=/usr/local/bin/silicon-twin
DESKTOP=/usr/share/applications/silicon-twin.desktop
ICON_DIR=/usr/share/icons/hicolor/128x128/apps
ICON=$ICON_DIR/silicon-twin.png

if [ "$(id -u)" != "0" ]; then
  echo "Ejecútalo con sudo:  sudo $0 $*" >&2
  exit 1
fi

HERE=$(cd "$(dirname "$0")" && pwd)

# AppImage: el argumento, o el primero que haya junto al script o en la carpeta de compilación
SRC=${1:-}

if [ -z "$SRC" ]; then
  for f in "$HERE"/*.AppImage "$HERE"/../src-tauri/target/release/bundle/appimage/*.AppImage; do
    if [ -f "$f" ]; then
      SRC=$f
      break
    fi
  done
fi

if [ -z "$SRC" ] || [ ! -f "$SRC" ]; then
  echo "No encuentro el .AppImage. Pásalo como argumento:  sudo $0 ruta/al/fichero.AppImage" >&2
  exit 1
fi

ICON_SRC=${2:-"$HERE/../src-tauri/icons/128x128.png"}

echo "[..] Copiando la aplicación a $APP_DIR"
install -d -m 755 "$APP_DIR"
install -m 755 -o root -g root "$SRC" "$APP_FILE"
ln -sf "$APP_FILE" "$BIN_LINK"

if [ -f "$ICON_SRC" ]; then
  install -d -m 755 "$ICON_DIR"
  install -m 644 "$ICON_SRC" "$ICON"
else
  echo "[aviso] No encuentro el icono ($ICON_SRC): la app saldrá sin icono en el menú." >&2
fi

cat > "$DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Name=Silicon Twin
Comment=Monitor de hardware 3D para AMD Ryzen
Exec=$APP_FILE
Icon=silicon-twin
Terminal=false
Categories=System;Monitor;
EOF
chmod 644 "$DESKTOP"

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database /usr/share/applications || true
fi

if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t /usr/share/icons/hicolor >/dev/null 2>&1 || true
fi

echo "[ok] Aplicación instalada."
echo "[..] Instalando los componentes del sistema (ryzen_smu, servicio de timings)..."

# APPIMAGE_EXTRACT_AND_RUN evita depender de FUSE al ejecutarlo como root
if APPIMAGE_EXTRACT_AND_RUN=1 "$APP_FILE" --setup; then
  echo "[ok] Todo instalado. Ábrela desde el menú o con el comando:  silicon-twin"
else
  echo "[aviso] La aplicación se instaló, pero los componentes del sistema no se completaron." >&2
  echo "        Revisa los mensajes de arriba y vuelve a ejecutar este script, o pulsa el botón" >&2
  echo "        «Instalar o actualizar componentes del sistema» en la vista avanzada." >&2
  exit 1
fi
