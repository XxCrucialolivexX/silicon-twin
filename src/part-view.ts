import * as THREE from "three";
import {
    CSS2DRenderer,
    CSS2DObject,
} from "three/addons/renderers/CSS2DRenderer.js";
import {
    onStatus,
    formatTemp,
        formatUsage,
            formatPower,
                formatVolt,
                    formatMhz,
                        formatGhz,
                            formatGiB,
                                formatRate,
                                    formatGB,
                                        formatGenWidth,
                                            effectiveVramMhz,
                                            type ComponentStatus,
} from "./sensors";
import { onLanguageChange, t } from "./i18n";

// ======================================================
// 1. FILAS DE TEXTO
// ======================================================

function makeRow(name: string, value: string): HTMLDivElement {
    const row = document.createElement("div");
    row.textContent = value ? `${name}: ${value}` : name;
    return row;
}

function makeDetailRow(name: string, value: string): HTMLDivElement {
    const row = document.createElement("div");
    row.style.display = "flex";
    row.style.justifyContent = "space-between";
    row.style.gap = "20px";

    const left = document.createElement("span");
    left.textContent = name;

    const right = document.createElement("span");
    right.textContent = value;

    row.append(left, right);
    return row;
}

function makeHeading(text: string): HTMLDivElement {
    const el = document.createElement("div");
    el.textContent = text;
    el.style.fontWeight = "bold";
    el.style.marginTop = "6px";
    el.style.opacity = "0.75";
    return el;
}

/// Sube por los padres hasta encontrar una pieza reconocida
function climb<P>(
    classify: (name: string) => P | null,
                  obj: THREE.Object3D | null
): P | null {
    while (obj !== null) {
        const part = classify(obj.name || "");
        if (part) return part;
        obj = obj.parent;
    }
    return null;
}

// ======================================================
// 2. MOTOR COMÚN
// ======================================================

export interface PartViewApi {
    attach(model: THREE.Group): void;
    detach(): void;
    /// null = vista general; una pieza = zoom con toda su info
    setFocus(part: string | null): void;
    partObject(part: string): THREE.Object3D | undefined;
    /// Caja que envuelve todos los objetos de la pieza (para el zoom)
    partBox(part: string): THREE.Box3 | undefined;
    render(scene: THREE.Scene, camera: THREE.Camera): void;
    resize(width: number, height: number): void;
}

interface Placement {
    /// Punto de anclaje en la vista general (por defecto, el centro de la pieza)
    anchor?: (box: THREE.Box3) => THREE.Vector3;
    /// Desplazamiento en píxeles de pantalla: [derecha, abajo]
    offset?: [number, number];
}

interface PartViewConfig<P extends string> {
    /// Nombre para los mensajes de la consola
    name: string;
    /// Convierte el nombre de un objeto del .glb en una pieza
    classify(name: string): P | null;
    /// Piezas formadas por varios objetos (se unen en una sola etiqueta)
    merge?: P[];
    /// Piezas que debería tener el modelo (avisa en la consola si falta alguna)
    expected: P[];
    /// Etiqueta corta de la vista general
    summary(part: P, status: ComponentStatus): HTMLElement[];
    /// Etiqueta completa en el zoom
    detail(part: P, status: ComponentStatus): HTMLElement[];
    placement?: Partial<Record<P, Placement>>;
}

interface PartLabel {
    label: CSS2DObject;
    overviewPos: THREE.Vector3; // posición en la vista general (coordenadas locales)
    topPos: THREE.Vector3; // borde superior de la pieza (coordenadas locales)
    offset: [number, number];
}

