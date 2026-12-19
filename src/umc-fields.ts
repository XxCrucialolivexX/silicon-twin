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
        group: "Clock", name: "MEMCLK", reg: 0x200, lo: 0, hi: 6,
        scale: 100 / 3, unit: "MHz", decimals: 1,
    },
{
    group: "Clock", name: "Effective speed", reg: 0x200, lo: 0, hi: 6,
    scale: 200 / 3, unit: "MT/s", decimals: 0,
},

// ---------- Primarios ----------
{ group: "Primary", name: "tCL", reg: 0x204, lo: 0, hi: 5 },
{ group: "Primary", name: "tRCDRD", reg: 0x204, lo: 16, hi: 21 },
{ group: "Primary", name: "tRCDWR", reg: 0x204, lo: 24, hi: 29 },
{ group: "Primary", name: "tRP", reg: 0x208, lo: 16, hi: 21 },
{ group: "Primary", name: "tRAS", reg: 0x204, lo: 8, hi: 14 },
{ group: "Primary", name: "tRC", reg: 0x208, lo: 0, hi: 7 },

// ---------- Secundarios ----------
{ group: "Secondary", name: "tRRDS", reg: 0x20c, lo: 0, hi: 4 },
{ group: "Secondary", name: "tRRDL", reg: 0x20c, lo: 8, hi: 12 },
{ group: "Secondary", name: "tFAW", reg: 0x210, lo: 0, hi: 7 },
{ group: "Secondary", name: "tWTRS", reg: 0x214, lo: 8, hi: 12 },
{ group: "Secondary", name: "tWTRL", reg: 0x214, lo: 16, hi: 22 },
{ group: "Secondary", name: "tWR", reg: 0x218, lo: 0, hi: 7 },
{ group: "Secondary", name: "tRTP", reg: 0x20c, lo: 24, hi: 28 },
{ group: "Secondary", name: "tCWL", reg: 0x214, lo: 0, hi: 5 },
{ group: "Secondary", name: "tRDWR", reg: 0x228, lo: 8, hi: 13 },
{ group: "Secondary", name: "tWRRD", reg: 0x228, lo: 0, hi: 3 },

// ---------- Refresco ----------
{ group: "Refresh", name: "tRFC", reg: 0x260, lo: 0, hi: 10 },
{ group: "Refresh", name: "tRFC2", reg: 0x260, lo: 11, hi: 21 },
{ group: "Refresh", name: "tRFC4", reg: 0x260, lo: 22, hi: 31 },

// ---------- Lectura a lectura ----------
{ group: "Read to read", name: "tRDRDSC", reg: 0x220, lo: 16, hi: 19 },
{ group: "Read to read", name: "tRDRDSCL", reg: 0x220, lo: 24, hi: 29 },
{ group: "Read to read", name: "tRDRDSD", reg: 0x220, lo: 8, hi: 11 },
{ group: "Read to read", name: "tRDRDDD", reg: 0x220, lo: 0, hi: 3 },

// ---------- Escritura a escritura ----------
{ group: "Write to write", name: "tWRWRSC", reg: 0x224, lo: 16, hi: 19 },
{ group: "Write to write", name: "tWRWRSCL", reg: 0x224, lo: 24, hi: 29 },
{ group: "Write to write", name: "tWRWRSD", reg: 0x224, lo: 8, hi: 11 },
{ group: "Write to write", name: "tWRWRDD", reg: 0x224, lo: 0, hi: 3 },

// ---------- Comandos ----------
{
    group: "Commands", name: "Cmd2T", reg: 0x200, lo: 10, hi: 10,
    labels: { 0: "1T", 1: "2T" },
},
{
    group: "Commands", name: "Gear Down Mode", reg: 0x200, lo: 11, hi: 11,
    labels: { 0: "Disabled", 1: "Enabled" },
},
];
