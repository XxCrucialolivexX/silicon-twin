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
import { onLanguageChange, t } from "./i18n";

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
                    t("Core {id}", { id: c.id }),
                    `${formatGhz(c.clock_mhz)} · ${formatUsage(c.usage_pct)}`,
                ]
            )
            : [[t("Cores"), "N/A"]];

            return [
                {
                    title: t("CCD 1"),
                    rows: [
                        [t("Temperature (Tccd1)"), formatTemp(ccd.temp_c)],
                        [t("Vcore (telemetry)"), formatVolt(ccd.vcore_v)],
                        [t("VDDG CCD"), formatVolt(ccd.vddg_v)],
                        [t("Core power"), formatPower(ccd.core_power_w)],
                        [t("Average clock"), formatGhz(ccd.avg_clock_mhz)],
                    ],
                },
                { title: t("Cores (GHz · usage)"), rows: coreRows },
                {
                    title: t("Per core"),
                    rows: [[t("Temp. / voltage"), t("Not available")]],
                },
            ];
        }

        case "gpu": {
            const d = s.gpu_detail;
            return [
                {
                    title: t("Card"),
                    rows: [
                        [t("Board power"), formatPower(d.board_power_w)],
                        [t("Usage"), formatUsage(s.gpu.usage_pct)],
                    ],
                },
                {
                    title: t("Core"),
                    rows: [
                        [t("Voltage"), formatVolt(d.core.voltage_v)],
                        [t("Frequency"), formatGhz(d.core.clock_mhz)],
                        [t("Temperature (junction)"), formatTemp(d.core.temp_c)],
                    ],
                },
                {
                    title: t("VRAM"),
                    rows: [
                        [t("Frequency"), formatMhz(d.vram.clock_mhz)],
                        [t("Temperature"), formatTemp(d.vram.temp_c)],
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
                (temp, i): Row => [t("Sensor {n}", { n: i + 1 }), formatTemp(temp)]
            )
            : [[t("Sensors"), "N/A"]];

            return [
                {
                    title: t("Memory"),
                    rows: [
                        [t("Clock"), formatMhz(d.clock_mhz)],
                        [t("Effective speed (x2)"), effective],
                        [t("Usage"), formatUsage(s.ram.usage_pct)],
                        [t("Used"), used],
                    ],
                },
                { title: t("Temperature"), rows: modules },
            ];
        }

        case "nvme": {
            const n = s.nvme;
            return [
                {
                    title: t("Drive"),
                    rows: [
                        [t("Temperature"), formatTemp(n.temp_c)],
                        [t("Read"), formatRate(n.read_mbs)],
                        [t("Write"), formatRate(n.write_mbs)],
                        [t("Busy"), formatUsage(n.busy_pct)],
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
        title.textContent = t(TITLES[active] ?? active);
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

    onLanguageChange(render);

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
