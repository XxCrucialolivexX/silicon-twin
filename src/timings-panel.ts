import { invoke } from "@tauri-apps/api/core";
import { UMC_FIELDS, type UmcField } from "./umc-fields";
import {
    loadSupport,
    umcReason,
    createSupportBanner,
    type Support,
} from "./support";
import { onLanguageChange, t } from "./i18n";

interface UmcDump {
    lines: string[];
    found: boolean;
}

const LINE_RE = /^ch(\d+)\s+0x([0-9A-Fa-f]+)\s*=\s*0x([0-9A-Fa-f]+)$/;

/// "canal:desplazamiento" -> valor del registro
type Regs = Map<string, number>;

function parse(dump: UmcDump): { regs: Regs; channels: number[] } {
    const regs: Regs = new Map();
    const channels = new Set<number>();

    for (const line of dump.lines) {
        const m = LINE_RE.exec(line);

        if (!m) continue;

        const ch = Number(m[1]);
        const addr = parseInt(m[2], 16);
        const value = parseInt(m[3], 16) >>> 0;

        // La base de cada canal es múltiplo de 0x10000: el resto es el registro
        regs.set(`${ch}:${addr & 0xffff}`, value);
        channels.add(ch);
    }

    return { regs, channels: [...channels].sort((a, b) => a - b) };
}

function decode(value: number, lo: number, hi: number): number {
    const width = hi - lo + 1;
    return (value >>> lo) & (2 ** width - 1);
}

function hex(v: number): string {
    return `0x${(v >>> 0).toString(16).toUpperCase().padStart(8, "0")}`;
}

function makeRow(name: string, value: string): HTMLDivElement {
    const row = document.createElement("div");

    row.style.display = "flex";
    row.style.justifyContent = "space-between";
    row.style.gap = "24px";
    row.style.padding = "2px 10px";

    const left = document.createElement("span");
    left.textContent = name;

    const right = document.createElement("span");
    right.textContent = value;

    row.append(left, right);
    return row;
}

function formatValue(v: number, f: UmcField): string {
    if (f.labels) return t(f.labels[v] ?? String(v));

    const text = v.toFixed(f.decimals ?? 0);

    return f.unit ? `${text} ${f.unit}` : text;
}

/// Valor de un campo en cada canal; si coinciden se muestra uno solo.
/// null si ningún canal tiene el registro (la fila no se muestra).
function fieldText(f: UmcField, regs: Regs, channels: number[]): string | null {
    const values = channels
    .map((ch) => {
        const raw = regs.get(`${ch}:${f.reg}`);

        return raw === undefined ? null : decode(raw, f.lo, f.hi) * (f.scale ?? 1);
    })
    .filter((v): v is number => v !== null);

    if (values.length === 0) return null;

    const same = values.every((v) => v === values[0]);

    return same
    ? formatValue(values[0], f)
    : values.map((v) => formatValue(v, f)).join(" / ");
}

