/// Un campo (timing) dentro de un registro del UMC.
/// `reg` es el desplazamiento dentro del canal (0x204 = 0x50204 en el canal 0),
/// y `lo`..`hi` son los bits que lo forman (ambos incluidos).
export interface UmcField {
    group: string;
    name: string;
    reg: number;
    lo: number;
    hi: number;
    /// Multiplicador del valor bruto (para relojes)
    scale?: number;
    unit?: string;
    decimals?: number;
    /// Texto para cada valor (por ejemplo 0 -> "1T")
    labels?: Record<number, string>;
}

/// Bloque activo del UMC (el de +0x200). Comprobado el 2026-12-05 contra la BIOS
/// en un Ryzen 7 5700X (Zen 3, Vermeer) con una ASUS Prime B550-Plus y dos
/// módulos DDR4-3733, cambiando valores en la BIOS y comprobando el volcado.
/// No está comprobado en otras generaciones ni con DDR5.
export const UMC_FIELDS: UmcField[] = [
    // ---------- Reloj ----------
    {
        group: "Reloj", name: "MEMCLK", reg: 0x200, lo: 0, hi: 6,
        scale: 100 / 3, unit: "MHz", decimals: 1,
    },
{
    group: "Reloj", name: "Velocidad efectiva", reg: 0x200, lo: 0, hi: 6,
    scale: 200 / 3, unit: "MT/s", decimals: 0,
},

// ---------- Primarios ----------
{ group: "Primarios", name: "tCL", reg: 0x204, lo: 0, hi: 5 },
{ group: "Primarios", name: "tRCDRD", reg: 0x204, lo: 16, hi: 21 },
{ group: "Primarios", name: "tRCDWR", reg: 0x204, lo: 24, hi: 29 },
{ group: "Primarios", name: "tRP", reg: 0x208, lo: 16, hi: 21 },
{ group: "Primarios", name: "tRAS", reg: 0x204, lo: 8, hi: 14 },
{ group: "Primarios", name: "tRC", reg: 0x208, lo: 0, hi: 7 },

// ---------- Secundarios ----------
{ group: "Secundarios", name: "tRRDS", reg: 0x20c, lo: 0, hi: 4 },
{ group: "Secundarios", name: "tRRDL", reg: 0x20c, lo: 8, hi: 12 },
{ group: "Secundarios", name: "tFAW", reg: 0x210, lo: 0, hi: 7 },
{ group: "Secundarios", name: "tWTRS", reg: 0x214, lo: 8, hi: 12 },
{ group: "Secundarios", name: "tWTRL", reg: 0x214, lo: 16, hi: 22 },
{ group: "Secundarios", name: "tWR", reg: 0x218, lo: 0, hi: 7 },
{ group: "Secundarios", name: "tRTP", reg: 0x20c, lo: 24, hi: 28 },
{ group: "Secundarios", name: "tCWL", reg: 0x214, lo: 0, hi: 5 },
{ group: "Secundarios", name: "tRDWR", reg: 0x228, lo: 8, hi: 13 },
{ group: "Secundarios", name: "tWRRD", reg: 0x228, lo: 0, hi: 3 },

// ---------- Refresco ----------
{ group: "Refresco", name: "tRFC", reg: 0x260, lo: 0, hi: 10 },
{ group: "Refresco", name: "tRFC2", reg: 0x260, lo: 11, hi: 21 },
{ group: "Refresco", name: "tRFC4", reg: 0x260, lo: 22, hi: 31 },

// ---------- Lectura a lectura ----------
{ group: "Lectura a lectura", name: "tRDRDSC", reg: 0x220, lo: 16, hi: 19 },
{ group: "Lectura a lectura", name: "tRDRDSCL", reg: 0x220, lo: 24, hi: 29 },
{ group: "Lectura a lectura", name: "tRDRDSD", reg: 0x220, lo: 8, hi: 11 },
{ group: "Lectura a lectura", name: "tRDRDDD", reg: 0x220, lo: 0, hi: 3 },

// ---------- Escritura a escritura ----------
{ group: "Escritura a escritura", name: "tWRWRSC", reg: 0x224, lo: 16, hi: 19 },
{ group: "Escritura a escritura", name: "tWRWRSCL", reg: 0x224, lo: 24, hi: 29 },
{ group: "Escritura a escritura", name: "tWRWRSD", reg: 0x224, lo: 8, hi: 11 },
{ group: "Escritura a escritura", name: "tWRWRDD", reg: 0x224, lo: 0, hi: 3 },

// ---------- Comandos ----------
{
    group: "Comandos", name: "Cmd2T", reg: 0x200, lo: 10, hi: 10,
    labels: { 0: "1T", 1: "2T" },
},
{
    group: "Comandos", name: "Gear Down Mode", reg: 0x200, lo: 11, hi: 11,
    labels: { 0: "Desactivado", 1: "Activado" },
},
];