function createPartView<P extends string>(
    config: PartViewConfig<P>
): PartViewApi {
    const cssRenderer = new CSS2DRenderer();
    cssRenderer.setSize(window.innerWidth, window.innerHeight);

    const el = cssRenderer.domElement;
    el.style.position = "absolute";
    el.style.top = "0";
    el.style.left = "0";
    el.style.pointerEvents = "none";
    el.style.display = "none";
    document.body.appendChild(el);

    const objects = new Map<P, THREE.Object3D[]>();
    const labels = new Map<P, PartLabel>();

    let active = false;
    let focus: P | null = null;
    let latest: ComponentStatus | null = null;

    function boxOf(list: THREE.Object3D[]): THREE.Box3 {
        const box = new THREE.Box3();

        for (const obj of list) {
            box.union(new THREE.Box3().setFromObject(obj));
        }

        return box;
    }

    function styleOverview(info: PartLabel) {
        const s = info.label.element.style;

        info.label.position.copy(info.overviewPos);
        info.label.center.set(0.5, 0.5);

        s.fontSize = "";
        s.padding = "";
        s.minWidth = "";
        s.marginLeft = `${info.offset[0]}px`;
        s.marginTop = `${info.offset[1]}px`;
    }

    function styleFocus(info: PartLabel) {
        const s = info.label.element.style;

        info.label.position.copy(info.topPos);
        info.label.center.set(0.5, 1);

        s.fontSize = "15px";
        s.padding = "8px 12px";
        s.minWidth = "240px";
        s.marginLeft = "0";
        s.marginTop = "0";
    }

    function fill() {
        if (!latest) return;

        for (const [part, { label }] of labels) {
            if (focus === null) {
                label.element.replaceChildren(...config.summary(part, latest));
            } else if (part === focus) {
                label.element.replaceChildren(...config.detail(part, latest));
            }
        }
    }

    onStatus((status) => {
        latest = status;
        fill();
    });

    onLanguageChange(fill);

    function detach() {
        for (const { label } of labels.values()) {
            label.removeFromParent();
        }

        labels.clear();
        objects.clear();
        active = false;
        focus = null;
        el.style.display = "none";
    }

    return {
        attach(model) {
            detach();
            model.updateMatrixWorld(true);

            model.traverse((obj) => {
                const part = config.classify(obj.name || "");

                if (!part) return;

                const list = objects.get(part);

                if (!list) {
                    objects.set(part, [obj]);
                } else if (config.merge?.includes(part)) {
                    list.push(obj);
                }
            });

            for (const [part, list] of objects) {
                const primary = list[0];
                const box = boxOf(list);
                const center = box.getCenter(new THREE.Vector3());
                const placement = config.placement?.[part];

                const anchor = placement?.anchor ? placement.anchor(box) : center.clone();
                const top = new THREE.Vector3(center.x, box.max.y, center.z);

                const div = document.createElement("div");
                div.className = "temp-label";
                div.textContent = "--";

                const label = new CSS2DObject(div);

                const info: PartLabel = {
                    label,
                    overviewPos: primary.worldToLocal(anchor.clone()),
                    topPos: primary.worldToLocal(top.clone()),
                    offset: placement?.offset ?? [0, 0],
                };

                primary.add(label);
                styleOverview(info);

                labels.set(part, info);
            }

            console.log(`Parts of ${config.name}:`, [...objects.keys()]);

            for (const needed of config.expected) {
                if (!objects.has(needed)) {
                    console.warn(`Could not find "${needed}" in the ${config.name} model.`);
                }
            }

            active = true;
            focus = null;
            fill();
        },

        detach,

        setFocus(part) {
            focus = part as P | null;

            for (const [p, info] of labels) {
                const isFocused = part !== null && p === part;

                // En zoom solo se ve la etiqueta de la pieza enfocada
                info.label.visible = part === null || isFocused;

                if (isFocused) {
                    styleFocus(info);
                } else {
                    styleOverview(info);
                }
            }

            fill();
        },

        partObject(part) {
            return objects.get(part as P)?.[0];
        },

        partBox(part) {
            const list = objects.get(part as P);
            return list ? boxOf(list) : undefined;
        },

        render(scene, camera) {
            el.style.display = active ? "" : "none";

            if (active) {
                cssRenderer.render(scene, camera);
            }
        },

        resize(width, height) {
            cssRenderer.setSize(width, height);
        },
    };
}

// ======================================================
// 3. CPU  (pcb, iod, ccd1, ccd2)
// ======================================================

type CpuPart = "pcb" | "iod" | "ccd1" | "ccd2";

