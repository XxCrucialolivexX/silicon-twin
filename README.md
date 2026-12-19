# Silicon Twin UI

Real-time hardware monitoring for Linux built with **Tauri + Rust + TypeScript**.

A modern, lightweight alternative to [HWiNFO64](https://www.hwinfo.com/) and [ZenTimings](https://github.com/airboy37/ZenTimings) that provides native Linux support with an interactive 3D visualization of your AMD Ryzen system components.

---

## Features

### Interactive 3D Hardware View

Explore your system in real-time with an interactive WebGL-based 3D model viewer:

- **CPU**: CCD/core visualization with thermal sensors
- **GPU**: Die-level view with power, temperature, and clock monitoring
- **RAM**: DIMM/chip visualization with timing sensors
- **NVMe**: Controller/M.2/DRAM/NAND visualization
- **PCIe/HDMI** bandwidth monitoring

### Advanced Sensor Telemetry

Real-time monitoring of critical system metrics:

- **CPU**: Core temperatures, usage, clocks (MEMCLK, effective speed)
- **GPU**: Core power, temperature, clocks
- **RAM**: Per-DIMM timings (tCL, tRCDRD, tRCDWR, tRP, tRAS, tRC, and more)
- **NVMe**: Controller temperature, power, NVDIMM status
- **PBO Limits**: Precision Boost Overdrive configuration and monitoring

### UMC Memory Timings Decoding

Decode UMC (Unified Memory Controller) registers to extract DDR5 timings:

- **Timings**: tRFC, tRFC2, tRFC4, tRDRDSC, tWRWRSC, and more
- **Subtimings**: Per-channel timing breakdown
- **Raw Register Access**: Direct register inspection for advanced users
- **Multi-channel Support**: Automatic channel detection and grouping

### Multi-Language Support

Full internationalization support with **10 languages**:

- English (en)
- Spanish (es)
- Chinese (zh)
- Russian (ru)
- Portuguese (pt)
- German (de)
- French (fr)
- Japanese (ja)
- Korean (ko)
- Italian (it)

---

## Screenshots

### Interactive 3D Hardware View

![Interactive 3D Hardware View](docs/screenshots/interactive-3d-view.png)

### Advanced Sensor Monitor

![Advanced Sensor Monitor](docs/screenshots/advanced-sensor-monitor.png)

### UMC Memory Timings

![UMC Memory Timings](docs/screenshots/umc-memory-timings.png)

### Multi-language Selector

![Multi-language Selector](docs/screenshots/multi-language-selector.png)

---

## Requirements

### System Requirements

- **OS**: Linux (tested on Arch Linux, CachyOS, Ubuntu, Fedora, Debian, CentOS, Manjaro)
- **CPU**: AMD Ryzen processor (UMC support verified on Zen 3/Vermeer)
- **RAM**: 8GB minimum, 16GB recommended
- **GPU**: OpenGL 3.3+ support (for 3D visualization)
- **Disk**: 500MB free space

### Dependencies

#### Arch Linux / CachyOS / Manjaro

```bash
sudo pacman -S tauri-apps nodejs npm webkit2gtk-4.0 libxtst libxdo
```

#### Ubuntu / Debian / Linux Mint

```bash
sudo apt install tauri-apps nodejs npm libwebkit2gtk-4.0-dev libxtst-dev libxdo-dev
```

#### Fedora / CentOS / RHEL

```bash
sudo dnf install tauri-apps nodejs npm webkit2gtk4.0-devel libxtst-devel libxdo-devel
```

---

## Installation

### Quick Start (All Linux Distros)

```bash
# Clone repository
git clone https://github.com/XxCrucialolivexX/silicon-twin
cd silicon-twin

# Build all packages (auto-detects distribution)
make build

# Install system-wide
make install

# Launch
silicon-twin
```

### Distribution-Specific Builds

#### Arch Linux, CachyOS, Manjaro

```bash
./build-all.sh
sudo ./build/linux/install.sh Silicon-Twin.AppImage
```

**Dependencies:**
```bash
sudo pacman -S tauri-apps nodejs npm webkit2gtk-4.0 libxtst libxdo
```

#### Ubuntu, Debian, Linux Mint

```bash
./build-all.sh
sudo ./build/linux/install.sh Silicon-Twin.AppImage
```

**Dependencies:**
```bash
sudo apt install tauri-apps nodejs npm libwebkit2gtk-4.0-dev libxtst-dev libxdo-dev
```

#### Fedora, CentOS, RHEL

```bash
./build-all.sh
sudo ./build/linux/install.sh Silicon-Twin.AppImage
```

**Dependencies:**
```bash
sudo dnf install tauri-apps nodejs npm webkit2gtk4.0-devel libxtst-devel libxdo-devel
```

### Development Mode

```bash
npm install
npm run tauri dev
```

### Manual Build

```bash
npm install
npm run tauri build
```

### Uninstallation

```bash
sudo ./packaging/uninstall.sh
```

### Build Output

After running `./build-all.sh`, packages are available in `build/linux/`:

| Package | Type | Description |
|---------|------|-------------|
| `Silicon-Twin.AppImage` | AppImage | Portable, no install needed |
| `silicon-twin_*.deb` | DEB | Native Ubuntu/Debian package |
| `silicon-twin-*.rpm` | RPM | Native Arch/Fedora package |

---

## Project Structure

```
silicon-twin-ui/
├── src/
│   ├── advanced-view.ts       # Advanced sensor monitor
│   ├── i18n.ts                # Internationalization (10 languages)
│   ├── language-menu.ts       # Language selector
│   ├── main.ts                # Application entry point
│   ├── mode-switch.ts         # Interactive/Advanced mode switch
│   ├── part-view.ts           # 3D component visualization
│   ├── sensors.ts             # Sensor data handling
│   └── style.css              # Base styles
├── src-tauri/
│   └── Cargo.toml            # Rust dependencies
├── docs/
│   └── screenshots/          # Application screenshots
├── packaging/
│   ├── install.sh            # System-wide installer
│   └── uninstall.sh          # System-wide uninstaller
├── build-all.sh              # Cross-platform build script
├── Makefile                  # Build automation
└── README.md
```

---

## License

AGPL-3.0-only

---

## Contributing

Contributions are welcome! Please feel free to submit pull requests or open issues.
