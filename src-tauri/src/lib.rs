mod advanced;
mod sensors;
pub mod setup;
mod support;
mod timings;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
    .plugin(tauri_plugin_opener::init())
    .setup(|app| {
        sensors::start_polling(app.handle().clone());
        advanced::start_polling(app.handle().clone());
        Ok(())
    })
    .invoke_handler(tauri::generate_handler![
        greet,
        sensors::get_component_temps,
        support::get_support,
        timings::get_umc_dump,
        setup::get_setup_status,
        setup::run_setup
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