function classifyCpuPart(name: string): CpuPart | null {
    const n = name.toLowerCase();

    if (n.includes("decor")) return null;

    const ccd = n.match(/ccd\D*(\d)/);
    if (ccd) {
        if (ccd[1] === "1") return "ccd1";
        if (ccd[1] === "2") return "ccd2";
        return null;
    }

    if (n.includes("iod")) return "iod";
    if (n.includes("pcb")) return "pcb";

    return null;
}

export function findPart(obj: THREE.Object3D | null): CpuPart | null {
    return climb(classifyCpuPart, obj);
}

function cpuSummary(part: CpuPart, s: ComponentStatus): HTMLElement[] {
    const { ccd, iod } = s.cpu_detail;

    switch (part) {
        case "pcb":
            return [
                makeRow("PCB", ""),
                makeRow(t("Temperature (Tctl)"), formatTemp(s.cpu.temp_c)),
                makeRow(t("Usage"), formatUsage(s.cpu.usage_pct)),
                makeRow(t("Total power"), formatPower(s.cpu.power_w)),
            ];

        case "iod":
            return [
                makeRow("IOD", ""),
                makeRow(t("VDDG IOD"), formatVolt(iod.vddg_v)),
                makeRow(t("SoC voltage"), formatVolt(iod.soc_voltage_v)),
                makeRow(t("SoC power"), formatPower(iod.soc_power_w)),
                makeRow(t("FCLK"), formatMhz(iod.fclk_mhz)),
                makeRow(t("UCLK"), formatMhz(iod.uclk_mhz)),
            ];

        case "ccd1":
            return [
                makeRow("CCD 1", ""),
                makeRow("Temp (Tccd1)", formatTemp(ccd.temp_c)),
                makeRow("Vcore", formatVolt(ccd.vcore_v)),
                makeRow(t("VDDG CCD"), formatVolt(ccd.vddg_v)),
                makeRow(t("Core power"), formatPower(ccd.core_power_w)),
                makeRow(t("Average clock"), formatGhz(ccd.avg_clock_mhz)),
            ];

        case "ccd2":
            return [makeRow("CCD 2", t("does not exist (not a Ryzen 9)"))];
    }
}

function cpuDetail(part: CpuPart, s: ComponentStatus): HTMLElement[] {
    const { ccd, iod, cores } = s.cpu_detail;

    if (part === "iod") {
        return [
            makeHeading("IOD"),
            makeDetailRow(t("VDDG IOD"), formatVolt(iod.vddg_v)),
            makeDetailRow(t("SoC voltage"), formatVolt(iod.soc_voltage_v)),
            makeDetailRow(t("SoC power"), formatPower(iod.soc_power_w)),
            makeDetailRow(t("FCLK"), formatMhz(iod.fclk_mhz)),
            makeDetailRow(t("UCLK"), formatMhz(iod.uclk_mhz)),
            makeDetailRow(t("MEMCLK"), formatMhz(s.ram_detail.clock_mhz)),
        ];
    }

    if (part === "ccd1") {
        const coreRows: HTMLElement[] =
        cores.length > 0
        ? cores.map((c) =>
        makeDetailRow(
            t("Core {id}", { id: c.id }),
            `${formatGhz(c.clock_mhz)} · ${formatUsage(c.usage_pct)}`
        )
        )
        : [makeDetailRow(t("Cores"), "N/A")];

        return [
            makeHeading("CCD 1"),
            makeDetailRow(t("Temperature (Tccd1)"), formatTemp(ccd.temp_c)),
            makeDetailRow("Vcore", formatVolt(ccd.vcore_v)),
            makeDetailRow(t("VDDG CCD"), formatVolt(ccd.vddg_v)),
            makeDetailRow(t("Core power"), formatPower(ccd.core_power_w)),
            makeDetailRow(t("Average clock"), formatGhz(ccd.avg_clock_mhz)),
            makeHeading(t("Cores (GHz · usage)")),
            ...coreRows,
            makeDetailRow(t("Temp. / voltage per core"), t("Not available")),
        ];
    }

    return cpuSummary(part, s);
}

