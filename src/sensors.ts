import { listen } from "@tauri-apps/api/event";

export interface ComponentStat {
    temp_c: number | null;
    usage_pct: number | null;
    power_w: number | null;
}

export interface NvmeStat {
    temp_c: number | null;
    read_mbs: number | null;
    write_mbs: number | null;
    busy_pct: number | null;
    model: string | null;
    capacity_gb: number | null;
    pcie: PcieDetail;
}

export interface CoreStat {
    id: number;
    clock_mhz: number | null;
    usage_pct: number | null;
}

export interface CpuDetail {
    ccd: {
        temp_c: number | null;
        vcore_v: number | null;
        vddg_v: number | null;
        core_power_w: number | null;
        avg_clock_mhz: number | null;
    };
    iod: {
        vddg_v: number | null;
        soc_voltage_v: number | null;
        soc_power_w: number | null;
        fclk_mhz: number | null;
        uclk_mhz: number | null;
    };
    cores: CoreStat[];
}

export interface PcieDetail {
    gen_now: number | null;
    width_now: number | null;
    /// Máximo que admite el dispositivo
    gen_max: number | null;
    width_max: number | null;
    /// Máximo que admite el puerto de la placa base
    board_gen_max: number | null;
    board_width_max: number | null;
    throughput_mbs: number | null;
    usage_pct: number | null;
}

export interface OutputInfo {
    name: string;
    kind: string;
    resolution: string | null;
}

export interface GpuDetail {
    board_power_w: number | null;
    core: {
        voltage_v: number | null;
        clock_mhz: number | null;
        temp_c: number | null;
    };
    vram: {
        clock_mhz: number | null;
        temp_c: number | null;
    };
    pcie: PcieDetail;
    outputs: OutputInfo[];
}

export interface RamModule {
    slot: string;
    size_gb: number | null;
    speed_mts: number | null;
    channel: string | null;
}

export interface RamDetail {
    clock_mhz: number | null;
    used_gib: number | null;
    total_gib: number | null;
    module_temps_c: (number | null)[];
    module_count: number | null;
    /// "Dual channel" / "Single channel"; null si no se puede saber
    channels: string | null;
    modules: RamModule[];
}

export interface ComponentStatus {
    cpu: ComponentStat;
    gpu: ComponentStat;
    ram: ComponentStat;
    nvme: NvmeStat;
    cpu_detail: CpuDetail;
    gpu_detail: GpuDetail;
    ram_detail: RamDetail;
}

const EVENT_NAME = "component-temps";

type Listener = (status: ComponentStatus) => void;

const listeners = new Set<Listener>();
let latest: ComponentStatus | null = null;
let started = false;

export function onStatus(listener: Listener): () => void {
    listeners.add(listener);

    if (latest) listener(latest);

    return () => {
        listeners.delete(listener);
    };
}

export async function startSensors(): Promise<void> {
    if (started) return;
    started = true;

    if (!("__TAURI_INTERNALS__" in window)) {
        console.warn(
            "Sensores desactivados: la app no se está ejecutando dentro de Tauri."
        );
        return;
    }

    await listen<ComponentStatus>(EVENT_NAME, (event) => {
        latest = event.payload;

        for (const listener of listeners) {
            listener(event.payload);
        }
    });
}

const NA = "N/A";

type Num = number | null | undefined;

export function formatTemp(value: Num): string {
    return typeof value === "number" ? `${value.toFixed(1)} °C` : NA;
}

export function formatUsage(value: Num): string {
    return typeof value === "number" ? `${value.toFixed(0)} %` : NA;
}

export function formatPower(value: Num): string {
    return typeof value === "number" ? `${value.toFixed(1)} W` : NA;
}

export function formatRate(value: Num): string {
    return typeof value === "number" ? `${value.toFixed(1)} MB/s` : NA;
}

export function formatVolt(value: Num): string {
    return typeof value === "number" ? `${value.toFixed(3)} V` : NA;
}

export function formatMhz(value: Num): string {
    return typeof value === "number" ? `${value.toFixed(0)} MHz` : NA;
}

export function formatGhz(mhz: Num): string {
    return typeof mhz === "number" ? `${(mhz / 1000).toFixed(2)} GHz` : NA;
}

export function formatGiB(value: Num): string {
    return typeof value === "number" ? `${value.toFixed(1)} GiB` : NA;
}

/// "Gen 4 x16"
export function formatGenWidth(gen: Num, width: Num): string {
    return typeof gen === "number" && typeof width === "number"
    ? `Gen ${gen} x${width}`
    : NA;
}

/// "PCIe Gen 4 x16"
export function formatLink(gen: Num, width: Num): string {
    return typeof gen === "number" && typeof width === "number"
    ? `PCIe Gen ${gen} x${width}`
    : NA;
}

/// Frecuencia efectiva de la VRAM: el kernel da el reloj base y LACT muestra el doble
export function effectiveVramMhz(clock: Num): number | null {
    return typeof clock === "number" ? clock * 2 : null;
}

export function formatGB(value: Num): string {
    return typeof value === "number" ? `${value.toFixed(0)} GB` : NA;
}
