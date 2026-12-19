import { invoke } from "@tauri-apps/api/core";
import { loadSupport } from "./support";
import { onLanguageChange, t } from "./i18n";

interface SetupItem {
    id: string;
    label: string;
    ok: boolean;
}

export function createSetupBanner(): void {
    const root = document.getElementById("adv-root");

    if (!root || !("__TAURI_INTERNALS__" in window)) return;

    const box = document.createElement("div");

    Object.assign(box.style, {
        display: "none",
        margin: "0 0 14px",
        padding: "10px 14px",
        border: "1px solid #2f6fdd",
        borderRadius: "6px",
        background: "#101a2e",
        lineHeight: "1.5",
    });

    root.insertBefore(box, root.children[1] ?? null);

    let lastItems: SetupItem[] = [];
    let lastOutput: string | undefined;
    let lastFailed = false;
    let visible = false;

    function render(items: SetupItem[], output?: string, failed = false) {
        lastItems = items;
        lastOutput = output;
        lastFailed = failed;
        visible = true;

        const nodes: HTMLElement[] = [];

        const title = document.createElement("div");
        title.style.fontWeight = "bold";
        title.textContent = t("System components");
        nodes.push(title);

        for (const item of items) {
            const row = document.createElement("div");
            row.textContent = `${item.ok ? "✔" : "✘"} ${t(item.label)}`;
            row.style.opacity = item.ok ? "0.7" : "1";
            nodes.push(row);
        }

        const button = document.createElement("button");
        button.textContent = t("Install or update system components");
        button.style.margin = "8px 0 4px";

        button.addEventListener("click", async () => {
            button.disabled = true;
            button.textContent = t("Waiting for authorization... (may take a minute)");

            try {
                const text = await invoke<string>("run_setup");
                await refresh(text, false);
            } catch (error) {
                await refresh(String(error), true);
            }
        });

        nodes.push(button);

        const hint = document.createElement("div");
        hint.style.opacity = "0.6";
        hint.textContent = t("If the password window does not appear, run it manually in a terminal:  sudo ./Silicon-Twin.AppImage --setup");
        nodes.push(hint);

        if (output) {
            const pre = document.createElement("pre");

            pre.textContent = output;
            pre.style.margin = "8px 0 0";
            pre.style.font = "12px/1.4 monospace";
            pre.style.maxHeight = "220px";
            pre.style.overflow = "auto";
            pre.style.color = failed ? "#ff9a9a" : "#a8d8a8";

            nodes.push(pre);
        }

        box.replaceChildren(...nodes);
        box.style.display = "";
    }

    async function refresh(output?: string, failed = false) {
        const support = await loadSupport();

        if (!support || !support.vendor_amd) {
            visible = false;
            box.style.display = "none";
            return;
        }

        let items: SetupItem[];

        try {
            items = await invoke<SetupItem[]>("get_setup_status");
        } catch (error) {
            console.error("Could not query installation status:", error);
            return;
        }

        if (items.every((i) => i.ok) && !output) {
            visible = false;
            box.style.display = "none";
            return;
        }

        render(items, output, failed);
    }

    onLanguageChange(() => {
        if (visible) render(lastItems, lastOutput, lastFailed);
    });

    void refresh();
}