export function createCpuView(): PartViewApi {
    return createPartView<CpuPart>({
        name: "CPU",
        classify: classifyCpuPart,
        expected: ["pcb", "iod", "ccd1"],
        summary: cpuSummary,
        detail: cpuDetail,
    });
}

// ======================================================
// 4. GPU  (core, ram, power, pcb, pcie, hdmi)
// ======================================================

type GpuPart = "core" | "ram" | "power" | "pcb" | "pcie" | "hdmi";

/// En gpu.glb: gpu = die (core), vram = memoria, power, pcb, pcie, hdmi
function classifyGpuPart(name: string): GpuPart | null {
    const n = name
    .toLowerCase()
    .trim()
    .replace(/[._]\d+$/, "");

    if (n === "gpu" || n === "core") return "core";
    if (n === "vram" || n === "ram") return "ram";
    if (n === "power") return "power";
    if (n === "pcb") return "pcb";
    if (n === "pcie") return "pcie";
    if (n === "hdmi") return "hdmi";

    return null;
}

export function findGpuPart(obj: THREE.Object3D | null): GpuPart | null {
    return climb(classifyGpuPart, obj);
}

function gpuSummary(part: GpuPart, s: ComponentStatus): HTMLElement[] {
    const d = s.gpu_detail;

    switch (part) {
        case "pcb":
            return [
                makeRow("PCB", ""),
                makeRow(t("Temperature (edge)"), formatTemp(s.gpu.temp_c)),
                makeRow(t("Usage"), formatUsage(s.gpu.usage_pct)),
                makeRow(t("Board power"), formatPower(d.board_power_w)),
            ];

        case "power":
            return [
                makeRow("Power", ""),
                makeRow(t("Board power"), formatPower(d.board_power_w)),
            ];

        case "core":
            return [
                makeRow("Core", ""),
                makeRow(t("Voltage"), formatVolt(d.core.voltage_v)),
                makeRow(t("Frequency"), formatGhz(d.core.clock_mhz)),
                makeRow(t("Temperature (junction)"), formatTemp(d.core.temp_c)),
            ];

        case "ram":
            return [
                makeRow("VRAM", ""),
                makeRow(t("Frequency"), formatMhz(effectiveVramMhz(d.vram.clock_mhz))),
                makeRow(t("Temp"), formatTemp(d.vram.temp_c)),
            ];

        case "pcie":
            return [
                makeRow("PCIe", ""),
                makeRow(t("Usage"), formatUsage(d.pcie.usage_pct)),
                makeRow(t("Link"), formatGenWidth(d.pcie.gen_now, d.pcie.width_now)),
                makeRow(
                    t("Board max"),
                    formatGenWidth(d.pcie.board_gen_max, d.pcie.board_width_max)
                ),
                makeRow(
                    t("GPU max"),
                    formatGenWidth(d.pcie.gen_max, d.pcie.width_max)
                ),
            ];

        case "hdmi": {
            const rows: HTMLElement[] = [makeRow(t("Video outputs"), "")];

            if (d.outputs.length === 0) {
                rows.push(makeRow(t("Display"), t("none connected")));
            } else {
                for (const o of d.outputs) {
                    rows.push(makeRow(o.kind, o.resolution ?? "N/A"));
                }
            }

            return rows;
        }
    }
}

