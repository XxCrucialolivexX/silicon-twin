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
                formatRate,
                    type ComponentStatus,
} from "./sensors";
import { onLanguageChange, t } from "./i18n";

// Nombres exactos de los objetos dentro de placa.glb (sin la placa)
const TARGETS = ["cpu", "gpu", "ram", "nvme"] as const;
type Target = (typeof TARGETS)[number];

export interface TemperatureLabels {
    attach(board: THREE.Group): void;
    render(scene: THREE.Scene, camera: THREE.Camera): void;
    resize(width: number, height: number): void;
}

function makeRow(name: string, value: string): HTMLDivElement {
    const row = document.createElement("div");
    row.textContent = `${name}: ${value}`;
    return row;
}

/// Devuelve las filas de cada componente
function rowsFor(key: Target, status: ComponentStatus): HTMLDivElement[] {
    switch (key) {
        case "cpu":
        case "gpu": {
            const s = status[key];
            return [
                makeRow(t("Temp"), formatTemp(s.temp_c)),
                makeRow(t("Usage"), formatUsage(s.usage_pct)),
                makeRow(t("Power"), formatPower(s.power_w)),
            ];
        }

        case "ram": {
            const s = status.ram;
            return [
                makeRow(t("Temp"), formatTemp(s.temp_c)),
                makeRow(t("Usage"), formatUsage(s.usage_pct)),
            ];
        }

        case "nvme": {
            const s = status.nvme;
            return [
                makeRow(t("Temp"), formatTemp(s.temp_c)),
                makeRow(t("Read"), formatRate(s.read_mbs)),
                makeRow(t("Write"), formatRate(s.write_mbs)),
            ];
        }
    }
}

export function createTemperatureLabels(): TemperatureLabels {
    const cssRenderer = new CSS2DRenderer();
    cssRenderer.setSize(window.innerWidth, window.innerHeight);

    const el = cssRenderer.domElement;
    el.style.position = "absolute";
    el.style.top = "0";
    el.style.left = "0";
    // Que el clic siga llegando al canvas para la selección de componentes
    el.style.pointerEvents = "none";
    document.body.appendChild(el);

    const labels = new Map<Target, CSS2DObject>();
    let root: THREE.Group | null = null;
    let latest: ComponentStatus | null = null;

    function paint() {
        if (!latest) return;

        for (const key of TARGETS) {
            const label = labels.get(key);
            if (label) {
                label.element.replaceChildren(...rowsFor(key, latest));
            }
        }
    }

    onStatus((status) => {
        latest = status;
        paint();
    });

    onLanguageChange(paint);

    return {
        attach(board) {
            root = board;
            board.updateMatrixWorld(true);

            for (const key of TARGETS) {
                const obj = board.getObjectByName(key);

                if (!obj) {
                    console.warn(`Could not find object "${key}" in placa.glb`);
                    continue;
                }

                const center = new THREE.Box3()
                .setFromObject(obj)
                .getCenter(new THREE.Vector3());

                const div = document.createElement("div");
                div.className = "temp-label";
                div.textContent = "--";

                const label = new CSS2DObject(div);

                // Anclamos la etiqueta como hija del propio componente
                label.position.copy(obj.worldToLocal(center));
                obj.add(label);

                labels.set(key, label);
            }
        },

        render(scene, camera) {
            // La placa sale de la escena al entrar en un componente:
            // en ese caso ocultamos todas las etiquetas
            const boardVisible = root !== null && root.parent !== null;

            el.style.display = boardVisible ? "" : "none";

            if (boardVisible) {
                cssRenderer.render(scene, camera);
            }
        },

        resize(width, height) {
            cssRenderer.setSize(width, height);
        },
    };
}
