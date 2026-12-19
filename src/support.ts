import { invoke } from "@tauri-apps/api/core";

export type Tier = "verified" | "experimental" | "unsupported";

export interface Support {
    vendor_amd: boolean;
    cpu_name: string | null;
    family: number | null;
    model: number | null;
    generation: string | null;
    pm_version: number | null;
    ddr4: boolean | null;
    smu_loaded: boolean;
    verified_cpu: boolean;
    pm: Tier;
    umc: Tier;
}

/// null si no se ejecuta dentro de Tauri o falla la consulta
export async function loadSupport(): Promise<Support | null> {
    if (!("__TAURI_INTERNALS__" in window)) return null;

    try {
        return await invoke<Support>("get_support");
    } catch (error) {
        console.error("No se pudo consultar el soporte del equipo:", error);
        return null;
    }
}

export function describeCpu(s: Support): string {
    const parts = [
        s.cpu_name ?? "CPU desconocida",
        `familia ${s.family ?? "?"}`,
        `modelo ${s.model ?? "?"}`,
    ];

    if (s.generation) parts.push(s.generation);

    return parts.join(", ");
}

/// Por qué no se leen los timings en este equipo
export function umcReason(s: Support): string {
    if (!s.vendor_amd) {
        return "esta app está pensada para procesadores AMD Ryzen.";
    }

    if (!s.smu_loaded) {
        return "falta el módulo ryzen_smu, necesario para leer los registros del controlador de memoria.";
    }

    if (s.ddr4 === false) {
        return "los timings de DDR5 (Ryzen 7000 y 9000) todavía no están implementados.";
    }

    if (s.ddr4 === null) {
        return "no se ha detectado el tipo de memoria (¿está cargado el módulo ee1004?).";
    }

    return "esta generación de procesador todavía no está soportada.";
}

/// Avisos que se muestran arriba de la vista avanzada
function notices(s: Support): string[] {
    const list: string[] = [];

    if (!s.vendor_amd) {
        list.push(
            "Esta app está pensada para procesadores AMD Ryzen. En tu equipo solo funcionan los sensores genéricos del sistema."
        );
        return list;
    }

    if (!s.verified_cpu) {
        list.push(
            `Compatibilidad experimental: la app solo se ha comprobado en Ryzen 5000 "Vermeer" (familia 25, modelo 33). Tu equipo: ${describeCpu(s)}. Los sensores genéricos (temperaturas, uso, relojes, GPU, NVMe y RAM) funcionan en cualquier Ryzen, pero lo que depende del procesador puede mostrar valores incorrectos.`
        );
    }

    if (!s.smu_loaded) {
        list.push(
            "El módulo ryzen_smu no está cargado: sin él no hay límites PBO, voltajes del Ryzen ni timings de memoria."
        );
    } else if (s.pm === "unsupported") {
        const version =
        s.pm_version === null
        ? "desconocida"
        : `0x${s.pm_version.toString(16).toUpperCase()}`;

        list.push(
            `Tu procesador usa una tabla PM de versión ${version}, que todavía no está soportada: no se muestran límites, voltajes ni potencias del Ryzen. Puedes ayudar a añadirla (consulta el README del proyecto).`
        );
    }

    if (s.smu_loaded && s.umc === "unsupported") {
        list.push(`Timings de memoria no disponibles: ${umcReason(s)}`);
    }

    return list;
}

/// Aviso al principio de la vista avanzada si algo no está verificado en este equipo
export function createSupportBanner(): void {
    const root = document.getElementById("adv-root");

    if (!root) return;

    const banner = document.createElement("div");

    Object.assign(banner.style, {
        display: "none",
        margin: "0 0 14px",
        padding: "10px 14px",
        border: "1px solid #8a6d1d",
        borderRadius: "6px",
        background: "#2a2310",
        lineHeight: "1.5",
    });

    // Justo debajo de la barra superior
    root.insertBefore(banner, root.children[1] ?? null);

    void loadSupport().then((s) => {
        if (!s) return;

        const list = notices(s);

        if (list.length === 0) return;

        banner.replaceChildren(
            ...list.map((text) => {
                const p = document.createElement("div");
                p.style.margin = "2px 0";
                p.textContent = text;
                return p;
            })
        );

        banner.style.display = "";
    });
}
