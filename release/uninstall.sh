#!/bin/bash
set -e

# Silicon Twin - Uninstallation
# Usage: sudo ./uninstall.sh

APP_DIR=/opt/silicon-twin
APP_FILE=$APP_DIR/Silicon-Twin.AppImage
DESKTOP=/usr/share/applications/silicon-twin.desktop
ICON=$ICON_DIR=/usr/share/icons/hicolor/128x128/apps/silicon-twin.png

if [ "$(id -u)" != "0" ]; then
    echo "🔴 This script must be run as root"
    echo "   Usage: sudo $0"
    exit 1
fi

echo "🗑️  Uninstalling Silicon Twin..."

# Remove system components first
# Find AppImage for cleanup
find_appimage() {
    local search_paths=(
        "$APP_FILE"
        "$HERE/../build/linux/Silicon-Twin.AppImage"
        "$HERE/Silicon-Twin.AppImage"
        "$HERE/src-tauri/target/release/bundle/appimage/Silicon-Twin.AppImage"
    )
    
    for path in "${search_paths[@]}"; do
        if [ -f "$path" ]; then
            echo "$path"
            return 0
        fi
    done
    return 1
}

# Try to remove system components first
if [ -f "$APP_FILE" ]; then
    echo "📦 Removing system components..."
    APPIMAGE_EXTRACT_AND_RUN=1 "$APP_FILE" --uninstall 2>/dev/null || true
elif $(find_appimage > /dev/null 2>&1); then
    SRC=$(find_appimage)
    echo "📦 Removing system components..."
    APPIMAGE_EXTRACT_AND_RUN=1 "$SRC" --uninstall 2>/dev/null || true
fi

# Remove AppImage
if [ -f "$APP_FILE" ]; then
    echo "📋 Removing application..."
    rm -f "$APP_FILE"
fi

# Remove symlink
if [ -L "$BIN_LINK" ]; then
    rm -f "$BIN_LINK"
fi

# Remove desktop entry
if [ -f "$DESKTOP" ]; then
    rm -f "$DESKTOP"
fi

# Remove icon
if [ -f "$ICON" ]; then
    rm -f "$ICON"
fi

# Update databases
if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database /usr/share/applications 2>/dev/null || true
fi

if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f -t /usr/share/icons/hicolor 2>/dev/null || true
fi

# Remove app directory
if [ -d "$APP_DIR" ]; then
    echo "📁 Removing application directory..."
    rm -rf "$APP_DIR"
fi

echo ""
echo "✅ Silicon Twin uninstalled"
echo ""
echo "Note: The ryzen_smu kernel module is NOT removed as it may be used by other applications."
echo "To remove it: sudo dkms remove ryzen_smu/<version> --all"
