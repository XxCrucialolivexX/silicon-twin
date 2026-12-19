use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const HWMON_ROOT: &str = "/sys/class/hwmon";
const DRM_ROOT: &str = "/sys/class/drm";
const DMI_TABLE: &str = "/sys/firmware/dmi/tables/DMI";
const I2C_ROOT: &str = "/sys/bus/i2c/devices";
const NVME_CTRL: &str = "/sys/class/nvme/nvme0";
const NVME_SIZE: &str = "/sys/block/nvme0n1/size";
const PM_TABLE: &str = "/sys/kernel/ryzen_smu_drv/pm_table";
const PM_TABLE_SIZE: &str = "/sys/kernel/ryzen_smu_drv/pm_table_size";
const NVME_STAT: &str = "/sys/block/nvme0n1/stat";
const EVENT_NAME: &str = "component-temps";
const POLL_INTERVAL: Duration = Duration::from_millis(1000);
const WANTED_CHIPS: [&str; 4] = ["k10temp", "amdgpu", "nvme", "jc42"];
const MAX_INDEX: u32 = 64;

// pm_table versión 0x380905 (1488 bytes). Índices en floats de 4 bytes,
// según la definición de ryzen_monitor.
const PM_TABLE_BYTES: u32 = 1488;
const PM_PPT_VALUE: usize = 1;
const PM_VDDCR_CPU_POWER: usize = 24;
const PM_VDDCR_SOC_POWER: usize = 25;
const PM_CPU_TELEMETRY_VOLTAGE: usize = 40;
const PM_SOC_TELEMETRY_VOLTAGE: usize = 45;
const PM_FCLK_FREQ: usize = 48;
const PM_UCLK_FREQ: usize = 50;
const PM_MEMCLK_FREQ: usize = 51;
const PM_V_VDDG_IOD: usize = 138;
const PM_V_VDDG_CCD: usize = 139;

// /sys/block/*/stat siempre cuenta en sectores de 512 bytes
const SECTOR_BYTES: f64 = 512.0;
const BYTES_PER_MB: f64 = 1_000_000.0;

// Ancho de banda útil por línea PCIe, en MB/s, para Gen 1..6
const PCIE_LANE_MBS: [f64; 6] = [250.0, 500.0, 984.6, 1969.2, 3938.4, 7876.8];

/// Datos de un componente. None = dato no disponible en este sistema.
#[derive(Serialize, Clone, Debug, Default)]
pub struct ComponentStat {
    pub temp_c: Option<f64>,
    pub usage_pct: Option<f64>,
    pub power_w: Option<f64>,
}

