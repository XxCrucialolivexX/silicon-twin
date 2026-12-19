import { listen } from "@tauri-apps/api/event";

export interface Limit {
    limit: number | null;
    value: number | null;
}

export interface CpuLimits {
    ppt_w: Limit;
    tdc_a: Limit;
    edc_a: Limit;
    thm_c: Limit;
    vid_v: Limit;
}

export interface Fan {
    name: string;
    rpm: number;
}

export interface BoardTemp {
    name: string;
    temp_c: number;
}

export interface GpuExtra {
    fan_rpm: number | null;
    power_cap_w: number | null;
    power_cap_max_w: number | null;
    power_cap_default_w: number | null;
    vram_used_mib: number | null;
    vram_total_mib: number | null;
    mem_busy_pct: number | null;
    temp_crit_c: number | null;
}

export interface AdvancedData {
    cpu_limits: CpuLimits;
    fans: Fan[];
    board_temps: BoardTemp[];
    gpu: GpuExtra;
}

const EVENT_NAME = "advanced-data";

type Listener = (data: AdvancedData) => void;

const listeners = new Set<Listener>();
let latest: AdvancedData | null = null;
let started = false;

export function onAdvanced(listener: Listener): () => void {
    listeners.add(listener);

    if (latest) listener(latest);

    return () => {
        listeners.delete(listener);
    };
}

export async function startAdvanced(): Promise<void> {
    if (started) return;
    started = true;

    if (!("__TAURI_INTERNALS__" in window)) {
        console.warn("Datos avanzados desactivados: no se ejecuta dentro de Tauri.");
        return;
    }

    await listen<AdvancedData>(EVENT_NAME, (event) => {
        latest = event.payload;

        for (const listener of listeners) {
            listener(event.payload);
        }
    });
}
