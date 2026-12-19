use serde::Serialize;
use std::fs;
use std::path::Path;
use std::sync::OnceLock;

const CPUINFO: &str = "/proc/cpuinfo";
const SMU_DIR: &str = "/sys/kernel/ryzen_smu_drv";
const PM_TABLE_VERSION: &str = "/sys/kernel/ryzen_smu_drv/pm_table_version";
const I2C_ROOT: &str = "/sys/bus/i2c/devices";

// Única combinación comprobada: Ryzen 5000 "Vermeer" con DDR4
const VERIFIED_FAMILY: u32 = 25;
const VERIFIED_MODEL: u32 = 33;

// Única versión de la tabla PM de la que se conocen los offsets
const KNOWN_PM_VERSION: u32 = 0x0038_0905;

/// Cuánto se puede confiar en una función en este equipo
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Tier {
    /// Comprobado en este mismo hardware
    Verified,
    /// Se puede leer, pero solo está comprobado en otro hardware
    Experimental,
    /// No se lee: no hay datos fiables de cómo hacerlo
    #[default]
    Unsupported,
}

/// Qué soporta esta app en el equipo actual
#[derive(Serialize, Clone, Debug, Default)]
pub struct Support {
    pub vendor_amd: bool,
    pub cpu_name: Option<String>,
    pub family: Option<u32>,
    pub model: Option<u32>,
    /// Generación aproximada deducida de la familia
    pub generation: Option<String>,
    pub pm_version: Option<u32>,
    /// Some(true) = DDR4, Some(false) = DDR5, None = no se ha podido saber
    pub ddr4: Option<bool>,
    pub smu_loaded: bool,
    pub verified_cpu: bool,
    /// Límites, voltajes y potencias de la tabla PM
    pub pm: Tier,
    /// Timings del controlador de memoria (UMC)
    pub umc: Tier,
}

struct CpuId {
    vendor: Option<String>,
    name: Option<String>,
    family: Option<u32>,
    model: Option<u32>,
}

static CPU: OnceLock<CpuId> = OnceLock::new();
static PM_VERSION: OnceLock<u32> = OnceLock::new();

fn read_cpu() -> CpuId {
    let mut id = CpuId {
        vendor: None,
        name: None,
        family: None,
        model: None,
    };

    let Ok(text) = fs::read_to_string(CPUINFO) else {
        return id;
    };

    for line in text.lines() {
        let Some((key, value)) = line.split_once(':') else {
            continue;
        };

        let value = value.trim();

        match key.trim() {
            "vendor_id" if id.vendor.is_none() => id.vendor = Some(value.to_string()),
            "model name" if id.name.is_none() => id.name = Some(value.to_string()),
            "cpu family" if id.family.is_none() => id.family = value.parse().ok(),
            "model" if id.model.is_none() => id.model = value.parse().ok(),
            _ => {}
        }
    }

    id
}

fn cpu() -> &'static CpuId {
    CPU.get_or_init(read_cpu)
}

fn generation(family: Option<u32>) -> Option<String> {
    let text = match family? {
        23 => "Zen 1 a Zen 2 (Ryzen 1000 a 3000, aprox.)",
        25 => "Zen 3 o Zen 4 (Ryzen 5000 o 7000, aprox.)",
        26 => "Zen 5 (Ryzen 9000, aprox.)",
        _ => return None,
    };

    Some(text.to_string())
}

/// pm_table_version es un número BINARIO (little-endian), no texto.
/// Se guarda tras la primera lectura correcta: la versión no cambia.
fn read_pm_version() -> Option<u32> {
    if let Some(v) = PM_VERSION.get() {
        return Some(*v);
    }

    let bytes = fs::read(PM_TABLE_VERSION).ok()?;
    let arr: [u8; 4] = bytes.get(0..4)?.try_into().ok()?;
    let version = u32::from_le_bytes(arr);

    let _ = PM_VERSION.set(version);

    Some(version)
}

/// ee1004 = SPD de DDR4; spd5118 = SPD de DDR5
fn detect_ddr4() -> Option<bool> {
    let entries = fs::read_dir(I2C_ROOT).ok()?;

    let mut ee1004 = false;
    let mut spd5118 = false;

    for entry in entries.flatten() {
        let name = fs::read_to_string(entry.path().join("name")).ok();

        match name.as_deref().map(str::trim) {
            Some("ee1004") => ee1004 = true,
            Some("spd5118") => spd5118 = true,
            _ => {}
        }
    }

    if ee1004 {
        Some(true)
    } else if spd5118 {
        Some(false)
    } else {
        None
    }
}

/// La tabla PM se lee en cualquier procesador cuya tabla tenga la versión conocida
pub fn pm_table_supported() -> bool {
    read_pm_version() == Some(KNOWN_PM_VERSION)
}

pub fn support() -> Support {
    let c = cpu();

    let vendor_amd = c.vendor.as_deref() == Some("AuthenticAMD");
    let verified_cpu =
    vendor_amd && c.family == Some(VERIFIED_FAMILY) && c.model == Some(VERIFIED_MODEL);

    let smu_loaded = Path::new(SMU_DIR).exists();
    let pm_version = read_pm_version();

    // Vermeer solo existe con DDR4: si no se detecta el SPD, se asume
    let ddr4 = detect_ddr4().or(if verified_cpu { Some(true) } else { None });

    let pm = if pm_version == Some(KNOWN_PM_VERSION) {
        if verified_cpu {
            Tier::Verified
        } else {
            Tier::Experimental
        }
    } else {
        Tier::Unsupported
    };

    // Los timings usan el mapa de registros de Zen 3 con DDR4. En Zen 1 y 2
    // (familia 23) y en otras Zen 3 (familia 25 con DDR4) es experimental.
    // Zen 4 (familia 25) y Zen 5 usan DDR5, que tiene otro formato: no se lee.
    let umc = if !smu_loaded || ddr4 != Some(true) {
        Tier::Unsupported
    } else if verified_cpu {
        Tier::Verified
    } else if vendor_amd && matches!(c.family, Some(23) | Some(25)) {
        Tier::Experimental
    } else {
        Tier::Unsupported
    };

    Support {
        vendor_amd,
        cpu_name: c.name.clone(),
        family: c.family,
        model: c.model,
        generation: generation(c.family),
        pm_version,
        ddr4,
        smu_loaded,
        verified_cpu,
        pm,
        umc,
    }
}

#[tauri::command]
pub fn get_support() -> Support {
    support()
}
