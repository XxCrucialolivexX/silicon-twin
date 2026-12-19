//! Instalación y actualización de los componentes del sistema.
//! Solo se ejecuta como root, con `--setup` o `--uninstall`.
//! Es idempotente: cada pieza solo se escribe o se instala si falta o ha cambiado.

use serde::Serialize;
use std::fs::{self, File};
use std::io::Write;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Ayudante de solo lectura (tools/umc-dump.rs), compilado por build.rs
const HELPER: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/umc-dump"));

/// Fuentes de ryzen_smu: se copian a /usr/src y se instalan con DKMS
const RYZEN_SMU_TAR: &[u8] = include_bytes!("../vendor/ryzen_smu.tar.gz");

const SMU_DIR: &str = "/sys/kernel/ryzen_smu_drv";
const DMI_TABLE: &str = "/sys/firmware/dmi/tables/DMI";
const UMC_OUTPUT: &str = "/run/silicon-twin/umc.txt";

const LIB_DIR: &str = "/usr/local/lib/silicon-twin";
const HELPER_PATH: &str = "/usr/local/lib/silicon-twin/umc-dump";
const SCRIPT_PATH: &str = "/usr/local/lib/silicon-twin/umc-service.sh";
const UNIT_PATH: &str = "/etc/systemd/system/silicon-twin-umc.service";
const MODULES_PATH: &str = "/etc/modules-load.d/silicon-twin.conf";
const TMPFILES_PATH: &str = "/etc/tmpfiles.d/silicon-twin-dmi.conf";

/// Ficheros de la instalación manual anterior, que se retiran al migrar
const LEGACY: [&str; 3] = [
    "/usr/local/bin/silicon-twin-umc.sh",
"/usr/local/bin/umc-dump",
"/etc/tmpfiles.d/dmi-lectura.conf",
];