function gpuDetail(part: GpuPart, s: ComponentStatus): HTMLElement[] {
    const d = s.gpu_detail;

    switch (part) {
        case "core":
            return [
                makeHeading("Core"),
                makeDetailRow(t("Voltage"), formatVolt(d.core.voltage_v)),
                makeDetailRow(t("Frequency"), formatGhz(d.core.clock_mhz)),
                makeDetailRow(t("Temperature (junction)"), formatTemp(d.core.temp_c)),
                makeDetailRow(t("Usage"), formatUsage(s.gpu.usage_pct)),
            ];

        case "ram":
            return [
                makeHeading("VRAM"),
                makeDetailRow(
                    t("Effective speed"),
                              formatMhz(effectiveVramMhz(d.vram.clock_mhz))
                ),
                makeDetailRow(t("Base clock (kernel)"), formatMhz(d.vram.clock_mhz)),
                makeDetailRow(t("Temperature"), formatTemp(d.vram.temp_c)),
            ];

        case "power":
            return [
                makeHeading("Power"),
                makeDetailRow(t("Board power"), formatPower(d.board_power_w)),
                makeDetailRow(t("Usage"), formatUsage(s.gpu.usage_pct)),
            ];

        case "pcb":
            return [
                makeHeading("PCB"),
                makeDetailRow(t("Temperature (edge)"), formatTemp(s.gpu.temp_c)),
                makeDetailRow(t("Usage"), formatUsage(s.gpu.usage_pct)),
                makeDetailRow(t("Board power"), formatPower(d.board_power_w)),
            ];

        case "pcie":
            return [
                makeHeading("PCIe"),
                makeDetailRow(t("Usage"), formatUsage(d.pcie.usage_pct)),
                makeDetailRow(t("Traffic"), formatRate(d.pcie.throughput_mbs)),
                makeDetailRow(
                    t("Current link"),
                    formatGenWidth(d.pcie.gen_now, d.pcie.width_now)
                ),
                makeDetailRow(
                    t("Board max"),
                    formatGenWidth(d.pcie.board_gen_max, d.pcie.board_width_max)
                ),
                makeDetailRow(
                    t("GPU max"),
                    formatGenWidth(d.pcie.gen_max, d.pcie.width_max)
                ),
            ];

        case "hdmi": {
            const rows: HTMLElement[] = [makeHeading(t("Video outputs"))];

            if (d.outputs.length === 0) {
                rows.push(makeDetailRow(t("Display"), t("none connected")));
            } else {
                for (const o of d.outputs) {
                    rows.push(
                        makeDetailRow(`${o.kind} (${o.name})`, o.resolution ?? "N/A")
                    );
                }

                rows.push(makeDetailRow(t("Resolution"), t("preferred for each display")));
            }

            return rows;
        }
    }
}

export function createGpuView(): PartViewApi {
    return createPartView<GpuPart>({
        name: "GPU",
        classify: classifyGpuPart,
        expected: ["core", "ram", "power", "pcb", "pcie", "hdmi"],
        summary: gpuSummary,
        detail: gpuDetail,
        placement: {
            // La VRAM rodea al core: su etiqueta sube 110 px en pantalla
            ram: { offset: [0, -110] },

            // El PCB es la placa entera: etiqueta desplazada a un lado
            pcb: {
                anchor: (box) => {
                    const c = box.getCenter(new THREE.Vector3());
                    const size = box.getSize(new THREE.Vector3());
                    return c.add(new THREE.Vector3(size.x * 0.3, 0, size.z * 0.3));
                },
            },
        },
    });
}

// ======================================================
// 5. RAM  (chips, pcb, dimm)
// ======================================================

type RamPart = "chips" | "pcb" | "dimm";

/// En ram.glb: "chip 1".."chip 8", "conector dimm" y "pcb"
function classifyRamPart(name: string): RamPart | null {
    const n = name.toLowerCase().trim();

    if (n.startsWith("chip")) return "chips";
    if (n.includes("conector") || n.includes("dimm")) return "dimm";
    if (n === "pcb") return "pcb";

    return null;
}

export function findRamPart(obj: THREE.Object3D | null): RamPart | null {
    return climb(classifyRamPart, obj);
}

function doubled(clock: number | null): number | null {
    return typeof clock === "number" ? clock * 2 : null;
}

function modulesText(s: ComponentStatus): string {
    const n = s.ram_detail.module_count;
    return typeof n === "number" ? String(n) : "N/A";
}

function ramSummary(part: RamPart, s: ComponentStatus): HTMLElement[] {
    const d = s.ram_detail;

    switch (part) {
        case "chips":
            return [
                makeRow("Chips", ""),
                makeRow(t("Temp"), formatTemp(s.ram.temp_c)),
                makeRow(t("Clock"), formatMhz(d.clock_mhz)),
                makeRow(t("Effective"), formatMhz(doubled(d.clock_mhz))),
            ];

        case "pcb":
            return [
                makeRow("PCB", ""),
                makeRow(t("Usage"), formatUsage(s.ram.usage_pct)),
                makeRow(
                    t("Used"),
                    typeof d.used_gib === "number" && typeof d.total_gib === "number"
                    ? `${formatGiB(d.used_gib)} / ${formatGiB(d.total_gib)}`
                    : "N/A"
                ),
            ];

        case "dimm":
            return [
                makeRow(t("DIMM slot"), ""),
                makeRow(t("Channels"), d.channels ? t(d.channels) : "N/A"),
                makeRow(t("Modules"), modulesText(s)),
            ];
    }
}

