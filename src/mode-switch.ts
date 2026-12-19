import { createAdvancedView } from "./advanced-view";
import { createTimingsPanel } from "./timings-panel";
import { createSetupBanner } from "./setup-banner";
import { onLanguageChange, t } from "./i18n";
import { createLanguageSelect } from "./language-menu";

type Mode = "interactive" | "advanced";

const STORAGE_KEY = "silicon-twin-mode";

let mode: Mode = "interactive";

try {
    if (localStorage.getItem(STORAGE_KEY) === "advanced") mode = "advanced";
} catch {
    // sin almacenamiento: se queda en interactivo
}

export function isAdvancedMode(): boolean {
    return mode === "advanced";
}

const view = createAdvancedView();
createTimingsPanel();
createSetupBanner();

// Botones fijos arriba a la derecha, por encima de las dos vistas
const bar = document.createElement("div");

Object.assign(bar.style, {
    position: "fixed",
    top: "10px",
    right: "12px",
    zIndex: "2000",
    display: "flex",
    gap: "4px",
    padding: "3px",
    background: "rgba(0, 0, 0, 0.7)",
              borderRadius: "8px",
              font: "13px system-ui, sans-serif",
});

function makeButton(label: string, target: Mode): HTMLButtonElement {
    const b = document.createElement("button");

    b.textContent = label;

    Object.assign(b.style, {
        border: "none",
        borderRadius: "6px",
        padding: "5px 12px",
        cursor: "pointer",
        color: "#fff",
        font: "inherit",
    });

    b.addEventListener("click", () => setMode(target));

    return b;
}

const interactiveBtn = makeButton(t("Interactive"), "interactive");
const advancedBtn = makeButton(t("Advanced"), "advanced");
const languageSelect = createLanguageSelect();

bar.append(interactiveBtn, advancedBtn, languageSelect);
document.body.appendChild(bar);

onLanguageChange(() => {
    interactiveBtn.textContent = t("Interactive");
    advancedBtn.textContent = t("Advanced");
});

function setMode(next: Mode) {
    mode = next;

    try {
        localStorage.setItem(STORAGE_KEY, next);
    } catch {
        // sin almacenamiento: el modo no se recuerda
    }

    const on = "#2f6fdd";
    const off = "transparent";

    interactiveBtn.style.background = next === "interactive" ? on : off;
    advancedBtn.style.background = next === "advanced" ? on : off;

    view.setVisible(next === "advanced");
}

setMode(mode);
