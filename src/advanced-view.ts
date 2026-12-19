import { onStatus, type ComponentStatus } from "./sensors";
import { onAdvanced, startAdvanced, type AdvancedData } from "./advanced-data";

const HISTORY = 90;
const SPARK_W = 90;
const SPARK_H = 20;
const SVG_NS = "http://www.w3.org/2000/svg";

const GROUPS = [
    "CPU",
"CPU · Límites (PBO)",
"CPU · Núcleos",
"Memoria",
"GPU",
"NVMe",
"Ventiladores",
"Placa",
] as const;

interface Row {
    group: string;
    name: string;
    unit: string;
    decimals: number;
    value: number | null;
    /// Fila de texto (sin estadísticas ni gráfica)
    text?: string;
}

interface Stat {
    min: number;
    max: number;
    sum: number;
    count: number;
    history: number[];
}

interface RowEls {
    tr: HTMLTableRowElement;
    cur: HTMLTableCellElement;
    min?: HTMLTableCellElement;
    max?: HTMLTableCellElement;
    avg?: HTMLTableCellElement;
    line?: SVGPolylineElement;
}

interface GroupEls {
    section: HTMLElement;
    heading: HTMLElement;
    body: HTMLTableSectionElement;
    collapsed: boolean;
    count: number;
}

type Num = number | null | undefined;

// ======================================================
// 1. SENSORES (todo sale de datos reales; sin dato, no hay fila)
// ======================================================

function genWidth(gen: Num, width: Num): string {
    return typeof gen === "number" && typeof width === "number"
    ? `Gen ${gen} x${width}`
    : "N/A";
}

/// "1:1" si los dos relojes coinciden, "1:2" si el primero es la mitad
function ratioText(a: Num, b: Num): string {
    if (typeof a !== "number" || typeof b !== "number" || b <= 0) return "N/A";

    const r = a / b;

    if (Math.abs(r - 1) < 0.02) return "1:1";
    if (Math.abs(r - 0.5) < 0.02) return "1:2";

    return r.toFixed(2);
}

function pct(value: Num, limit: Num): number | null {
    return typeof value === "number" && typeof limit === "number" && limit > 0
    ? (value / limit) * 100
    : null;
}