function ramDetail(part: RamPart, s: ComponentStatus): HTMLElement[] {
    const d = s.ram_detail;

    switch (part) {
        case "chips": {
            const temps: HTMLElement[] =
            d.module_temps_c.length > 0
            ? d.module_temps_c.map((temp, i) =>
            makeDetailRow(t("Temperature sensor {n}", { n: i + 1 }), formatTemp(temp))
            )
            : [makeDetailRow(t("Temperature"), "N/A")];

            return [
                makeHeading("Chips"),
                ...temps,
                makeDetailRow(t("Clock"), formatMhz(d.clock_mhz)),
                makeDetailRow(t("Effective speed (x2)"), formatMhz(doubled(d.clock_mhz))),
            ];
        }

        case "pcb":
            return [
                makeHeading("PCB"),
                makeDetailRow(t("Usage"), formatUsage(s.ram.usage_pct)),
                makeDetailRow(t("Used"), formatGiB(d.used_gib)),
                makeDetailRow(t("Total"), formatGiB(d.total_gib)),
            ];

        case "dimm": {
            const rows: HTMLElement[] = [
                makeHeading(t("DIMM slot")),
                makeDetailRow(t("Channels"), d.channels ? t(d.channels) : "N/A"),
                makeDetailRow(t("Modules"), modulesText(s)),
            ];

            for (const m of d.modules) {
                const parts = [
                    typeof m.size_gb === "number" ? `${m.size_gb.toFixed(0)} GB` : null,
                    typeof m.speed_mts === "number" ? `${m.speed_mts} MT/s` : null,
                    m.channel ? t("channel {n}", { n: m.channel }) : null,
                ].filter((x): x is string => x !== null);

                rows.push(makeDetailRow(m.slot || t("Module"), parts.join(" · ") || "N/A"));
            }

            if (d.channels === null) {
                rows.push(
                    makeDetailRow(t("Note"), t("Channel requires read permission to the DMI table"))
                );
            }

            return rows;
        }
    }
}

export function createRamView(): PartViewApi {
    return createPartView<RamPart>({
        name: "RAM",
        classify: classifyRamPart,
        // Los 8 chips se agrupan en una sola etiqueta
        merge: ["chips"],
        expected: ["chips", "pcb", "dimm"],
        summary: ramSummary,
        detail: ramDetail,
        placement: {
            // El módulo es largo: PCB y conector van cada uno hacia un extremo
            pcb: {
                anchor: (box) => {
                    const c = box.getCenter(new THREE.Vector3());
                    const size = box.getSize(new THREE.Vector3());
                    return new THREE.Vector3(c.x, c.y, box.min.z + size.z * 0.1);
                },
            },
            dimm: {
                anchor: (box) => {
                    const c = box.getCenter(new THREE.Vector3());
                    const size = box.getSize(new THREE.Vector3());
                    return new THREE.Vector3(c.x, c.y, box.max.z - size.z * 0.1);
                },
            },
            chips: { offset: [0, -80] },
        },
    });
}

// ======================================================
// 6. NVMe  (controller, m2, dram, nand1, nand2, pcb)
// ======================================================

type NvmePart = "controller" | "m2" | "dram" | "nand1" | "nand2" | "pcb";

/// En nvme.glb: "controladora", "m.2", "memoria dram", "nand 1", "nand 2" y "pcb"
function classifyNvmePart(name: string): NvmePart | null {
    const n = name.toLowerCase().trim();

    if (n.startsWith("controlador")) return "controller";
    if (n.startsWith("m.2")) return "m2";
    if (n.includes("dram")) return "dram";
    if (/^nand\s*1/.test(n)) return "nand1";
    if (/^nand\s*2/.test(n)) return "nand2";
    if (n === "pcb") return "pcb";

    return null;
}

