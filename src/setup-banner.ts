import { invoke } from "@tauri-apps/api/core";
import { loadSupport } from "./support";

interface SetupItem {
    id: string;
    label: string;
    ok: boolean;
}

/// Aviso con botón «Instalar o actualizar componentes del sistema».
/// Solo aparece en procesadores AMD y si falta o está desactualizado algo.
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

    // Justo debajo de la barra superior
    root.insertBefore(box, root.children[1] ?? null);

    function render(items: SetupItem[], output?: string, failed = false) {
        const nodes: HTMLElement[] = [];

        const title = document.createElement("div");
        title.style.fontWeight = "bold";
        title.textContent = "Componentes del sistema";
        nodes.push(title);

        for (const item of items) {
            const row = document.createElement("div");
            row.textContent = `${item.ok ? "✔" : "✘"} ${item.label}`;
            row.style.opacity = item.ok ? "0.7" : "1";
            nodes.push(row);
        }

        const button = document.createElement("button");
        button.textContent = "Instalar o actualizar componentes del sistema";
        button.style.margin = "8px 0 4px";

        button.addEventListener("click", async () => {
            button.disabled = true;
            button.textContent = "Esperando autorización... (puede tardar un minuto)";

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
        hint.textContent =
        "Si no aparece la ventana de contraseña, ejecútalo a mano en una terminal:  sudo ./Silicon-Twin.AppImage --setup";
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
            box.style.display = "none";
            return;
        }

        let items: SetupItem[];

        try {
            items = await invoke<SetupItem[]>("get_setup_status");
        } catch (error) {
            console.error("No se pudo consultar el estado de la instalación:", error);
            return;
        }

        // Si todo está al día, solo se muestra el resultado de una instalación recién hecha
        if (items.every((i) => i.ok) && !output) {
            box.style.display = "none";
            return;
        }

        render(items, output, failed);
    }

    void refresh();
}