function collect(s: ComponentStatus, a: AdvancedData | null): Row[] {
    const rows: Row[] = [];

    // Fila numérica: si no hay valor, no se añade
    const n = (
        group: string,
        name: string,
        unit: string,
        decimals: number,
        value: Num
    ) => {
        if (typeof value !== "number" || !Number.isFinite(value)) return;

        rows.push({ group, name, unit, decimals, value });
    };

    // Fila de texto: si no hay dato ("N/A"), no se añade
    const t = (group: string, name: string, text: string) => {
        if (text === "N/A") return;

        rows.push({ group, name, unit: "", decimals: 0, value: null, text });
    };

    const { ccd, iod, cores } = s.cpu_detail;

    // ---------- CPU ----------
    n("CPU", "Temperatura (Tctl)", "°C", 1, s.cpu.temp_c);
    n("CPU", "Temperatura CCD (Tccd1)", "°C", 1, ccd.temp_c);
    n("CPU", "Uso total", "%", 0, s.cpu.usage_pct);
    n("CPU", "Potencia del paquete", "W", 1, s.cpu.power_w);
    n("CPU", "Potencia de los núcleos", "W", 1, ccd.core_power_w);
    n("CPU", "Potencia SoC", "W", 1, iod.soc_power_w);
    n("CPU", "Vcore (telemetría)", "V", 3, ccd.vcore_v);
    n("CPU", "Voltaje SoC", "V", 3, iod.soc_voltage_v);
    n("CPU", "VDDG CCD", "V", 3, ccd.vddg_v);
    n("CPU", "VDDG IOD", "V", 3, iod.vddg_v);
    n("CPU", "Reloj medio (todos los hilos)", "MHz", 0, ccd.avg_clock_mhz);

    const clocks = cores
    .map((c) => c.clock_mhz)
    .filter((v): v is number => typeof v === "number");

    n("CPU", "Reloj máximo (núcleos)", "MHz", 0, clocks.length ? Math.max(...clocks) : null);

    // ---------- Límites PBO ----------
    if (a) {
        const L = a.cpu_limits;
        const g = "CPU · Límites (PBO)";

        n(g, "PPT actual", "W", 1, L.ppt_w.value);
        n(g, "PPT límite", "W", 0, L.ppt_w.limit);
        n(g, "PPT uso del límite", "%", 0, pct(L.ppt_w.value, L.ppt_w.limit));
        n(g, "TDC actual", "A", 1, L.tdc_a.value);
        n(g, "TDC límite", "A", 0, L.tdc_a.limit);
        n(g, "TDC uso del límite", "%", 0, pct(L.tdc_a.value, L.tdc_a.limit));
        n(g, "EDC límite", "A", 0, L.edc_a.limit);
        n(g, "Temperatura (THM)", "°C", 1, L.thm_c.value);
        n(g, "Límite térmico (THM)", "°C", 0, L.thm_c.limit);
        n(g, "VID actual", "V", 3, L.vid_v.value);
        n(g, "VID límite", "V", 3, L.vid_v.limit);
    }

    // ---------- Núcleos ----------
    for (const c of cores) {
        n("CPU · Núcleos", `Núcleo ${c.id} · reloj`, "MHz", 0, c.clock_mhz);
        n("CPU · Núcleos", `Núcleo ${c.id} · uso`, "%", 0, c.usage_pct);
    }

    // ---------- Memoria ----------
    const m = s.ram_detail;
    const mem = "Memoria";

    n(mem, "MEMCLK", "MHz", 0, m.clock_mhz);
    n(mem, "Velocidad efectiva (x2)", "MT/s", 0, typeof m.clock_mhz === "number" ? m.clock_mhz * 2 : null);
    n(mem, "FCLK", "MHz", 0, iod.fclk_mhz);
    n(mem, "UCLK", "MHz", 0, iod.uclk_mhz);
    t(mem, "UCLK : MEMCLK", ratioText(iod.uclk_mhz, m.clock_mhz));
    t(mem, "FCLK : MEMCLK", ratioText(iod.fclk_mhz, m.clock_mhz));
    n(mem, "Uso", "%", 0, s.ram.usage_pct);
    n(mem, "Usada", "GiB", 1, m.used_gib);
    n(mem, "Total", "GiB", 1, m.total_gib);

    m.module_temps_c.forEach((temp, i) => {
        n(mem, `Temperatura sensor ${i + 1}`, "°C", 1, temp);
    });

    t(mem, "Módulos", typeof m.module_count === "number" ? String(m.module_count) : "N/A");
    t(mem, "Canales", m.channels ?? "N/A");

    m.modules.forEach((mod, i) => {
        const parts = [
            typeof mod.size_gb === "number" ? `${mod.size_gb.toFixed(0)} GB` : null,
                      typeof mod.speed_mts === "number" ? `${mod.speed_mts} MT/s` : null,
                      mod.channel ? `canal ${mod.channel}` : null,
        ].filter((x): x is string => x !== null);

        t(mem, `Módulo ${mod.slot || i + 1}`, parts.join(" · ") || "N/A");
    });

    // ---------- GPU ----------
    const gd = s.gpu_detail;
    const gpu = "GPU";

    n(gpu, "Temperatura (edge)", "°C", 1, s.gpu.temp_c);
    n(gpu, "Temperatura (junction)", "°C", 1, gd.core.temp_c);
    n(gpu, "Temperatura VRAM", "°C", 1, gd.vram.temp_c);
    n(gpu, "Uso del core", "%", 0, s.gpu.usage_pct);
    n(gpu, "Consumo de la tarjeta", "W", 1, gd.board_power_w);
    n(gpu, "Reloj del core", "MHz", 0, gd.core.clock_mhz);
    n(gpu, "Voltaje del core", "V", 3, gd.core.voltage_v);
    n(
        gpu,
        "Reloj VRAM (efectivo)",
      "MHz",
      0,
      typeof gd.vram.clock_mhz === "number" ? gd.vram.clock_mhz * 2 : null
    );

    if (a) {
        const x = a.gpu;

        n(gpu, "Ventilador", "RPM", 0, x.fan_rpm);
        n(gpu, "Límite de potencia", "W", 0, x.power_cap_w);
        n(gpu, "Límite de potencia (máx.)", "W", 0, x.power_cap_max_w);
        n(gpu, "Límite de potencia (defecto)", "W", 0, x.power_cap_default_w);
        n(gpu, "Temperatura crítica", "°C", 0, x.temp_crit_c);
        n(gpu, "VRAM usada", "MiB", 0, x.vram_used_mib);
        n(gpu, "VRAM total", "MiB", 0, x.vram_total_mib);
        n(gpu, "VRAM uso", "%", 0, pct(x.vram_used_mib, x.vram_total_mib));
        n(gpu, "Controlador de memoria", "%", 0, x.mem_busy_pct);
    }

    n(gpu, "PCIe uso", "%", 0, gd.pcie.usage_pct);
    n(gpu, "PCIe tráfico", "MB/s", 1, gd.pcie.throughput_mbs);
    t(gpu, "PCIe enlace actual", genWidth(gd.pcie.gen_now, gd.pcie.width_now));
    t(gpu, "PCIe máx. placa", genWidth(gd.pcie.board_gen_max, gd.pcie.board_width_max));
    t(gpu, "PCIe máx. gráfica", genWidth(gd.pcie.gen_max, gd.pcie.width_max));

    for (const o of gd.outputs) {
        t(gpu, `Salida ${o.kind} (${o.name})`, o.resolution ?? "N/A");
    }

    // ---------- NVMe ----------
    const nv = s.nvme;

    t("NVMe", "Modelo", nv.model ?? "N/A");
    n("NVMe", "Capacidad", "GB", 0, nv.capacity_gb);
    n("NVMe", "Temperatura", "°C", 1, nv.temp_c);
    n("NVMe", "Lectura", "MB/s", 1, nv.read_mbs);
    n("NVMe", "Escritura", "MB/s", 1, nv.write_mbs);
    n("NVMe", "Ocupación", "%", 0, nv.busy_pct);
    t("NVMe", "PCIe enlace actual", genWidth(nv.pcie.gen_now, nv.pcie.width_now));
    t("NVMe", "PCIe máx. placa", genWidth(nv.pcie.board_gen_max, nv.pcie.board_width_max));
    t("NVMe", "PCIe máx. disco", genWidth(nv.pcie.gen_max, nv.pcie.width_max));

    // ---------- Ventiladores y placa ----------
    if (a) {
        for (const f of a.fans) {
            n("Ventiladores", f.name, "RPM", 0, f.rpm);
        }

        for (const b of a.board_temps) {
            n("Placa", b.name, "°C", 1, b.temp_c);
        }
    }

    return rows;
}

