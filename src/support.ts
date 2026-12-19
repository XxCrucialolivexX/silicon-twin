import { invoke } from "@tauri-apps/api/core";
import { onLanguageChange, t } from "./i18n";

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

export async function loadSupport(): Promise<Support | null> {
    if (!("__TAURI_INTERNALS__" in window)) return null;

    try {
        return await invoke<Support>("get_support");
    } catch (error) {
        console.error("Could not query system support:", error);
        return null;
    }
}

export function describeCpu(s: Support): string {
    const parts = [
        s.cpu_name ?? t("Unknown CPU"),
        t("family {n}", { n: s.family ?? "?" }),
        t("model {n}", { n: s.model ?? "?" }),
    ];

    if (s.generation) parts.push(s.generation);

    return parts.join(", ");
}

export function umcReason(s: Support): string {
    if (!s.vendor_amd) {
        return t("this app is designed for AMD Ryzen processors.");
    }

    if (!s.smu_loaded) {
        return t("the ryzen_smu module is missing, required to read memory controller registers.");
    }

    if (s.ddr4 === false) {
        return t("DDR5 timings (Ryzen 7000 and 9000) are not implemented yet.");
    }

    if (s.ddr4 === null) {
        return t("memory type was not detected (is the ee1004 module loaded?).");
    }

    return t("this CPU generation is not supported yet.");
}

function notices(s: Support): string[] {
    const list: string[] = [];

    if (!s.vendor_amd) {
        list.push(
            t("This app is designed for AMD Ryzen processors. On your system only generic system sensors work.")
        );
        return list;
    }

    if (!s.verified_cpu) {
        list.push(
            t("Experimental compatibility: the app has only been tested on Ryzen 5000 \"Vermeer\" (family 25, model 33). Your system: {cpu}. Generic sensors (temperatures, usage, clocks, GPU, NVMe and RAM) work on any Ryzen, but CPU-dependent values may be incorrect.", {
                cpu: describeCpu(s),
            })
        );
    }

    if (!s.smu_loaded) {
        list.push(
            t("The ryzen_smu module is not loaded: without it there are no PBO limits, Ryzen voltages or memory timings.")
        );
    } else if (s.pm === "unsupported") {
        const version =
        s.pm_version === null
        ? t("unknown")
        : `0x${s.pm_version.toString(16).toUpperCase()}`;

        list.push(
            t("Your processor uses PM table version {version}, which is not supported yet: Ryzen limits, voltages and power are not shown. You can help add it (see the project README).", { version })
        );
    }

    if (s.smu_loaded && s.umc === "unsupported") {
        list.push(t("Memory timings unavailable: {reason}", { reason: umcReason(s) }));
    }

    return list;
}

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

    root.insertBefore(banner, root.children[1] ?? null);

    let latest: Support | null = null;

    function render(s: Support) {
        const list = notices(s);

        if (list.length === 0) {
            banner.style.display = "none";
            return;
        }

        banner.replaceChildren(
            ...list.map((text) => {
                const p = document.createElement("div");
                p.style.margin = "2px 0";
                p.textContent = text;
                return p;
            })
        );

        banner.style.display = "";
    }

    void loadSupport().then((s) => {
        if (!s) return;

        latest = s;
        render(s);
    });

    onLanguageChange(() => {
        if (latest) render(latest);
    });
}