/// Datos del NVMe
#[derive(Serialize, Clone, Debug, Default)]
pub struct NvmeStat {
    pub temp_c: Option<f64>,
    pub read_mbs: Option<f64>,
    pub write_mbs: Option<f64>,
    pub busy_pct: Option<f64>,
    pub model: Option<String>,
    pub capacity_gb: Option<f64>,
    pub pcie: PcieDetail,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct CcdDetail {
    pub temp_c: Option<f64>,
    pub vcore_v: Option<f64>,
    pub vddg_v: Option<f64>,
    pub core_power_w: Option<f64>,
    pub avg_clock_mhz: Option<f64>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct IodDetail {
    pub vddg_v: Option<f64>,
    pub soc_voltage_v: Option<f64>,
    pub soc_power_w: Option<f64>,
    pub fclk_mhz: Option<f64>,
    pub uclk_mhz: Option<f64>,
}

/// Un núcleo físico (agrupa sus hilos SMT)
#[derive(Serialize, Clone, Debug, Default)]
pub struct CoreStat {
    pub id: u32,
    pub clock_mhz: Option<f64>,
    pub usage_pct: Option<f64>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct CpuDetail {
    pub ccd: CcdDetail,
    pub iod: IodDetail,
    pub cores: Vec<CoreStat>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct GpuCore {
    pub voltage_v: Option<f64>,
    pub clock_mhz: Option<f64>,
    pub temp_c: Option<f64>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct GpuVram {
    pub clock_mhz: Option<f64>,
    pub temp_c: Option<f64>,
}

/// Enlace PCIe de un dispositivo.
/// gen_max / width_max: lo que admite el dispositivo.
/// board_gen_max / board_width_max: lo que admite el puerto de la placa base.
#[derive(Serialize, Clone, Debug, Default)]
pub struct PcieDetail {
    pub gen_now: Option<u8>,
    pub width_now: Option<u32>,
    pub gen_max: Option<u8>,
    pub width_max: Option<u32>,
    pub board_gen_max: Option<u8>,
    pub board_width_max: Option<u32>,
    pub throughput_mbs: Option<f64>,
    pub usage_pct: Option<f64>,
}

/// Una pantalla conectada a la GPU
#[derive(Serialize, Clone, Debug, Default)]
pub struct OutputInfo {
    pub name: String,
    pub kind: String,
    pub resolution: Option<String>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct GpuDetail {
    pub board_power_w: Option<f64>,
    pub core: GpuCore,
    pub vram: GpuVram,
    pub pcie: PcieDetail,
    pub outputs: Vec<OutputInfo>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct RamDetail {
    pub clock_mhz: Option<f64>,
    pub used_gib: Option<f64>,
    pub total_gib: Option<f64>,
    pub module_temps_c: Vec<Option<f64>>,
    pub module_count: Option<u32>,
    /// "Dual channel" / "Single channel". None si no se puede saber (ver DMI_TABLE)
    pub channels: Option<String>,
    pub modules: Vec<RamModule>,
}

/// Un módulo de RAM instalado, según la tabla DMI
#[derive(Serialize, Clone, Debug, Default)]
pub struct RamModule {
    pub slot: String,
    pub size_gb: Option<f64>,
    pub speed_mts: Option<u32>,
    pub channel: Option<char>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct ComponentStatus {
    pub cpu: ComponentStat,
    pub gpu: ComponentStat,
    pub ram: ComponentStat,
    pub nvme: NvmeStat,
    pub cpu_detail: CpuDetail,
    pub gpu_detail: GpuDetail,
    pub ram_detail: RamDetail,
}

/// Tiempos acumulados de la CPU, en jiffies
#[derive(Clone, Copy)]
struct CpuTimes {
    idle: u64,
    total: u64,
}

/// Contadores acumulados del NVMe en un instante
#[derive(Clone, Copy)]
struct NvmeSample {
    at: Instant,
    read_sectors: u64,
    write_sectors: u64,
    io_ticks_ms: u64,
}

static LAST_CPU: Mutex<Option<CpuTimes>> = Mutex::new(None);
static LAST_THREADS: Mutex<Option<HashMap<usize, CpuTimes>>> = Mutex::new(None);
static LAST_NVME: Mutex<Option<NvmeSample>> = Mutex::new(None);

fn read_trimmed(path: &Path) -> Option<String> {
    fs::read_to_string(path).ok().map(|s| s.trim().to_string())
}

fn read_f64(path: &Path) -> Option<f64> {
    read_trimmed(path)?.parse().ok()
}

/// Busca en un chip la entrada cuya etiqueta coincide y devuelve su valor bruto.
/// Si no hay fichero *_label, la etiqueta es el prefijo + índice (p. ej. "temp1").
fn read_by_label(dir: &Path, prefix: &str, wanted: &str) -> Option<f64> {
    let start = if prefix == "in" { 0 } else { 1 };

    for i in start..=MAX_INDEX {
        let input = dir.join(format!("{prefix}{i}_input"));

        if !input.exists() {
            continue;
        }

        let label = read_trimmed(&dir.join(format!("{prefix}{i}_label")))
        .unwrap_or_else(|| format!("{prefix}{i}"));

        if label == wanted {
            return read_f64(&input);
        }
    }

    None
}

/// Devuelve los chips que nos interesan como (nombre, directorio)
fn find_chips() -> Vec<(String, PathBuf)> {
    let Ok(entries) = fs::read_dir(HWMON_ROOT) else {
        return Vec::new();
    };

    entries
    .flatten()
    .filter_map(|entry| {
        let dir = entry.path();
        let name = read_trimmed(&dir.join("name"))?;

        WANTED_CHIPS
        .contains(&name.as_str())
        .then_some((name, dir))
    })
    .collect()
}

fn read_cpu_times() -> Option<CpuTimes> {
    let stat = fs::read_to_string("/proc/stat").ok()?;
    let line = stat.lines().next()?;

    let fields: Vec<u64> = line
    .split_whitespace()
    .skip(1)
    .take(8)
    .filter_map(|v| v.parse().ok())
    .collect();

    if fields.len() < 5 {
        return None;
    }

    let total: u64 = fields.iter().sum();
    let idle = fields[3] + fields[4];

    Some(CpuTimes { idle, total })
}

/// Uso de CPU en %, calculado con la diferencia respecto a la lectura anterior
fn cpu_usage(now: CpuTimes) -> Option<f64> {
    let mut last = LAST_CPU.lock().ok()?;
    let prev = last.replace(now)?;

    let total = now.total.checked_sub(prev.total)?;
    let idle = now.idle.checked_sub(prev.idle)?;

    if total == 0 {
        return None;
    }

    Some((1.0 - idle as f64 / total as f64) * 100.0)
}

/// Uso en % de cada hilo (índice de procesador -> %), por diferencia de /proc/stat.
/// La primera llamada devuelve un mapa vacío.
fn read_thread_usage() -> HashMap<usize, f64> {
    let Ok(stat) = fs::read_to_string("/proc/stat") else {
        return HashMap::new();
    };

    let mut now: HashMap<usize, CpuTimes> = HashMap::new();

    for line in stat.lines() {
        let mut parts = line.split_whitespace();

        let Some(label) = parts.next() else { continue };
        let Some(idx) = label
        .strip_prefix("cpu")
        .and_then(|rest| rest.parse::<usize>().ok())
        else {
            continue;
        };

        let fields: Vec<u64> = parts.take(8).filter_map(|v| v.parse().ok()).collect();

        if fields.len() < 5 {
            continue;
        }

        now.insert(
            idx,
            CpuTimes {
                idle: fields[3] + fields[4],
                total: fields.iter().sum(),
            },
        );
    }

    let mut usage = HashMap::new();

    if let Ok(mut last) = LAST_THREADS.lock() {
        if let Some(prev) = last.as_ref() {
            for (idx, n) in &now {
                if let Some(p) = prev.get(idx) {
                    let total = n.total.saturating_sub(p.total);
                    let idle = n.idle.saturating_sub(p.idle);

                    if total > 0 {
                        usage.insert(*idx, (1.0 - idle as f64 / total as f64) * 100.0);
                    }
                }
            }
        }

        *last = Some(now);
    }

    usage
}

/// Lee /proc/cpuinfo y devuelve (núcleos físicos, reloj medio de todos los hilos).
/// Por núcleo: reloj = el del hilo más rápido (el hilo dormido marca un valor
/// fijo de reposo), uso = media de sus hilos.
fn read_cpu_cores() -> (Vec<CoreStat>, Option<f64>) {
    let Ok(cpuinfo) = fs::read_to_string("/proc/cpuinfo") else {
        return (Vec::new(), None);
    };

    let usage = read_thread_usage();

    let mut all_mhz: Vec<f64> = Vec::new();
    let mut cores: BTreeMap<u32, (Vec<f64>, Vec<f64>)> = BTreeMap::new();

    for block in cpuinfo.split("\n\n") {
        let mut processor: Option<usize> = None;
        let mut core_id: Option<u32> = None;
        let mut mhz: Option<f64> = None;

        for line in block.lines() {
            let Some((key, value)) = line.split_once(':') else {
                continue;
            };

            match key.trim() {
                "processor" => processor = value.trim().parse().ok(),
                "core id" => core_id = value.trim().parse().ok(),
                "cpu MHz" => mhz = value.trim().parse().ok(),
                _ => {}
            }
        }

        let (Some(p), Some(c)) = (processor, core_id) else {
            continue;
        };

        let entry = cores.entry(c).or_default();

        if let Some(m) = mhz {
            all_mhz.push(m);
            entry.0.push(m);
        }

        if let Some(u) = usage.get(&p) {
            entry.1.push(*u);
        }
    }

    let avg = (!all_mhz.is_empty()).then(|| all_mhz.iter().sum::<f64>() / all_mhz.len() as f64);

    let list = cores
    .into_iter()
    .map(|(id, (mhz, usage))| CoreStat {
        id,
         clock_mhz: mhz.iter().copied().reduce(f64::max),
         usage_pct: (!usage.is_empty()).then(|| usage.iter().sum::<f64>() / usage.len() as f64),
    })
    .collect();

    (list, avg)
}

/// (MemTotal, MemAvailable) en kiB
fn read_meminfo() -> Option<(f64, f64)> {
    let meminfo = fs::read_to_string("/proc/meminfo").ok()?;

    let field = |key: &str| -> Option<f64> {
        meminfo
        .lines()
        .find(|line| line.starts_with(key))?
        .split_whitespace()
        .nth(1)?
        .parse()
        .ok()
    };

    Some((field("MemTotal:")?, field("MemAvailable:")?))
}

/// Uso de RAM en %
fn ram_usage() -> Option<f64> {
    let (total, available) = read_meminfo()?;

    if total <= 0.0 {
        return None;
    }

    Some((total - available) / total * 100.0)
}

/// Lee pm_table entera una vez por ciclo.
/// pm_table_size es un número BINARIO (little-endian), no texto.
/// Se ignora si no tiene el tamaño de la versión 0x380905 (1488 bytes).
fn read_pm_table() -> Option<Vec<u8>> {
    // Solo en la CPU y la versión de tabla comprobadas (ver support.rs)
    if !crate::support::pm_table_supported() {
        return None;
    }

    let size_bytes = fs::read(PM_TABLE_SIZE).ok()?;
    let size = u32::from_le_bytes(size_bytes.get(0..4)?.try_into().ok()?);

    if size != PM_TABLE_BYTES {
        return None;
    }

    fs::read(PM_TABLE).ok()
}

/// Valor float32 little-endian en el índice indicado de pm_table
fn pm(table: &[u8], index: usize) -> Option<f64> {
    let chunk = table.get(index * 4..index * 4 + 4)?;
    let value = f32::from_le_bytes(chunk.try_into().ok()?) as f64;

    value.is_finite().then_some(value)
}

fn read_cpu_detail(table: Option<&[u8]>, k10temp: Option<&Path>) -> CpuDetail {
    let at = |index: usize| -> Option<f64> { table.and_then(|t| pm(t, index)) };

    let (cores, avg_clock_mhz) = read_cpu_cores();

    CpuDetail {
        ccd: CcdDetail {
            temp_c: k10temp
            .and_then(|d| read_by_label(d, "temp", "Tccd1"))
            .map(|raw| raw / 1000.0),
            vcore_v: at(PM_CPU_TELEMETRY_VOLTAGE),
            vddg_v: at(PM_V_VDDG_CCD),
            core_power_w: at(PM_VDDCR_CPU_POWER),
            avg_clock_mhz,
        },
        iod: IodDetail {
            vddg_v: at(PM_V_VDDG_IOD),
            soc_voltage_v: at(PM_SOC_TELEMETRY_VOLTAGE),
            soc_power_w: at(PM_VDDCR_SOC_POWER),
            fclk_mhz: at(PM_FCLK_FREQ),
            uclk_mhz: at(PM_UCLK_FREQ),
        },
        cores,
    }
}

/// Potencia de la GPU (W). amdgpu la da en microvatios.
fn read_gpu_power(dir: &Path) -> Option<f64> {
    read_f64(&dir.join("power1_average"))
    .or_else(|| read_f64(&dir.join("power1_input")))
    .map(|micro| micro / 1_000_000.0)
}

/// "16.0 GT/s PCIe" -> generación 4
fn pcie_gen(speed: &str) -> Option<u8> {
    let gts: f64 = speed.split_whitespace().next()?.parse().ok()?;

    match gts {
        x if (x - 2.5).abs() < 0.01 => Some(1),
        x if (x - 5.0).abs() < 0.01 => Some(2),
        x if (x - 8.0).abs() < 0.01 => Some(3),
        x if (x - 16.0).abs() < 0.01 => Some(4),
        x if (x - 32.0).abs() < 0.01 => Some(5),
        x if (x - 64.0).abs() < 0.01 => Some(6),
        _ => None,
    }
}

/// Puerto raíz PCIe al que cuelga la tarjeta: es el puerto de la placa base / CPU.
/// En /sys la ruta real es .../pci0000:00/<puerto raíz>/.../<GPU>; se sube hasta
/// el dispositivo cuyo padre es el bus raíz (su nombre empieza por "pci").
/// Se usa para la GPU porque la propia tarjeta lleva un conmutador PCIe interno:
/// su puerto inmediato es de la tarjeta, no de la placa.
fn root_port(dev: &Path) -> Option<PathBuf> {
    let real = fs::canonicalize(dev).ok()?;
    let mut cur = real.clone();

    loop {
        let parent = cur.parent()?.to_path_buf();

        let parent_is_bus = parent
        .file_name()?
        .to_string_lossy()
        .starts_with("pci");

        if parent_is_bus {
            break;
        }

        cur = parent;
    }

    (cur != real).then_some(cur)
}

/// Puerto PCIe inmediato al que se conecta un dispositivo (su ranura).
/// Se usa para el NVMe, que se conecta directamente a la ranura M.2.
fn parent_port(dev: &Path) -> Option<PathBuf> {
    let real = fs::canonicalize(dev).ok()?;
    let parent = real.parent()?.to_path_buf();
    let name = parent.file_name()?.to_string_lossy().into_owned();

    // El padre debe ser otro dispositivo PCI, no el bus raíz (pciXXXX:XX)
    (!name.starts_with("pci")).then_some(parent)
}

/// Enlace PCIe de un dispositivo. `dev` es su directorio PCI y `board` el puerto
/// de la placa al que se conecta.
/// - Enlace actual: el de la propia tarjeta/disco.
/// - Máximo del dispositivo: `max_link_*` del dispositivo.
/// - Máximo de la placa: `max_link_*` del puerto `board`.
/// El uso sale de `pcie_bw`, que no existe en todos los dispositivos: si falta, None.
fn read_pcie(dev: &Path, board: Option<PathBuf>) -> PcieDetail {
    let speed_of = |dir: &Path, name: &str| -> Option<u8> {
        read_trimmed(&dir.join(name)).and_then(|s| pcie_gen(&s))
    };

    let width_of = |dir: &Path, name: &str| -> Option<u32> {
        read_trimmed(&dir.join(name)).and_then(|s| s.parse::<u32>().ok())
    };

    let gen_now = speed_of(dev, "current_link_speed");
    let width_now = width_of(dev, "current_link_width");

    // pcie_bw: "<mensajes recibidos> <mensajes enviados> <payload máximo en bytes>"
    let throughput_mbs = read_trimmed(&dev.join("pcie_bw")).and_then(|s| {
        let v: Vec<u64> = s
        .split_whitespace()
        .filter_map(|x| x.parse().ok())
        .collect();

        if v.len() < 3 {
            return None;
        }

        Some((v[0] + v[1]) as f64 * v[2] as f64 / BYTES_PER_MB)
    });

    let capacity_mbs = match (gen_now, width_now) {
        (Some(g), Some(w)) if g >= 1 => PCIE_LANE_MBS
        .get(g as usize - 1)
        .map(|per_lane| per_lane * w as f64),
        _ => None,
    };

    let usage_pct = match (throughput_mbs, capacity_mbs) {
        (Some(t), Some(c)) if c > 0.0 => Some((t / c * 100.0).clamp(0.0, 100.0)),
        _ => None,
    };

    PcieDetail {
        gen_now,
        width_now,
        gen_max: speed_of(dev, "max_link_speed"),
        width_max: width_of(dev, "max_link_width"),
        board_gen_max: board.as_deref().and_then(|b| speed_of(b, "max_link_speed")),
        board_width_max: board.as_deref().and_then(|b| width_of(b, "max_link_width")),
        throughput_mbs,
        usage_pct,
    }
}

/// Pantallas conectadas a la GPU, leídas de /sys/class/drm.
/// La resolución es la primera de `modes` (la preferida de la pantalla).
fn read_outputs(dev: &Path) -> Vec<OutputInfo> {
    let Ok(cards) = fs::read_dir(dev.join("drm")) else {
        return Vec::new();
    };

    let Some(card) = cards
    .flatten()
    .map(|e| e.file_name().to_string_lossy().into_owned())
    .find(|n| n.starts_with("card") && !n.contains('-'))
    else {
        return Vec::new();
    };

    let prefix = format!("{card}-");

    let Ok(entries) = fs::read_dir(DRM_ROOT) else {
        return Vec::new();
    };

    let mut out: Vec<OutputInfo> = entries
    .flatten()
    .filter_map(|entry| {
        let file_name = entry.file_name().to_string_lossy().into_owned();
        let connector = file_name.strip_prefix(&prefix)?.to_string();
        let path = entry.path();

        if read_trimmed(&path.join("status")).as_deref() != Some("connected") {
            return None;
        }

        let kind = if connector.starts_with("HDMI") {
            "HDMI".to_string()
        } else if connector.starts_with("DP") {
            "DisplayPort".to_string()
        } else {
            connector.split('-').next().unwrap_or("Otro").to_string()
        };

        let resolution = fs::read_to_string(path.join("modes"))
        .ok()
        .and_then(|m| m.lines().next().map(|l| l.trim().to_string()))
        .filter(|l| !l.is_empty());

        Some(OutputInfo {
            kind,
            name: connector,
            resolution,
        })
    })
    .collect();

    out.sort_by(|a, b| a.name.cmp(&b.name));
    out
}

/// Letra del canal de memoria que aparece en un texto de la tabla DMI
/// ("P0 CHANNEL A", "ChannelA-DIMM1", "DIMM_A2"...). None si no hay letra.
fn channel_letter(text: &str) -> Option<char> {
    let t = text.to_ascii_lowercase();

    for (key, allow_digit) in [("channel", true), ("dimm_", false), ("dimm", false)] {
        let Some(i) = t.find(key) else { continue };

        let found = t[i + key.len()..]
        .chars()
        .find(|c| c.is_ascii_alphanumeric());

        if let Some(c) = found {
            if c.is_ascii_alphabetic() || (allow_digit && c.is_ascii_digit()) {
                return Some(c.to_ascii_uppercase());
            }
        }
    }

    None
}

/// Módulos de RAM instalados, leídos de la tabla DMI (estructuras de tipo 17).
/// /sys/firmware/dmi/tables/DMI solo lo puede leer root por defecto: si no hay
/// permiso devuelve None y la interfaz muestra N/A.
fn read_dmi_memory() -> Option<Vec<RamModule>> {
    let data = fs::read(DMI_TABLE).ok()?;
    let mut modules = Vec::new();
    let mut pos = 0usize;

    while pos + 4 <= data.len() {
        let kind = data[pos];
        let len = data[pos + 1] as usize;

        if len < 4 || pos + len > data.len() {
            break;
        }

        let formatted = &data[pos..pos + len];

        // Zona de textos: cadenas terminadas en NUL y un NUL extra al final
        let start = pos + len;
        let mut end = start;

        while end + 1 < data.len() && !(data[end] == 0 && data[end + 1] == 0) {
            end += 1;
        }

        if kind == 127 {
            break;
        }

        if kind == 17 && len >= 0x12 {
            let strings: Vec<String> = data[start..end]
            .split(|b| *b == 0)
            .map(|s| String::from_utf8_lossy(s).trim().to_string())
            .collect();

            let text = |idx: u8| -> String {
                if idx == 0 {
                    return String::new();
                }

                strings.get(idx as usize - 1).cloned().unwrap_or_default()
            };

            let word = |off: usize| -> Option<u16> {
                formatted
                    .get(off..off + 2)
                    .map(|b| u16::from_le_bytes([b[0], b[1]]))
            };

            // Tamaño: 0 = ranura vacía, 0x7FFF = tamaño extendido, bit 15 = KB
            let size_mb: Option<f64> = match word(0x0C) {
                None | Some(0) | Some(0xFFFF) => None,
                Some(0x7FFF) => formatted
                .get(0x1C..0x20)
                .map(|b| (u32::from_le_bytes([b[0], b[1], b[2], b[3]]) & 0x7FFF_FFFF) as f64),
                Some(raw) if raw & 0x8000 != 0 => Some((raw & 0x7FFF) as f64 / 1024.0),
                Some(raw) => Some(raw as f64),
            };

            if let Some(mb) = size_mb {
                let locator = text(formatted[0x10]);
                let bank = text(formatted[0x11]);

                // Velocidad configurada (0x20); si no existe, la nominal (0x15)
                let speed = word(0x20)
                .filter(|v| *v != 0 && *v != 0xFFFF)
                .or_else(|| word(0x15).filter(|v| *v != 0 && *v != 0xFFFF))
                .map(|v| v as u32);

                let channel = channel_letter(&bank).or_else(|| channel_letter(&locator));

                modules.push(RamModule {
                    slot: locator,
                    size_gb: Some(mb / 1024.0),
                             speed_mts: speed,
                             channel,
                });
            }
        }

        pos = end + 2;
    }

    Some(modules)
}

/// "Dual channel" si los módulos ocupan al menos dos canales distintos.
/// None si algún módulo no indica su canal.
fn channel_mode(modules: &[RamModule]) -> Option<String> {
    if modules.is_empty() {
        return None;
    }

    let mut letters: Vec<char> = Vec::new();

    for m in modules {
        letters.push(m.channel?);
    }

    letters.sort();
    letters.dedup();

    let label = if letters.len() >= 2 {
        "Dual channel"
    } else {
        "Single channel"
    };

    Some(label.to_string())
}

/// Número de módulos con chip SPD (ee1004) en el bus I2C
fn count_spd_modules() -> Option<u32> {
    let entries = fs::read_dir(I2C_ROOT).ok()?;

    let count = entries
    .flatten()
    .filter(|e| read_trimmed(&e.path().join("name")).as_deref() == Some("ee1004"))
    .count();

    (count > 0).then_some(count as u32)
}

/// Lectura, escritura (MB/s) y ocupación (%) del NVMe, calculadas con la
/// diferencia respecto a la lectura anterior. La primera llamada devuelve None.
fn read_nvme_io() -> Option<(f64, f64, f64)> {
    let stat = fs::read_to_string(NVME_STAT).ok()?;
    let fields: Vec<&str> = stat.split_whitespace().collect();

    // Campo 3 = sectores leídos, 7 = sectores escritos, 10 = io_ticks (ms)
    let now = NvmeSample {
        at: Instant::now(),
        read_sectors: fields.get(2)?.parse().ok()?,
        write_sectors: fields.get(6)?.parse().ok()?,
        io_ticks_ms: fields.get(9)?.parse().ok()?,
    };

    let mut last = LAST_NVME.lock().ok()?;
    let prev = last.replace(now)?;

    let seconds = now.at.duration_since(prev.at).as_secs_f64();

    if seconds <= 0.0 {
        return None;
    }

    let read = now.read_sectors.checked_sub(prev.read_sectors)? as f64;
    let write = now.write_sectors.checked_sub(prev.write_sectors)? as f64;
    let ticks = now.io_ticks_ms.checked_sub(prev.io_ticks_ms)? as f64;

    Some((
        read * SECTOR_BYTES / BYTES_PER_MB / seconds,
        write * SECTOR_BYTES / BYTES_PER_MB / seconds,
        (ticks / (seconds * 1000.0) * 100.0).clamp(0.0, 100.0),
    ))
}

/// Lee todos los componentes de una vez. Nunca bloquea ni panica.
pub fn read_component_status() -> ComponentStatus {
    let chips = find_chips();

    let dir_of = |wanted: &str| -> Option<PathBuf> {
        chips
        .iter()
        .find(|(name, _)| name.as_str() == wanted)
        .map(|(_, dir)| dir.clone())
    };

    // sysfs: temperaturas y voltajes en milésimas, frecuencias en Hz
    let from_milli = |raw: f64| raw / 1000.0;
    let hz_to_mhz = |raw: f64| raw / 1_000_000.0;

    let table = read_pm_table();
    let table_ref = table.as_deref();

    // ---------- CPU ----------
    let k10temp = dir_of("k10temp");

    let cpu = ComponentStat {
        temp_c: k10temp
        .as_deref()
        .and_then(|d| read_by_label(d, "temp", "Tctl"))
        .map(from_milli),
        usage_pct: read_cpu_times().and_then(cpu_usage),
        power_w: table_ref
        .and_then(|t| pm(t, PM_PPT_VALUE))
        .filter(|w| *w >= 0.0),
    };

    let cpu_detail = read_cpu_detail(table_ref, k10temp.as_deref());

    // ---------- GPU ----------
    let gpu_dir = dir_of("amdgpu");

    let gpu = ComponentStat {
        temp_c: gpu_dir
        .as_ref()
        .and_then(|d| read_by_label(d, "temp", "edge"))
        .map(from_milli),
        usage_pct: gpu_dir
        .as_ref()
        .and_then(|d| read_f64(&d.join("device/gpu_busy_percent"))),
        power_w: gpu_dir.as_ref().and_then(|d| read_gpu_power(d)),
    };

    let gpu_detail = match &gpu_dir {
        Some(d) => {
            let dev = d.join("device");

            GpuDetail {
                board_power_w: read_gpu_power(d),
                core: GpuCore {
                    voltage_v: read_by_label(d, "in", "vddgfx").map(from_milli),
                    clock_mhz: read_by_label(d, "freq", "sclk").map(hz_to_mhz),
                    temp_c: read_by_label(d, "temp", "junction").map(from_milli),
                },
                vram: GpuVram {
                    clock_mhz: read_by_label(d, "freq", "mclk").map(hz_to_mhz),
                    temp_c: read_by_label(d, "temp", "mem").map(from_milli),
                },
                pcie: {
                    let root = root_port(&dev);
                    let mut link = read_pcie(&dev, root.clone());

                    // El enlace real con la placa es el del puerto raíz: el de la propia
                    // tarjeta es el de su conmutador interno y puede marcar más que la placa
                    if let Some(r) = root.as_deref() {
                        link.gen_now = read_trimmed(&r.join("current_link_speed"))
                            .and_then(|s| pcie_gen(&s))
                            .or(link.gen_now);
                        link.width_now = read_trimmed(&r.join("current_link_width"))
                            .and_then(|s| s.parse().ok())
                            .or(link.width_now);
                    }

                    link
                },
                outputs: read_outputs(&dev),
            }
        }
        None => GpuDetail::default(),
    };

    // ---------- RAM ----------
    // Dos módulos DDR4 con sensor jc42, ordenados para que el orden sea estable
    let mut jc42_dirs: Vec<PathBuf> = chips
    .iter()
    .filter(|(name, _)| name.as_str() == "jc42")
    .map(|(_, dir)| dir.clone())
    .collect();
    jc42_dirs.sort();

    let module_temps_c: Vec<Option<f64>> = jc42_dirs
    .iter()
    .map(|dir| read_by_label(dir, "temp", "temp1").map(from_milli))
    .collect();

    let ram = ComponentStat {
        temp_c: module_temps_c
        .iter()
        .flatten()
        .copied()
        .reduce(f64::max),
        usage_pct: ram_usage(),
        power_w: None,
    };

    let mem = read_meminfo();

    let dmi_modules = read_dmi_memory().filter(|m| !m.is_empty());
    let channels = dmi_modules.as_deref().and_then(channel_mode);
    let module_count = dmi_modules
    .as_ref()
    .map(|m| m.len() as u32)
    .or_else(count_spd_modules);

    let ram_detail = RamDetail {
        clock_mhz: table_ref.and_then(|t| pm(t, PM_MEMCLK_FREQ)),
        used_gib: mem.map(|(total, avail)| (total - avail) / 1_048_576.0),
        total_gib: mem.map(|(total, _)| total / 1_048_576.0),
        module_temps_c,
        module_count,
        channels,
        modules: dmi_modules.unwrap_or_default(),
    };

    // ---------- NVMe ----------
    let io = read_nvme_io();

    let nvme = NvmeStat {
        temp_c: dir_of("nvme")
        .and_then(|d| read_by_label(&d, "temp", "Composite"))
        .map(from_milli),
        read_mbs: io.map(|(read, _, _)| read),
        write_mbs: io.map(|(_, write, _)| write),
        busy_pct: io.map(|(_, _, busy)| busy),
        model: read_trimmed(&Path::new(NVME_CTRL).join("model")),
        capacity_gb: read_f64(Path::new(NVME_SIZE))
        .map(|sectors| sectors * SECTOR_BYTES / 1_000_000_000.0),
        pcie: {
            let nvme_dev = Path::new(NVME_CTRL).join("device");
            read_pcie(&nvme_dev, parent_port(&nvme_dev))
        },
    };

    ComponentStatus {
        cpu,
        gpu,
        ram,
        nvme,
        cpu_detail,
        gpu_detail,
        ram_detail,
    }
}

#[tauri::command]
pub fn get_component_temps() -> ComponentStatus {
    read_component_status()
}

/// Hilo aparte que emite el estado cada segundo.
pub fn start_polling(app: AppHandle) {
    std::thread::spawn(move || loop {
        let status = read_component_status();

        if let Err(err) = app.emit(EVENT_NAME, status) {
            eprintln!("No se pudo emitir {EVENT_NAME}: {err}");
        }

        std::thread::sleep(POLL_INTERVAL);
    });
}
