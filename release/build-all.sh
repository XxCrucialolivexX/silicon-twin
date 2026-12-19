#!/bin/bash
set -e

# Silicon Twin - Build all packages
# Usage: ./build-all.sh
#
# Automatically detects OS and builds compatible packages:
#   - Arch Linux, CachyOS, Manjaro → AppImage, DEB, RPM
#   - Ubuntu, Debian → AppImage, DEB
#   - Fedora, CentOS, RHEL → AppImage, RPM
#   - macOS → DMG
#   - Windows → MSI

echo "🔨 Building Silicon Twin for $(uname -s)..."

cd "$(dirname "$0")"

# Detect distribution
DISTRO=$(detect_dist)
echo "📱 Detected: $DISTRO"

# Helper function to detect distribution
detect_dist() {
    local distro=""
    local os=$(uname -s)
    
    if [ "$os" = "Linux" ]; then
        if [ -f /etc/os-release ]; then
            . /etc/os-release
            distro="${ID:-unknown}"
        elif [ -f /etc/redhat-release ]; then
            distro="centos"
        elif [ -f /etc/debian_version ]; then
            distro="debian"
        fi
        
        # CachyOS detection
        if [ -f /etc/cachyos-release ]; then
            distro="cachyos"
        fi
        
        # Manjaro detection
        if [ -f /etc/manjaro-release ]; then
            distro="manjaro"
        fi
        
        # Fallback detection
        if [ "$distro" = "unknown" ]; then
            case "$os" in
                Linux) distro="linux" ;;
            esac
        fi
    elif [ "$os" = "Darwin" ]; then
        distro="darwin"
    elif [ "$os" = "MINGW*"] || [ "$os" = "MSYS*"]; then
        distro="windows"
    fi
    
    echo "$distro"
}

# Check Node.js
if ! command -v node &> /dev/null; then
    echo "❌ Node.js is required. Install Node.js 20+ LTS"
    exit 1
fi

# Check npm
if ! command -v npm &> /dev/null; then
    echo "❌ npm is required"
    exit 1
fi

# Install dependencies
echo "📦 Installing dependencies..."
npm install

# Build TypeScript
echo "📝 Building TypeScript..."
npm run build

# Build Tauri
echo "🔨 Building Tauri..."
npm run tauri build

# Copy icon for packaging
echo "🎨 Preparing icons..."
ICON_SRC="src-tauri/icons/128x128.png"
if [ ! -f "$ICON_SRC" ]; then
    # Generate a simple icon if missing
    mkdir -p src-tauri/icons/128x128
    convert -size 128x128 xc:#0b0d12 -fill white -gravity center -pointsize 10 -annotate 0 "ST" src-tauri/icons/128x128.png 2>/dev/null || echo "⚠️ Warning: Could not generate icon"
fi

# Build packages based on distribution
echo "📦 Building packages..."

case "$DISTRO" in
    "arch"|"cachyos"|"manjaro")
        build_linux_packages
        ;;
    "ubuntu"|"debian"|"linuxmint")
        build_ubuntu_packages
        ;;
    "fedora"|"centos"|"rhel")
        build_fedora_packages
        ;;
    "darwin")
        build_macos_packages
        ;;
    "windows")
        build_windows_packages
        ;;
    *)
        echo "⚠️ Unknown distribution: $DISTRO"
        echo "   Building portable AppImage only..."
        build_appimage_only
        ;;
esac

# Copy build artifacts to root
echo "📁 Copying artifacts to root..."
mkdir -p build/linux
cp -r src-tauri/target/release/bundle/appimage/* build/linux/ 2>/dev/null || true
cp -r src-tauri/target/release/bundle/deb/* build/linux/ 2>/dev/null || true
cp -r src-tauri/target/release/bundle/rpm/* build/linux/ 2>/dev/null || true

# Copy scripts
cp packaging/install.sh build/linux/
cp packaging/uninstall.sh build/linux/

# Create README for distribution
cat > build/linux/README.md << EOF
# Silicon Twin - $(echo $DISTRO | tr '[:upper:]' '[:lower:]') Installation

## Quick Install

```bash
sudo ./install.sh Silicon-Twin.AppImage
silicon-twin
```

## Uninstall

```bash
sudo ./uninstall.sh
```

## Requirements

EOF

case "$DISTRO" in
    "arch"|"cachyos"|"manjaro")
        cat >> build/linux/README.md << 'EOFARCH'
- tauri-apps
- nodejs npm
- webkit2gtk-4.0
- libxtst libxdo

Install with:
```bash
sudo pacman -S tauri-apps nodejs npm webkit2gtk-4.0 libxtst libxdo
```
EOFARCH
        ;;
    "ubuntu"|"debian"|"linuxmint")
        cat >> build/linux/README.md << 'EOFDEB'
- tauri-apps
- nodejs npm
- libwebkit2gtk-4.0-dev
- libxtst-dev libxdo-dev

Install with:
```bash
sudo apt install tauri-apps nodejs npm libwebkit2gtk-4.0-dev libxtst-dev libxdo-dev
```
EOFDEB
        ;;
    "fedora"|"centos"|"rhel")
        cat >> build/linux/README.md << 'EOFRPM'
- tauri-apps
- nodejs npm
- webkit2gtk4.0-devel
- libxtst-devel libxdo-devel

Install with:
```bash
sudo dnf install tauri-apps nodejs npm webkit2gtk4.0-devel libxtst-devel libxdo-devel
```
EOFRPM
        ;;
esac

echo ""
echo "✅ Build complete for $DISTRO!"
echo ""
echo "📦 Artifacts location: build/linux/"
echo ""
echo "To install:"
echo "  cd build/linux/"
echo "  sudo ./install.sh Silicon-Twin.AppImage"
echo ""
echo "To build from scratch (clean):"
echo "  rm -rf src-tauri/target"
echo "  ./build-all.sh"

# ============================================================================
# BUILD FUNCTIONS
# ============================================================================

build_appimage_only() {
    echo "📦 Building Linux AppImage..."
    cd src-tauri/target/release/bundle/appimage
    ../build AppImage
    cd - > /dev/null
}

build_linux_packages() {
    echo "📦 Building Linux packages (AppImage, DEB, RPM)..."
    build_appimage_only
    
    echo "📦 Building Linux DEB..."
    cd src-tauri/target/release/bundle/deb
    ../build deb
    cd - > /dev/null
    
    echo "📦 Building Linux RPM..."
    cd src-tauri/target/release/bundle/rpm
    ../build rpm
    cd - > /dev/null
}

build_ubuntu_packages() {
    echo "📦 Building Ubuntu packages (AppImage, DEB)..."
    build_appimage_only
    
    echo "📦 Building Ubuntu DEB..."
    cd src-tauri/target/release/bundle/deb
    ../build deb
    cd - > /dev/null
}

build_fedora_packages() {
    echo "📦 Building Fedora packages (AppImage, RPM)..."
    build_appimage_only
    
    echo "📦 Building Fedora RPM..."
    cd src-tauri/target/release/bundle/rpm
    ../build rpm
    cd - > /dev/null
}

build_macos_packages() {
    echo "📦 Building macOS packages (DMG)..."
    cd src-tauri/target/release/bundle/dmg
    ../build dmg
    cd - > /dev/null
}

build_windows_packages() {
    echo "📦 Building Windows packages (MSI, NSIS)..."
    cd src-tauri/target/release/bundle/msi
    ../build msi
    cd - > /dev/null
    
    echo "📦 Building Windows NSIS..."
    cd src-tauri/target/release/bundle/nsis
    ../build nsis
    cd - > /dev/null
}
