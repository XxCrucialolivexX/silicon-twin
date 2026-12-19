// Evita la ventana de consola extra en Windows en release. NO QUITAR.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Modos sin interfaz: se ejecutan como root (pkexec o sudo) y terminan
    let args: Vec<String> = std::env::args().collect();

    if args.iter().any(|a| a == "--setup") {
        std::process::exit(silicon_twin_ui_lib::setup::run_as_root());
    }

    if args.iter().any(|a| a == "--uninstall") {
        std::process::exit(silicon_twin_ui_lib::setup::uninstall_as_root());
    }

    silicon_twin_ui_lib::run()
}
