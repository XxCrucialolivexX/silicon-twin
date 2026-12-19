use serde::Serialize;
use std::fs;

const UMC_FILE: &str = "/run/silicon-twin/umc.txt";
const MAX_LINES: usize = 2000;

/// Volcado de registros del UMC que dejó el servicio al arrancar el PC
#[derive(Serialize, Clone, Debug, Default)]
pub struct UmcDump {
    /// Líneas "chN 0xDIRECCION = 0xVALOR"
    pub lines: Vec<String>,
    /// false si el servicio no ha dejado el fichero
    pub found: bool,
}

/// Se llama una vez al abrir la app (y al pulsar "Releer").
/// Los timings no cambian hasta reiniciar el PC, así que no hay lectura periódica.
#[tauri::command]
pub fn get_umc_dump() -> UmcDump {
    let Ok(text) = fs::read_to_string(UMC_FILE) else {
        return UmcDump::default();
    };

    let lines = text
    .lines()
    .map(|l| l.trim().to_string())
    .filter(|l| !l.is_empty())
    .take(MAX_LINES)
    .collect();

    UmcDump { lines, found: true }
}
