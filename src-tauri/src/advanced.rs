use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const EVENT_NAME: &str = "advanced-data";
const POLL_INTERVAL: Duration = Duration::from_millis(1000);
const HWMON_ROOT: &str = "/sys/class/hwmon";
const PM_TABLE: &str = "/sys/kernel/ryzen_smu_drv/pm_table";
const PM_TABLE_SIZE: &str = "/sys/kernel/ryzen_smu_drv/pm_table_size";
const PM_TABLE_BYTES: u32 = 1488;
const MAX_INDEX: u32 = 64;

// pm_table versión 0x380905: límites y valores actuales (definición de ryzen_monitor)
const PM_PPT_LIMIT: usize = 0;
const PM_PPT_VALUE: usize = 1;
const PM_TDC_LIMIT: usize = 2;
const PM_TDC_VALUE: usize = 3;
const PM_THM_LIMIT: usize = 4;
const PM_THM_VALUE: usize = 5;
const PM_EDC_LIMIT: usize = 8;
const PM_EDC_VALUE: usize = 9;
const PM_VID_LIMIT: usize = 10;
const PM_VID_VALUE: usize = 11;

/// Un límite del procesador y su valor actual
#[derive(Serialize, Clone, Debug, Default)]
pub struct Limit {
    pub limit: Option<f64>,
    pub value: Option<f64>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct CpuLimits {
    pub ppt_w: Limit,
    pub tdc_a: Limit,
    pub edc_a: Limit,
    pub thm_c: Limit,
    pub vid_v: Limit,
}

#[derive(Serialize, Clone, Debug)]
pub struct Fan {
    pub name: String,
    pub rpm: f64,
}

#[derive(Serialize, Clone, Debug)]
pub struct BoardTemp {
    pub name: String,
    pub temp_c: f64,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct GpuExtra {
    pub fan_rpm: Option<f64>,
    pub power_cap_w: Option<f64>,
    pub power_cap_max_w: Option<f64>,
    pub power_cap_default_w: Option<f64>,
    pub vram_used_mib: Option<f64>,
    pub vram_total_mib: Option<f64>,
    pub mem_busy_pct: Option<f64>,
    pub temp_crit_c: Option<f64>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct AdvancedData {
    pub cpu_limits: CpuLimits,
    pub fans: Vec<Fan>,
    pub board_temps: Vec<BoardTemp>,
    pub gpu: GpuExtra,
}

fn read_trimmed(path: &Path) -> Option<String> {
    fs::read_to_string(path).ok().map(|s| s.trim().to_string())
}

fn read_f64(path: &Path) -> Option<f64> {
    read_trimmed(path)?.parse().ok()
}

/// Directorio hwmon cuyo fichero `name` coincide
fn find_hwmon(name: &str) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = fs::read_dir(HWMON_ROOT)
    .ok()?
    .flatten()
    .map(|e| e.path())
    .filter(|p| read_trimmed(&p.join("name")).as_deref() == Some(name))
    .collect();

    dirs.sort();
    dirs.into_iter().next()
}

/// pm_table_size es un número BINARIO (little-endian). Solo se usa la tabla
/// si tiene el tamaño de la versión 0x380905 (1488 bytes).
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

fn pm(table: &[u8], index: usize) -> Option<f64> {
    let chunk = table.get(index * 4..index * 4 + 4)?;
    let value = f32::from_le_bytes(chunk.try_into().ok()?) as f64;

    value.is_finite().then_some(value)
}

/// Límite + valor. Si el límite es 0 (la tabla no lo informa), ambos quedan en None.
fn limit(table: Option<&[u8]>, limit_idx: usize, value_idx: usize) -> Limit {
    let lim = table.and_then(|t| pm(t, limit_idx)).filter(|v| *v > 0.0);

    let value = if lim.is_some() {
        table.and_then(|t| pm(t, value_idx))
    } else {
        None
    };

    Limit { limit: lim, value }
}

/// Ventiladores del chip de la placa que giran (RPM > 0)
fn read_fans(dir: &Path) -> Vec<Fan> {
    (1..=7u32)
    .filter_map(|i| {
        let rpm = read_f64(&dir.join(format!("fan{i}_input")))?;

        (rpm > 0.0).then(|| Fan {
            name: format!("Ventilador {i}"),
                         rpm,
        })
    })
    .collect()
}

/// Solo SYSTIN y CPUTIN: el resto de entradas de temperatura del chip
/// tienen valores que parecen de pines sin conectar.
fn read_board_temps(dir: &Path) -> Vec<BoardTemp> {
    (1..=MAX_INDEX)
    .filter_map(|i| {
        let label = read_trimmed(&dir.join(format!("temp{i}_label")))?;

        if label != "SYSTIN" && label != "CPUTIN" {
            return None;
        }

        let milli = read_f64(&dir.join(format!("temp{i}_input")))?;

        Some(BoardTemp {
            name: label,
            temp_c: milli / 1000.0,
        })
    })
    .collect()
}

fn read_gpu_extra(dir: &Path) -> GpuExtra {
    let dev = dir.join("device");

    let micro_to_w = |v: f64| v / 1_000_000.0;
    let to_mib = |bytes: f64| bytes / 1_048_576.0;

    GpuExtra {
        fan_rpm: read_f64(&dir.join("fan1_input")),
        power_cap_w: read_f64(&dir.join("power1_cap")).map(micro_to_w),
        power_cap_max_w: read_f64(&dir.join("power1_cap_max")).map(micro_to_w),
        power_cap_default_w: read_f64(&dir.join("power1_cap_default")).map(micro_to_w),
        vram_used_mib: read_f64(&dev.join("mem_info_vram_used")).map(to_mib),
        vram_total_mib: read_f64(&dev.join("mem_info_vram_total")).map(to_mib),
        mem_busy_pct: read_f64(&dev.join("mem_busy_percent")),
        temp_crit_c: read_f64(&dir.join("temp1_crit")).map(|m| m / 1000.0),
    }
}

pub fn read_advanced() -> AdvancedData {
    let table = read_pm_table();
    let t = table.as_deref();

    let cpu_limits = CpuLimits {
        ppt_w: limit(t, PM_PPT_LIMIT, PM_PPT_VALUE),
        tdc_a: limit(t, PM_TDC_LIMIT, PM_TDC_VALUE),
        edc_a: limit(t, PM_EDC_LIMIT, PM_EDC_VALUE),
        thm_c: limit(t, PM_THM_LIMIT, PM_THM_VALUE),
        vid_v: limit(t, PM_VID_LIMIT, PM_VID_VALUE),
    };

    let nct = find_hwmon("nct6798");
    let gpu = find_hwmon("amdgpu");

    AdvancedData {
        cpu_limits,
        fans: nct.as_deref().map(read_fans).unwrap_or_default(),
        board_temps: nct.as_deref().map(read_board_temps).unwrap_or_default(),
        gpu: gpu.as_deref().map(read_gpu_extra).unwrap_or_default(),
    }
}

/// Hilo aparte que emite los datos avanzados cada segundo.
pub fn start_polling(app: AppHandle) {
    std::thread::spawn(move || loop {
        let data = read_advanced();

        if let Err(err) = app.emit(EVENT_NAME, data) {
            eprintln!("No se pudo emitir {EVENT_NAME}: {err}");
        }

        std::thread::sleep(POLL_INTERVAL);
    });
}
