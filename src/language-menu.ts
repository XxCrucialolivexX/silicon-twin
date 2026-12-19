import {
    LANGUAGES,
    getLanguage,
    onLanguageChange,
    setLanguage,
    t,
    type Language,
} from "./i18n";

export function createLanguageSelect(): HTMLSelectElement {
    const select = document.createElement("select");

    Object.assign(select.style, {
        appearance: "none",
        WebkitAppearance: "none",
        border: "1px solid #2b313f",
        borderRadius: "6px",
        padding: "5px 24px 5px 10px",
        cursor: "pointer",
        color: "#ffffff",
        font: "inherit",
        backgroundColor: "#0b0d12",
        backgroundImage: "url(\"data:image/svg+xml;utf8,<svg xmlns='http://w3.org' width='10' height='6' viewBox='0 0 10 6'><path fill='%23ffffff' d='M0 0l5 6 5-6z'/></svg>\")",
        backgroundRepeat: "no-repeat",
        backgroundPosition: "right 8px center",
        maxWidth: "130px",
    });

    select.classList.add("language-select");

    for (const language of LANGUAGES) {
        const option = document.createElement("option");
        option.value = language.code;
        option.textContent = language.label;
        select.appendChild(option);
    }

    function sync() {
        select.value = getLanguage();
        select.title = t("Language");
        select.setAttribute("aria-label", t("Language"));
    }

    select.addEventListener("change", () => setLanguage(select.value as Language));
    onLanguageChange(sync);
    sync();

    return select;
}
