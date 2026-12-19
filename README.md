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
(this is in english, change "Downloads" to your language)
First make sure your system has these development tools installed before building: webkit2gtk-4.1, rust, cargo, nodejs, npm, librsvg, and libappindicator-gtk3.
Download the ZIP archive from GitHub and extract it so you get the silicon-twin-main folder inside your Downloads directory. Then open your terminal and run these instructions:

mv ~/Downloads/silicon-twin-main ~/silicon-twin-main && \
      cd ~/silicon-twin-main && \
      npm install && \
      npm run tauri build && \
      mkdir -p ~/.local/bin ~/.local/share/applications ~/Desktop && \
      cp ~/silicon-twin-main/src-tauri/target/release/silicon-twin-ui ~/.local/bin/silicon-twin-ui && \
      chmod +x ~/.local/bin/silicon-twin-ui

(Note: Load the msr kernel module with sudo modprobe msr if low-level memory timings or CPU telemetry registers require elevated access.)
Sorry that this is not a professional installation yet — I haven't managed to get a working installer packaged, so for now this is the only way to run it. Anyone who wants to help improve it is always welcome!

License

AGPL-3.0-only
