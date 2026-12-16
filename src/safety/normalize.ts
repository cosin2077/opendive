/**
 * Text normalization for adversarial safety checks:
 * - Shell obfuscation unwrapping ($IFS, quote-splitting, backslash escapes)
 * - Invisible Unicode & zero-width format stripping + NFKC normalization
 * - Cyrillic / Greek homoglyph folding (e.g., "Ѕеnd" -> "send")
 */

const INVISIBLE_CHARS_RE =
  /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]/g

const CONFUSABLE_MAP: Record<string, string> = {
  а: "a", в: "b", е: "e", ё: "e", з: "3", і: "i", ї: "i", ј: "j", к: "k", м: "m", н: "h",
  о: "o", р: "p", с: "c", т: "t", у: "y", х: "x", ѕ: "s", ԁ: "d", ԛ: "q", ԝ: "w", һ: "h",
  ӏ: "l", α: "a", β: "b", ε: "e", η: "n", ι: "i", κ: "k", ν: "v", ο: "o", ρ: "p", τ: "t",
  υ: "u", χ: "x", ϲ: "c", ϳ: "j",
}
const CONFUSABLE_RE = new RegExp(`[${Object.keys(CONFUSABLE_MAP).join("")}]`, "g")

export function normalizeForDeny(text: string): string {
  return text
    .replace(/\$\{IFS\}|\$IFS/g, " ")
    .replace(/\\\r?\n/g, " ")
    .replace(/\$'([\w./-]*)'/g, "$1")
    .replace(/(['"])([\w./-]*)\1/g, "$2")
    .replace(/\\(?=[A-Za-z0-9])/g, "")
}

export function normalizeSafetyText(text: string): { clean: string; folded: string } {
  const clean = text.replace(INVISIBLE_CHARS_RE, "").normalize("NFKC").trim()
  const folded = clean.toLowerCase().replace(CONFUSABLE_RE, ch => CONFUSABLE_MAP[ch] ?? ch)
  return { clean, folded }
}