/// Añade la sección "Memoria · Timings" al final de la vista avanzada
/// (y el aviso de soporte al principio)
export function createTimingsPanel(): void {
    const root = document.getElementById("adv-root");

    if (!root) {
        console.warn("Could not find #adv-root: the timings panel will not be shown.");
        return;
    }

    createSupportBanner();

    const section = document.createElement("section");
    const heading = document.createElement("h2");
    const body = document.createElement("div");

    section.append(heading, body);
    root.appendChild(section);

    let collapsed = false;
    let lastDump: UmcDump | null = null;
    let lastSupport: Support | null = null;

    function paintHeading() {
        heading.textContent = `${collapsed ? "▸" : "▾"} ${t("Memory · Timings")}`;
    }

    heading.addEventListener("click", () => {
        collapsed = !collapsed;
        body.style.display = collapsed ? "none" : "";
        paintHeading();
    });

    function note(text: string, color?: string): HTMLDivElement {
        const el = document.createElement("div");

        el.textContent = text;
        el.style.padding = "6px 10px";
        el.style.opacity = color ? "1" : "0.7";

        if (color) el.style.color = color;

        return el;
    }

    function reloadButton(): HTMLButtonElement {
        const reload = document.createElement("button");

        reload.textContent = t("Reload");
        reload.style.margin = "6px 10px";
        reload.addEventListener("click", () => void load());

        return reload;
    }

    function showUnsupported(s: Support) {
        lastDump = null;
        lastSupport = s;

        body.replaceChildren(
            reloadButton(),
            note(t("Timings unavailable: {reason}", { reason: umcReason(s) }))
        );
    }

    function show(dump: UmcDump, support: Support | null) {
        lastDump = dump;
        lastSupport = support;

        const nodes: HTMLElement[] = [reloadButton()];

        if (!dump.found) {
            nodes.push(
                note(
                    t("No data: the silicon-twin-umc service did not leave /run/silicon-twin/umc.txt (did it run at boot?)")
                )
            );
            body.replaceChildren(...nodes);
            return;
        }

        const { regs, channels } = parse(dump);

        nodes.push(
            note(
                t("Registers read: {n} (channels: {channels}). They are read once, at boot. Values are in clock cycles.", {
                    n: regs.size,
                    channels: channels.join(", ") || t("none"),
                })
            )
        );

        if (support?.umc === "experimental") {
            nodes.push(
                note(
                    t("Experimental: decoding is only verified on Zen 3 (Ryzen 5000) with DDR4. On this processor values may be incorrect."),
                     "#e0b44c"
                )
            );
        } else {
            nodes.push(note(t("Decoding verified on Zen 3 (Vermeer) with DDR4.")));
        }

        let group = "";

        for (const f of UMC_FIELDS) {
            const text = fieldText(f, regs, channels);

            // Sin dato no se muestra la fila (ni queda un grupo vacío)
            if (text === null) continue;

            if (f.group !== group) {
                group = f.group;

                const h = document.createElement("div");
                h.textContent = t(group);
                h.style.fontWeight = "bold";
                h.style.opacity = "0.75";
                h.style.padding = "6px 10px 2px";
                nodes.push(h);
            }

            nodes.push(makeRow(t(f.name), text));
        }

        // Registros crudos con contenido (ni 0 ni todo unos), por si hay que revisarlos
        const details = document.createElement("details");
        const summary = document.createElement("summary");
        const pre = document.createElement("pre");

        summary.textContent = t("Raw registers (only those with content)");
        summary.style.cursor = "pointer";
        summary.style.padding = "6px 10px";

        pre.style.margin = "0";
        pre.style.padding = "6px 10px";
        pre.style.font = "12px/1.4 monospace";
        pre.style.maxHeight = "320px";
        pre.style.overflow = "auto";

        const rows: string[] = [];

        for (const ch of channels) {
            for (const [key, value] of regs) {
                const [c, off] = key.split(":").map(Number);

                if (c !== ch || value === 0 || value === 0xffffffff) continue;

                rows.push(
                    `ch${ch} +0x${off.toString(16).toUpperCase().padStart(3, "0")} = ${hex(value)}`
                );
            }
        }

        pre.textContent = rows.join("\n");

        details.append(summary, pre);
        nodes.push(details);

        body.replaceChildren(...nodes);
    }

    async function load() {
        if (!("__TAURI_INTERNALS__" in window)) {
            show({ lines: [], found: false }, null);
            return;
        }

        const support = await loadSupport();

        // Sin soporte (DDR5, sin ryzen_smu...) no se decodifica nada
        if (support && support.umc === "unsupported") {
            showUnsupported(support);
            return;
        }

        try {
            show(await invoke<UmcDump>("get_umc_dump"), support);
        } catch (error) {
            console.error("Could not read the UMC dump:", error);
            show({ lines: [], found: false }, support);
        }
    }

    onLanguageChange(() => {
        paintHeading();

        if (lastDump) {
            show(lastDump, lastSupport);
        } else if (lastSupport?.umc === "unsupported") {
            showUnsupported(lastSupport);
        }
    });

    paintHeading();
    void load();
}