// ======================================================
// 2. ESTADÍSTICAS Y GRÁFICAS
// ======================================================

function sparkPoints(h: number[]): string {
    if (h.length < 2) return "";

    let lo = Infinity;
    let hi = -Infinity;

    for (const v of h) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
    }

    const span = hi - lo || 1;
    const step = SPARK_W / (HISTORY - 1);
    const offset = (HISTORY - h.length) * step;

    return h
    .map((v, i) => {
        const x = offset + i * step;
        const y = SPARK_H - 1 - ((v - lo) / span) * (SPARK_H - 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

function fmt(value: number, row: Row): string {
    const text = value.toFixed(row.decimals);
    return row.unit ? `${text} ${row.unit}` : text;
}

// ======================================================
// 3. VISTA
// ======================================================

const CSS = `
#adv-root {
position: fixed; inset: 0; z-index: 1000; display: none;
overflow: auto; padding: 56px 16px 24px; box-sizing: border-box;
background: #0f1115; color: #d7dae0; font: 13px/1.4 system-ui, sans-serif;
}
#adv-root .adv-toolbar {
display: flex; gap: 10px; align-items: center; margin-bottom: 14px;
}
#adv-root .adv-title { font-size: 18px; font-weight: bold; margin-right: auto; }
#adv-root input, #adv-root button {
background: #1b1f27; color: #d7dae0; border: 1px solid #2d3340;
border-radius: 6px; padding: 5px 10px; font: inherit;
}
#adv-root button { cursor: pointer; }
#adv-root button:hover { background: #262c38; }
#adv-root section { margin-bottom: 14px; }
#adv-root h2 {
margin: 0; padding: 6px 10px; font-size: 13px; cursor: pointer;
background: #1b1f27; border-radius: 6px; user-select: none;
}
#adv-root table { width: 100%; border-collapse: collapse; }
#adv-root th {
text-align: right; font-weight: normal; opacity: 0.55; padding: 4px 10px;
}
#adv-root th:first-child, #adv-root td:first-child { text-align: left; }
#adv-root td { text-align: right; padding: 2px 10px; border-bottom: 1px solid #1b1f27; font-variant-numeric: tabular-nums; }
#adv-root td.adv-text { text-align: left; opacity: 0.9; }
#adv-root tr:hover td { background: #161a21; }
#adv-root svg { display: block; margin-left: auto; color: #5aa9ff; }
`;

export interface AdvancedView {
    setVisible(visible: boolean): void;
}

export function createAdvancedView(): AdvancedView {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);

    const root = document.createElement("div");
    root.id = "adv-root";
    document.body.appendChild(root);

    // Barra superior: título, búsqueda y reinicio de estadísticas
    const toolbar = document.createElement("div");
    toolbar.className = "adv-toolbar";

    const title = document.createElement("div");
    title.className = "adv-title";
    title.textContent = "Monitor avanzado";

    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = "Filtrar sensores...";

    const reset = document.createElement("button");
    reset.textContent = "Reiniciar mín/máx/media";

    toolbar.append(title, search, reset);
    root.appendChild(toolbar);

    // Una sección plegable por grupo, en orden fijo
    const groups = new Map<string, GroupEls>();

    for (const name of GROUPS) {
        const section = document.createElement("section");
        section.style.display = "none";

        const heading = document.createElement("h2");

        const table = document.createElement("table");
        table.innerHTML =
        "<thead><tr><th>Sensor</th><th>Actual</th><th>Mín</th><th>Máx</th><th>Media</th><th></th></tr></thead>";

        const body = document.createElement("tbody");
        table.appendChild(body);

        const g: GroupEls = { section, heading, body, collapsed: false, count: 0 };

        heading.addEventListener("click", () => {
            g.collapsed = !g.collapsed;
            table.style.display = g.collapsed ? "none" : "";
            paintHeading(name, g);
        });

        section.append(heading, table);
        root.appendChild(section);
        groups.set(name, g);
    }

    function paintHeading(name: string, g: GroupEls) {
        g.heading.textContent = `${g.collapsed ? "▸" : "▾"} ${name} (${g.count})`;
    }

    const stats = new Map<string, Stat>();
    const rowEls = new Map<string, RowEls>();

    let visible = false;
    let status: ComponentStatus | null = null;
    let adv: AdvancedData | null = null;
    let rows: Row[] = [];
    let filter = "";

    function keyOf(row: Row): string {
        return `${row.group}|${row.name}`;
    }

    /// Registra mín/máx/media aunque la vista esté oculta, como HWiNFO
    function ingest() {
        if (!status) return;

        rows = collect(status, adv);

        for (const row of rows) {
            if (row.value === null) continue;

            const key = keyOf(row);
            const st = stats.get(key);

            if (!st) {
                stats.set(key, {
                    min: row.value,
                    max: row.value,
                    sum: row.value,
                    count: 1,
                    history: [row.value],
                });
                continue;
            }

            st.min = Math.min(st.min, row.value);
            st.max = Math.max(st.max, row.value);
            st.sum += row.value;
            st.count += 1;
            st.history.push(row.value);

            if (st.history.length > HISTORY) st.history.shift();
        }
    }

    function buildRow(row: Row): RowEls {
        const tr = document.createElement("tr");

        const name = document.createElement("td");
        name.textContent = row.name;

        const cur = document.createElement("td");
        tr.append(name, cur);

        if (row.text !== undefined) {
            cur.className = "adv-text";
            cur.colSpan = 5;
            return { tr, cur };
        }

        const min = document.createElement("td");
        const max = document.createElement("td");
        const avg = document.createElement("td");
        const graph = document.createElement("td");

        const svg = document.createElementNS(SVG_NS, "svg");
        svg.setAttribute("width", String(SPARK_W));
        svg.setAttribute("height", String(SPARK_H));
        svg.setAttribute("viewBox", `0 0 ${SPARK_W} ${SPARK_H}`);

        const line = document.createElementNS(SVG_NS, "polyline");
        line.setAttribute("fill", "none");
        line.setAttribute("stroke", "currentColor");
        line.setAttribute("stroke-width", "1.2");

        svg.appendChild(line);
        graph.appendChild(svg);
        tr.append(min, max, avg, graph);

        return { tr, cur, min, max, avg, line };
    }

    function paint() {
        if (!visible) return;

        const counts = new Map<string, number>();
        const seen = new Set<string>();

        for (const row of rows) {
            const g = groups.get(row.group);

            if (!g) continue;

            counts.set(row.group, (counts.get(row.group) ?? 0) + 1);

            const key = keyOf(row);
            seen.add(key);

            let els = rowEls.get(key);

            if (!els) {
                els = buildRow(row);
                rowEls.set(key, els);
                g.body.appendChild(els.tr);
            }

            els.tr.style.display =
            !filter || `${row.group} ${row.name}`.toLowerCase().includes(filter) ? "" : "none";

            if (row.text !== undefined) {
                els.cur.textContent = row.text;
                continue;
            }

            els.cur.textContent = row.value === null ? "" : fmt(row.value, row);

            const st = stats.get(key);

            if (st && els.min && els.max && els.avg && els.line) {
                els.min.textContent = fmt(st.min, row);
                els.max.textContent = fmt(st.max, row);
                els.avg.textContent = fmt(st.sum / st.count, row);
                els.line.setAttribute("points", sparkPoints(st.history));
            }
        }

        // Filas que antes tenían dato y ahora no: se ocultan en vez de mostrar N/A
        for (const [key, els] of rowEls) {
            if (!seen.has(key)) els.tr.style.display = "none";
        }

        for (const [name, g] of groups) {
            g.count = counts.get(name) ?? 0;
            g.section.style.display = g.count > 0 ? "" : "none";
            paintHeading(name, g);
        }
    }

    search.addEventListener("input", () => {
        filter = search.value.trim().toLowerCase();
        paint();
    });

    reset.addEventListener("click", () => {
        stats.clear();
        ingest();
        paint();
    });

    onStatus((s) => {
        status = s;
        ingest();
        paint();
    });

    onAdvanced((a) => {
        adv = a;
    });

    void startAdvanced();

    return {
        setVisible(next) {
            visible = next;
            root.style.display = next ? "block" : "none";
            paint();
        },
    };
}