const SERVICE_SCRIPT: &str = r#"#!/bin/sh
# Silicon Twin: vuelca los registros del controlador de memoria al arrancar (solo lectura).
# Solo CPUs AMD de la era DDR4 (familias 23 y 25) con memoria DDR4 (SPD ee1004).
grep -q AuthenticAMD /proc/cpuinfo || exit 0
fam=$(grep -m1 "^cpu family" /proc/cpuinfo | cut -d: -f2 | tr -d " ")
[ "$fam" = "23" ] || [ "$fam" = "25" ] || exit 0
grep -qs ee1004 /sys/bus/i2c/devices/*/name || exit 0

OUT=/run/silicon-twin
/usr/local/lib/silicon-twin/umc-dump > "$OUT/umc.tmp" || exit 1
chmod 644 "$OUT/umc.tmp"
mv "$OUT/umc.tmp" "$OUT/umc.txt"
"#;

const UNIT: &str = r#"[Unit]
Description=Silicon Twin: volcado de registros UMC (solo lectura, una vez al arrancar)
After=systemd-modules-load.service
ConditionPathExists=/sys/kernel/ryzen_smu_drv/smn

[Service]
Type=oneshot
RemainAfterExit=yes
RuntimeDirectory=silicon-twin
RuntimeDirectoryMode=0755
RuntimeDirectoryPreserve=yes
ExecStart=/usr/local/lib/silicon-twin/umc-service.sh
ProtectHome=true
NoNewPrivileges=true
PrivateNetwork=true

[Install]
WantedBy=multi-user.target
"#;

/// ryzen_smu (módulo principal), jc42 (temperatura de la RAM) y ee1004 (SPD)
const MODULES: &str = "ryzen_smu\njc42\nee1004\n";

// ======================================================
// Utilidades
// ======================================================

fn say(tag: &str, msg: &str) {
    println!("[{tag}] {msg}");
}

fn run(program: &str, args: &[&str]) -> bool {
    match Command::new(program)
    .args(args)
    .env("DEBIAN_FRONTEND", "noninteractive")
    .status()
    {
        Ok(status) => status.success(),
        Err(e) => {
            eprintln!("[error] no se pudo ejecutar {program}: {e}");
            false
        }
    }
}

/// Salida de un comando; None si falla o no existe
fn output(program: &str, args: &[&str]) -> Option<String> {
    let out = Command::new(program).args(args).output().ok()?;

    out.status
    .success()
    .then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
}

fn have(cmd: &str) -> bool {
    let script = format!("command -v {cmd} >/dev/null 2>&1");

    Command::new("sh")
    .arg("-c")
    .arg(script)
    .status()
    .map(|s| s.success())
    .unwrap_or(false)
}

fn is_root() -> bool {
    output("id", &["-u"]).as_deref() == Some("0")
}

fn has_systemd() -> bool {
    Path::new("/run/systemd/system").exists()
}

/// Escribe el fichero solo si no existe o su contenido es distinto.
/// Devuelve true si ha cambiado algo. Se escribe en un temporal y se renombra,
/// así nunca queda un fichero a medias.
fn write_if_changed(path: &str, content: &[u8], mode: u32) -> std::io::Result<bool> {
    let target = Path::new(path);

    if fs::read(target).ok().as_deref() == Some(content) {
        fs::set_permissions(target, fs::Permissions::from_mode(mode))?;
        return Ok(false);
    }

    if let Some(dir) = target.parent() {
        fs::create_dir_all(dir)?;
    }

    let tmp = format!("{path}.new");

    {
        let mut file = File::create(&tmp)?;
        file.write_all(content)?;
    }

    fs::set_permissions(&tmp, fs::Permissions::from_mode(mode))?;
    fs::rename(&tmp, target)?;

    Ok(true)
}

/// Usuario que lanzó la instalación (pkexec o sudo lo indican con una variable)
fn invoking_uid() -> Option<String> {
    std::env::var("PKEXEC_UID")
    .or_else(|_| std::env::var("SUDO_UID"))
    .ok()
    .filter(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit()))
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Family {
    Arch,
    Debian,
    Fedora,
    Other,
}

fn family() -> Family {
    let text = fs::read_to_string("/etc/os-release").unwrap_or_default();
    let mut ids: Vec<String> = Vec::new();

    for line in text.lines() {
        if let Some(v) = line
            .strip_prefix("ID=")
            .or_else(|| line.strip_prefix("ID_LIKE="))
            {
                ids.extend(
                    v.trim_matches('"')
                    .split_whitespace()
                    .map(|s| s.to_lowercase()),
                );
            }
    }

    let has = |names: &[&str]| ids.iter().any(|i| names.contains(&i.as_str()));

    if has(&["arch", "cachyos", "manjaro", "endeavouros"]) {
        Family::Arch
    } else if has(&["debian", "ubuntu"]) {
        Family::Debian
    } else if has(&["fedora", "rhel", "centos"]) {
        Family::Fedora
    } else {
        Family::Other
    }
}

// ======================================================
// ryzen_smu (módulo del kernel, con DKMS)
// ======================================================

/// dkms, un compilador y las cabeceras del kernel en ejecución
fn ensure_build_deps() -> Result<(), String> {
    let release =
    output("uname", &["-r"]).ok_or_else(|| "could not read the kernel version".to_string())?;

    let headers_dir = format!("/lib/modules/{release}/build");

    let tools_ok = have("dkms") && have("make") && have("gcc");

    if tools_ok && Path::new(&headers_dir).exists() {
        return Ok(());
    }

    say("..", "Installing build dependencies for the module (dkms, compiler and kernel headers)");

    let ok = match family() {
        Family::Arch => {
            // El paquete de cabeceras se llama <pkgbase del kernel>-headers
            let pkgbase = fs::read_to_string(format!("/usr/lib/modules/{release}/pkgbase"))
            .map(|s| s.trim().to_string())
            .map_err(|_| "could not identify the kernel package (pkgbase)".to_string())?;

            let headers = format!("{pkgbase}-headers");

            run(
                "pacman",
                &["-S", "--needed", "--noconfirm", "dkms", "base-devel", headers.as_str()],
            )
        }

        Family::Debian => {
            let headers = format!("linux-headers-{release}");

            run(
                "apt-get",
                &["install", "-y", "dkms", "build-essential", headers.as_str()],
            )
        }

        Family::Fedora => {
            let devel = format!("kernel-devel-{release}");

            run("dnf", &["install", "-y", "dkms", "gcc", "make", devel.as_str()])
        }

        Family::Other => {
            return Err(
                "unrecognized distribution: install dkms, a compiler, make and your kernel headers manually, then rerun the installation".to_string(),
            );
        }
    };

    if !ok {
        return Err("could not install dependencies".to_string());
    }

    if !Path::new(&headers_dir).exists() {
        return Err(format!(
            "kernel headers are still missing ({headers_dir}): install the ones for your specific kernel"
        ));
    }

    Ok(())
}

/// Descomprime las fuentes en /usr/src y devuelve el nombre de la carpeta
fn extract_source() -> Result<String, String> {
    // /run solo es escribible por root: no hay riesgo de que otro usuario toque el fichero
    let tmp = format!("/run/silicon-twin-ryzen-smu-{}.tar.gz", std::process::id());

    fs::write(&tmp, RYZEN_SMU_TAR).map_err(|e| e.to_string())?;

    let top = output("tar", &["-tzf", tmp.as_str()]).and_then(|listing| {
        listing
        .lines()
        .next()
        .map(|l| l.trim_start_matches("./").split('/').next().unwrap_or("").to_string())
    });

    // --no-same-owner: los ficheros pasan a ser de root, no del usuario que creó el tar
    let ok = top.is_some()
    && run(
        "tar",
        &["-xzf", tmp.as_str(), "--no-same-owner", "-C", "/usr/src"],
    );

    let _ = fs::remove_file(&tmp);

    if !ok {
        return Err("could not extract ryzen_smu sources".to_string());
    }

    top.filter(|d| {
        !d.is_empty()
        && d.contains('-')
        && d.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c))
    })
    .ok_or_else(|| "ryzen_smu source package has an unexpected format".to_string())
}

fn install_ryzen_smu() -> Result<(), String> {
    let loaded = || Path::new(SMU_DIR).exists();

    if loaded() {
        say("ok", "ryzen_smu is already loaded: leaving it untouched");
        return Ok(());
    }

    // Puede estar instalado y simplemente sin cargar
    let _ = run("modprobe", &["ryzen_smu"]);

    if loaded() {
        say("ok", "ryzen_smu was installed: loaded");
        return Ok(());
    }

    if let Some(state) = output("mokutil", &["--sb-state"]) {
        if state.to_lowercase().contains("enabled") {
            say(
                "warn",
                "Secure Boot is enabled: an unsigned module will not load. You need to sign it (MOK) or disable Secure Boot.",
            );
        }
    }

    ensure_build_deps()?;

    let dir = extract_source()?;

    // La carpeta se llama <módulo>-<versión>
    let (name, version) = dir
    .split_once('-')
    .ok_or_else(|| "unexpected source folder name".to_string())?;

    say("..", &format!("Installing {name} {version} with DKMS (may take a minute)"));

    // Si ya estaba añadido, dkms da error: no importa
    let _ = run("dkms", &["add", "-m", name, "-v", version]);

    if !run("dkms", &["install", "-m", name, "-v", version]) {
        return Err(
            "DKMS could not build or install ryzen_smu (see the output above)".to_string(),
        );
    }

    let _ = run("depmod", &["-a"]);

    if !run("modprobe", &["ryzen_smu"]) {
        return Err(
            "ryzen_smu was installed but could not be loaded (Secure Boot or kernel lockdown mode?)"
            .to_string(),
        );
    }

    say("ok", "ryzen_smu installed and loaded");

    Ok(())
}

// ======================================================
// Servicio de arranque (volcado de timings)
// ======================================================

fn install_service() -> Result<(), String> {
    let e = |err: std::io::Error| err.to_string();

    let helper = write_if_changed(HELPER_PATH, HELPER, 0o755).map_err(e)?;
    let script = write_if_changed(SCRIPT_PATH, SERVICE_SCRIPT.as_bytes(), 0o755).map_err(e)?;
    let unit = write_if_changed(UNIT_PATH, UNIT.as_bytes(), 0o644).map_err(e)?;
    let modules = write_if_changed(MODULES_PATH, MODULES.as_bytes(), 0o644).map_err(e)?;

    say(
        if helper || script || unit || modules { "ok" } else { "ok" },
            if helper || script || unit || modules {
                "Helper and service installed or updated"
            } else {
                "Helper and service up to date: no changes"
            },
    );

    // Módulos opcionales: temperatura de la RAM (jc42) y SPD (ee1004). Si faltan, no es grave.
    let _ = run("modprobe", &["-a", "jc42", "ee1004"]);

    if !has_systemd() {
        say("warn", "systemd not detected: boot-time timing dump is not configured.");
        return Ok(());
    }

    let changed = helper || script || unit;

    if changed {
        let _ = run("systemctl", &["daemon-reload"]);
    }

    let enabled = output("systemctl", &["is-enabled", "silicon-twin-umc.service"]).is_some();

    if !enabled {
        let _ = run("systemctl", &["enable", "silicon-twin-umc.service"]);
    }

    if changed || !Path::new(UMC_OUTPUT).exists() {
        let _ = run("systemctl", &["restart", "silicon-twin-umc.service"]);
    }

    Ok(())
}

// ======================================================
// Permiso de lectura de la tabla DMI (canales de la RAM)
// ======================================================

fn install_dmi_rule() -> Result<(), String> {
    let Some(uid) = invoking_uid() else {
        say("warn", "Could not determine which user launched the installation: DMI table access is not granted (RAM channels will show no data).");
        return Ok(());
    };

    let group = output("id", &["-gn", uid.as_str()]).filter(|g| {
        !g.is_empty() && g.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c))
    });

    let Some(group) = group else {
        say("warn", "Could not determine the user group: DMI table access is not granted.");
        return Ok(());
    };

    let line = format!("z {DMI_TABLE} 0440 root {group} -\n");

    write_if_changed(TMPFILES_PATH, line.as_bytes(), 0o644).map_err(|e| e.to_string())?;

    // Se aplica siempre: sysfs olvida los permisos al reiniciar
    let _ = run("systemd-tmpfiles", &["--create", TMPFILES_PATH]);

    say("ok", &format!("DMI table readable for group {group}"));

    Ok(())
}

// ======================================================
// Puntos de entrada (--setup y --uninstall)
// ======================================================

fn remove_legacy() {
    for path in LEGACY {
        if Path::new(path).exists() && fs::remove_file(path).is_ok() {
            say("ok", &format!("Removed legacy manual-install file: {path}"));
        }
    }
}

pub fn run_as_root() -> i32 {
    if !is_root() {
        eprintln!("[error] --setup must be run as root (pkexec or sudo)");
        return 1;
    }

    if !fs::read_to_string("/proc/cpuinfo")
        .unwrap_or_default()
        .contains("AuthenticAMD")
        {
            say("warn", "Not an AMD processor: nothing to install.");
            return 0;
        }

        remove_legacy();

    let steps: [(&str, fn() -> Result<(), String>); 3] = [
        ("ryzen_smu", install_ryzen_smu),
        ("timing service", install_service),
        ("DMI table permission", install_dmi_rule),
    ];

    let mut failed = false;

    for (label, step) in steps {
        if let Err(err) = step() {
            eprintln!("[error] {label}: {err}");
            failed = true;
        }
    }

    if failed {
        eprintln!("[error] Installation finished with errors.");
        1
    } else {
        say("ok", "Installation complete. Restart the app and click \"Reload\" in the timings panel.");
        0
    }
}

pub fn uninstall_as_root() -> i32 {
    if !is_root() {
        eprintln!("[error] --uninstall must be run as root (pkexec or sudo)");
        return 1;
    }

    if has_systemd() {
        let _ = run("systemctl", &["disable", "--now", "silicon-twin-umc.service"]);
    }

    for path in [UNIT_PATH, SCRIPT_PATH, HELPER_PATH, MODULES_PATH, TMPFILES_PATH] {
        if fs::remove_file(path).is_ok() {
            say("ok", &format!("Removed {path}"));
        }
    }

    let _ = fs::remove_dir(LIB_DIR);

    if has_systemd() {
        let _ = run("systemctl", &["daemon-reload"]);
    }

    say(
        "ok",
        "ryzen_smu is not uninstalled because other programs may use it. To remove it: dkms remove ryzen_smu/<version> --all",
    );

    0
}

// ======================================================
// Estado y botón de la interfaz (como usuario normal)
// ======================================================

#[derive(Serialize, Clone, Debug)]
pub struct SetupItem {
    pub id: String,
    pub label: String,
    pub ok: bool,
}

#[tauri::command]
pub fn get_setup_status() -> Vec<SetupItem> {
    let item = |id: &str, label: &str, ok: bool| SetupItem {
        id: id.to_string(),
        label: label.to_string(),
        ok,
    };

    // El servicio está al día si el ayudante instalado es idéntico al incluido en la app
    let helper_current = fs::read(HELPER_PATH).ok().as_deref() == Some(HELPER);

    vec![
        item(
            "ryzen_smu",
             "ryzen_smu kernel module",
             Path::new(SMU_DIR).exists(),
        ),
        item(
            "service",
             "Memory timing service (installed and up to date)",
             helper_current && Path::new(UNIT_PATH).exists(),
        ),
        item(
            "dmi",
             "DMI table read permission (RAM channels)",
             File::open(DMI_TABLE).is_ok(),
        ),
    ]
}

/// Lanza la instalación con permisos de administrador (pide la contraseña)
#[tauri::command]
pub async fn run_setup() -> Result<String, String> {
    let result = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        // Dentro de un AppImage, APPIMAGE apunta al fichero .AppImage
        let exe: PathBuf = std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .or_else(|| std::env::current_exe().ok())
        .ok_or_else(|| "could not locate the executable".to_string())?;

        // Como AppImage solo se eleva a root un fichero de root y no escribible por otros:
        // si no, cualquier programa del usuario podría sustituirlo y obtener root.
        if std::env::var_os("APPIMAGE").is_some() {
            use std::os::unix::fs::MetadataExt;

            let meta = fs::metadata(&exe).map_err(|e| e.to_string())?;

            if meta.uid() != 0 || meta.mode() & 0o022 != 0 {
                return Err(
                    "For security, installation is only launched from the system-installed app (/opt/silicon-twin). Install it with packaging/install.sh and open it from the menu.".to_string(),
                );
            }
        }

        let out = Command::new("pkexec")
        .arg(&exe)
        .arg("--setup")
        .output()
        .map_err(|e| format!("could not run pkexec: {e}"))?;

        let text = format!(
            "{}{}",
            String::from_utf8_lossy(&out.stdout),
                           String::from_utf8_lossy(&out.stderr)
        );

        if out.status.success() {
            Ok(text)
        } else {
            Err(text)
        }
    })
    .await
    .map_err(|e| e.to_string())?;

    result
}
