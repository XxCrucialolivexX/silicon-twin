#!/bin/bash
set -e

# Silicon Twin - System Installation
# Usage: sudo ./install.sh [path/to/Silicon-Twin.AppImage]
#
# If no path is provided, searches for AppImage in:
#   - Current directory
#   - ./build/linux/
#   - ./src-tauri/target/release/bundle/appimage/

APP_DIR=/opt/silicon-twin
APP_FILE=$APP_DIR/Silicon-Twin.AppImage
BIN_LINK=/usr/local/bin/silicon-twin
DESKTOP=/usr/share/applications/silicon-twin.desktop
ICON_DIR=/usr/share/icons/hicolor/128x128/apps
ICON=$ICON_DIR/silicon-twin.png

if [ "$(id -u)" != "0" ]; then
    echo "🔴 This script must be run as root"
    echo "   Usage: sudo $0 [path/to/Silicon-Twin.AppImage]"
    exit 1
fi

# Find AppImage
find_appimage() {
    local search_paths=(
        "$1"
        "$(dirname "$0")/../build/linux/Silicon-Twin.AppImage"
        "$(dirname "$0")/Silicon-Twin.AppImage"
        "$(dirname "$0")/src-tauri/target/release/bundle/appimage/Silicon-Twin.AppImage"
    )
    
    for path in "${search_paths[@]}"; do
        if [ -f "$path" ]; then
            echo "$path"
            return 0
        fi
    done
    return 1
}

HERE=$(cd "$(dirname "$0")" && pwd)
SRC=${1:-}

if [ -z "$SRC" ]; then
    echo "🔍 Searching for Silicon-Twin.AppImage..."
    SRC=$(find_appimage "$SRC")
fi

if [ -z "$SRC" ] || [ ! -f "$SRC" ]; then
    echo "❌ AppImage not found!"
    echo "   Please build it first: ./build-all.sh"
    echo "   Or provide the path as argument: sudo $0 /path/to/Silicon-Twin.AppImage"
    exit 1
fi

echo "✅ Found AppImage: $SRC"

ICON_SRC=${2:-"$HERE/../src-tauri/icons/128x128.png"}

if [ ! -f "$ICON_SRC" ]; then
    ICON_SRC=$(find "$HERE" -name "*.png" -size +1k 2>/dev/null | head -1)
    if [ -z "$ICON_SRC" ]; then
        echo "⚠️ Warning: Could not find icon, app will launch without icon"
    fi
fi

# Install directories
mkdir -p "$APP_DIR"
mkdir -p "$(dirname $DESKTOP)"
mkdir -p "$ICON_DIR"

# Copy AppImage
echo "📋 Copying application to $APP_DIR..."
cp "$SRC" "$APP_FILE"
chmod +x "$APP_FILE"

# Create symlink
echo "🔗 Creating command symlink..."
ln -sf "$APP_FILE" "$BIN_LINK"

# Copy icon
if [ -f "$ICON_SRC" ]; then
    cp "$ICON_SRC" "$ICON"
    echo "✅ Icon installed"
else
    echo "⚠️ No icon found, skipping icon installation"
fi

# Create desktop file
cat > "$DESKTOP" << EOF
[Desktop Entry]
Type=Application
Name=Silicon Twin
Comment=Real-time 3D hardware monitor for AMD Ryzen
Exec=$APP_FILE
Icon=silicon-twin
Terminal=false
Categories=System;Monitor;HardwareMonitoring;
Keywords=hardware;monitor;ryzen;amd;cpu;gpu;ram;nvme;3d;
EOF
chmod 644 "$DESKTOP"

echo "📝 Desktop entry created"

# Update database
if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database /usr/share/applications 2>/dev/null || true
    echo "✅ Desktop database updated"
fi

if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f -t /usr/share/icons/hicolor 2>/dev/null || true
    echo "✅ Icon cache updated"
fi

echo ""
echo "✅ Silicon Twin installed successfully!"
echo ""
echo "📍 Application location: $APP_DIR"
echo "📍 Command: silicon-twin"
echo "📍 Menu: Search 'Silicon Twin' in your application launcher"
echo ""
echo "⚙️ Installing system components..."
echo ""

# Run setup
if APPIMAGE_EXTRACT_AND_RUN=1 "$APP_FILE" --setup; then
    echo ""
    echo "🎉 All components installed!"
    echo ""
    echo "To launch:"
    echo "  silicon-twin"
    echo ""
    echo "Or find Silicon Twin in your application menu."
else
    echo ""
    echo "⚠️ System components installation incomplete"
    echo "   Check the error above"
    echo "   Or click 'Install or update system components' in Advanced view"
    exit 1
fi
