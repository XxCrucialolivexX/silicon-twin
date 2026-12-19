# Silicon Twin UI

A lightweight, native hardware monitor and telemetry tool for Linux built with **Tauri**, **Rust**, and **TypeScript**. It combines live system sensors and AMD memory register decoding with an interactive 3D model of your components.

**Available in 10 languages:** English, Español, 中文, Русский, Português, Deutsch, Français, 日本語, 한국어, and Italiano.

---

## Features

- **Interactive 3D View:** Real-time 3D layout of your motherboard showing CPU chiplets, individual RAM DIMM temperatures, M.2 NVMe storage, and GPU die metrics.
- **Advanced Sensor Monitor:** Live telemetry with Current, Min, Max, and Avg values, sparkline charts, PBO limits (`PPT`, `TDC`, `EDC`), Vcore, and power rails.
- **UMC Memory Timings:** Direct decoding of AMD Unified Memory Controller registers for DDR4 primary timings, subtimings, and bus impedances (`ProcODT`, `RTT`, `CAD_BUS`).
- **Multi-Language Support:** Instant switching across 10 languages from the top selector.

---

## How to Install

### 1. Install System Dependencies

- **Arch Linux / CachyOS / Manjaro:**

sudo pacman -S --needed webkit2gtk-4.1 base-devel curl wget file openssl appmenu-gtk-module libappindicator-gtk3 librsvg rust nodejs npm
Usa el código con precaución.
- **Ubuntu / Debian / Linux Mint:**

sudo apt update && sudo apt install -y libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev nodejs npm
curl --proto '=https' --tlsv1.2 -sSf https://rustup.rs | sh

- **Fedora / RHEL:**

sudo dnf install -y webkit2gtk4.1-devel openssl-devel curl wget file libappindicator-gtk3-devel librsvg2-devel libxdo-devel rust cargo nodejs npm


2. Download & Launch

1. Download the project from GitHub by clicking Code -> Download ZIP and extracting it into your Downloads folder (silicon-twin-main), or clone it via terminal:

git clone https://github.com

2. Open your terminal inside the extracted folder (~/Downloads/silicon-twin-main or ~/Downloads/silicon-twin-main) and run:
bash
cd ~/Downloads/silicon-twin-main
npm install
fuser -k 1420/tcp
npm run tauri dev
Usa el código con precaución.

(Note: Load the msr kernel module with sudo modprobe msr if low-level memory timings or CPU telemetry registers require elevated access.)
Sorry that this is not a professional installation yet — I haven't managed to get a working installer packaged, so for now this is the only way to run it. Anyone who wants to help improve it is always welcome!

License

AGPL-3.0-only
