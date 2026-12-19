import {
    onStatus,
    formatTemp,
        formatUsage,
            formatPower,
                formatRate,
                    formatVolt,
                        formatMhz,
                            formatGhz,
                                formatGiB,
                                    type ComponentStatus,
} from "./sensors";

type Row = [string, string];
interface Section {
    title: string;
    rows: Row[];
}

export interface DetailPanel {
    show(component: string): void;
    hide(): void;
}

const TITLES: Record<string, string> = {
    gpu: "GPU",
    ram: "RAM",
    nvme: "NVMe",
    ccd1: "CCD 1",
};

function sectionsFor(key: string, s: ComponentStatus): Section[] {
    switch (key) {
        case "ccd1": {
            const { ccd, cores } = s.cpu_detail;

            const coreRows: Row[] =
            cores.length > 0
            ? cores.map(
                (c): Row => [
                    `Núcleo ${c.id}`,
                    `${formatGhz(c.clock_mhz)} · ${formatUsage(c.usage_pct)}`,
                ]
            )
            : [["Núcleos", "N/A"]];

            return [
                {
                    title: "CCD 1",
                    rows: [
                        ["Temperatura (Tccd1)", formatTemp(ccd.temp_c)],
                        ["Vcore (telemetría)", formatVolt(ccd.vcore_v)],
                        ["VDDG CCD", formatVolt(ccd.vddg_v)],
                        ["Potencia núcleos", formatPower(ccd.core_power_w)],
                        ["Reloj medio", formatGhz(ccd.avg_clock_mhz)],
                    ],
                },
                { title: "Núcleos (GHz · uso)", rows: coreRows },
                {
                    title: "Por núcleo",
                    rows: [["Temp. / voltaje", "No disponible"]],
                },
            ];
        }

        case "gpu": {
            const d = s.gpu_detail;
            return [
                {
                    title: "Tarjeta",
                    rows: [
                        ["Consumo", formatPower(d.board_power_w)],
                        ["Uso", formatUsage(s.gpu.usage_pct)],
                    ],
                },
                {
                    title: "Core",
                    rows: [
                        ["Voltaje", formatVolt(d.core.voltage_v)],
                        ["Frecuencia", formatGhz(d.core.clock_mhz)],
                        ["Temperatura (junction)", formatTemp(d.core.temp_c)],
                    ],
                },
                {
                    title: "VRAM",
                    rows: [
                        ["Frecuencia", formatMhz(d.vram.clock_mhz)],
                        ["Temperatura", formatTemp(d.vram.temp_c)],
                    ],
                },
            ];
        }

        case "ram": {
            const d = s.ram_detail;
            const effective =
            typeof d.clock_mhz === "number" ? formatMhz(d.clock_mhz * 2) : "N/A";

            const used =
            typeof d.used_gib === "number" && typeof d.total_gib === "number"
            ? `${formatGiB(d.used_gib)} / ${formatGiB(d.total_gib)}`
            : "N/A";

            const modules: Row[] =
            d.module_temps_c.length > 0
            ? d.module_temps_c.map(
                (t, i): Row => [`Sensor ${i + 1}`, formatTemp(t)]
            )
            : [["Sensores", "N/A"]];

            return [
                {
                    title: "Memoria",
                    rows: [
                        ["Reloj", formatMhz(d.clock_mhz)],
                        ["Velocidad efectiva (x2)", effective],
                        ["Uso", formatUsage(s.ram.usage_pct)],
                        ["Usada", used],
                    ],
                },
                { title: "Temperatura", rows: modules },
            ];
        }

        case "nvme": {
            const n = s.nvme;
            return [
                {
                    title: "Disco",
                    rows: [
                        ["Temperatura", formatTemp(n.temp_c)],
                        ["Lectura", formatRate(n.read_mbs)],
                        ["Escritura", formatRate(n.write_mbs)],
                        ["Ocupación", formatUsage(n.busy_pct)],
                    ],
                },
            ];
        }

        default:
            return [];
    }
}

function row(name: string, value: string): HTMLDivElement {
    const el = document.createElement("div");
    el.style.display = "flex";
    el.style.justifyContent = "space-between";
    el.style.gap = "24px";

    const left = document.createElement("span");
    left.textContent = name;

    const right = document.createElement("span");
    right.textContent = value;

    el.append(left, right);
    return el;
}

export function createDetailPanel(): DetailPanel {
    const panel = document.createElement("div");

    Object.assign(panel.style, {
        position: "fixed",
        top: "12px",
        left: "12px",
        minWidth: "260px",
        padding: "10px 14px",
        background: "rgba(0, 0, 0, 0.75)",
                  color: "#fff",
                  font: "13px/1.5 system-ui, sans-serif",
                  borderRadius: "8px",
                  pointerEvents: "none",
                  zIndex: "10",
                  display: "none",
    });

    document.body.appendChild(panel);

    let active: string | null = null;
    let latest: ComponentStatus | null = null;

    function render() {
        if (!active || !latest) return;

        const title = document.createElement("div");
        title.textContent = TITLES[active] ?? active;
        title.style.fontSize = "16px";
        title.style.fontWeight = "bold";
        title.style.marginBottom = "6px";

        const nodes: HTMLElement[] = [title];

        for (const section of sectionsFor(active, latest)) {
            const heading = document.createElement("div");
            heading.textContent = section.title;
            heading.style.marginTop = "8px";
            heading.style.fontWeight = "bold";
            heading.style.opacity = "0.7";
            nodes.push(heading);

            for (const [name, value] of section.rows) {
                nodes.push(row(name, value));
            }
        }

        panel.replaceChildren(...nodes);
    }

    onStatus((status) => {
        latest = status;
        render();
    });

    return {
        show(component) {
            active = component;
            panel.style.display = "";
            render();
        },

        hide() {
            active = null;
            panel.style.display = "none";
        },
    };
}
