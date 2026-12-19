//! Volcado de SOLO LECTURA de registros del controlador de memoria (UMC) por SMN.
//!
//! Con ryzen_smu, escribir 4 bytes en `smn` fija la dirección a leer; escribir
//! 8 bytes (dirección + valor) sería una ESCRITURA de registro. Esta herramienta
//! escribe siempre 4 bytes y nunca más.

use std::fs::OpenOptions;
use std::io::{Error, ErrorKind};
use std::os::unix::fs::FileExt;
use std::process::exit;

const SMN: &str = "/sys/kernel/ryzen_smu_drv/smn";

/// Base de cada canal del UMC (Zen 2 / Zen 3)
const CHANNEL_BASES: [u32; 2] = [0x0005_0000, 0x0015_0000];

/// Registros de cada canal que se vuelcan: 0x000..0x400 de 4 en 4, más la capacidad
const WINDOW_END: u32 = 0x400;
const EXTRA: [u32; 2] = [0xDF0, 0xDF4];

fn read_smn(file: &std::fs::File, addr: u32) -> std::io::Result<u32> {
    // Un único write de 4 bytes: solo fija la dirección que se va a leer
    let bytes = addr.to_le_bytes();

    if file.write_at(&bytes, 0)? != 4 {
        return Err(Error::new(ErrorKind::InvalidData, "escritura parcial"));
    }

    let mut out = [0u8; 4];
    file.read_exact_at(&mut out, 0)?;

    Ok(u32::from_le_bytes(out))
}

fn main() {
    let file = match OpenOptions::new().read(true).write(true).open(SMN) {
        Ok(f) => f,
        Err(e) => {
            eprintln!("No se puede abrir {SMN}: {e} (¿root? ¿módulo ryzen_smu cargado?)");
            exit(1);
        }
    };

    for (ch, base) in CHANNEL_BASES.iter().enumerate() {
        let mut offsets: Vec<u32> = (0..WINDOW_END).step_by(4).collect();
        offsets.extend(EXTRA);

        for off in offsets {
            let addr = base + off;

            match read_smn(&file, addr) {
                Ok(v) => println!("ch{ch} 0x{addr:06X} = 0x{v:08X}"),
                Err(e) => {
                    eprintln!("Error leyendo 0x{addr:06X}: {e}");
                    exit(2);
                }
            }
        }
    }
}
