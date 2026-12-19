use std::path::PathBuf;
use std::process::Command;

fn main() {
    // Compila el ayudante de solo lectura (tools/umc-dump.rs) y lo deja en OUT_DIR.
    // setup.rs lo incrusta en el programa con include_bytes!.
    let out_dir = PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR no definido"));
    let manifest = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR no definido"));

    let src = manifest.join("../tools/umc-dump.rs");
    let out = out_dir.join("umc-dump");

    println!("cargo:rerun-if-changed={}", src.display());

    let rustc = std::env::var("RUSTC").unwrap_or_else(|_| "rustc".into());

    let status = Command::new(rustc)
    .args(["-O", "--edition", "2021"])
    .arg(&src)
    .arg("-o")
    .arg(&out)
    .status()
    .expect("no se pudo ejecutar rustc para compilar umc-dump");

    assert!(status.success(), "falló la compilación de tools/umc-dump.rs");

    tauri_build::build();
}