export function findNvmePart(obj: THREE.Object3D | null): NvmePart | null {
    return climb(classifyNvmePart, obj);
}

function nvmeSummary(part: NvmePart, s: ComponentStatus): HTMLElement[] {
    const n = s.nvme;

    switch (part) {
        case "controller":
            return [
                makeRow(t("Controller"), ""),
                makeRow(t("Temp"), formatTemp(n.temp_c)),
                makeRow(t("Usage"), formatUsage(n.busy_pct)),
            ];

        case "nand1":
            return [makeRow("NAND 1", ""), makeRow(t("Read"), formatRate(n.read_mbs))];

        case "nand2":
            return [makeRow("NAND 2", ""), makeRow(t("Write"), formatRate(n.write_mbs))];

        case "dram":
            return [makeRow(t("DRAM memory"), ""), makeRow(t("Data"), t("not available"))];

        case "m2":
            return [
                makeRow("M.2", ""),
                makeRow(t("Link"), formatGenWidth(n.pcie.gen_now, n.pcie.width_now)),
                makeRow(
                    t("Board max"),
                    formatGenWidth(n.pcie.board_gen_max, n.pcie.board_width_max)
                ),
                makeRow(t("Drive max"), formatGenWidth(n.pcie.gen_max, n.pcie.width_max)),
            ];

        case "pcb":
            return [
                makeRow("PCB", ""),
                makeRow(t("Model"), n.model ?? "N/A"),
                makeRow(t("Capacity"), formatGB(n.capacity_gb)),
            ];
    }
}

function nvmeDetail(part: NvmePart, s: ComponentStatus): HTMLElement[] {
    const n = s.nvme;

    switch (part) {
        case "controller":
            return [
                makeHeading(t("Controller")),
                makeDetailRow(t("Temperature"), formatTemp(n.temp_c)),
                makeDetailRow(t("Usage"), formatUsage(n.busy_pct)),
            ];

        case "nand1":
        case "nand2":
            return [
                makeHeading(part === "nand1" ? "NAND 1" : "NAND 2"),
                makeDetailRow(t("Read"), formatRate(n.read_mbs)),
                makeDetailRow(t("Write"), formatRate(n.write_mbs)),
                makeDetailRow(t("Busy"), formatUsage(n.busy_pct)),
                makeDetailRow(t("Drive capacity"), formatGB(n.capacity_gb)),
            ];

        case "dram":
            return [
                makeHeading(t("DRAM memory")),
                makeDetailRow(t("Data"), t("not exposed by the drive")),
            ];

        case "m2":
            return [
                makeHeading("M.2"),
                makeDetailRow(
                    t("Current link"),
                    formatGenWidth(n.pcie.gen_now, n.pcie.width_now)
                ),
                makeDetailRow(
                    t("Board max"),
                    formatGenWidth(n.pcie.board_gen_max, n.pcie.board_width_max)
                ),
                makeDetailRow(
                    t("Drive max"),
                    formatGenWidth(n.pcie.gen_max, n.pcie.width_max)
                ),
            ];

        case "pcb":
            return [
                makeHeading("PCB"),
                makeDetailRow(t("Model"), n.model ?? "N/A"),
                makeDetailRow(t("Capacity"), formatGB(n.capacity_gb)),
                makeDetailRow(t("Temperature"), formatTemp(n.temp_c)),
            ];
    }
}

export function createNvmeView(): PartViewApi {
    return createPartView<NvmePart>({
        name: "NVMe",
        classify: classifyNvmePart,
        expected: ["controller", "m2", "dram", "nand1", "nand2", "pcb"],
        summary: nvmeSummary,
        detail: nvmeDetail,
        placement: {
            // Las piezas están muy juntas: las etiquetas se reparten arriba y abajo
            m2: { offset: [0, 80] },
            controller: { offset: [0, -70] },
            dram: { offset: [0, 70] },
            nand2: { offset: [0, -70] },
            nand1: { offset: [0, 70] },
            pcb: { offset: [0, 150] },
        },
    });
}
