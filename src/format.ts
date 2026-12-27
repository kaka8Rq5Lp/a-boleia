const LUANDA_OFFSET_MS = 60 * 60 * 1000;
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"] as const;
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const;
const MONTHS_LONG = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
] as const;

const pad2 = (n: number) => String(n).padStart(2, "0");

function luandaDate(value: string | number | Date): Date {
  const ms = typeof value === "number" ? value : value instanceof Date ? value.getTime() : Date.parse(value);
  return new Date(ms + LUANDA_OFFSET_MS);
}

/** Formats an integer Kz amount with dot thousands separators, e.g. 1200 -> "1.200 Kz". */
export function formatKz(amount: number): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? "-" : "";
  const digits = Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}${digits} Kz`;
}

export function formatRating(rating: number): string {
  return rating.toFixed(1).replace(".", ",");
}

/** Time (HH:mm) in Africa/Luanda for an ISO 8601 timestamp. */
export function formatDepartureTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "--:--";
  const d = luandaDate(ms);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** Short date in Luanda, e.g. "sex, 27 dez". */
export function formatDepartureDate(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const d = luandaDate(ms);
  return `${WEEKDAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** Long date in Luanda, e.g. "sexta-feira, 27 de dezembro". */
export function formatLongDate(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const d = luandaDate(ms);
  return `${WEEKDAYS[d.getUTCDay()]}, ${d.getUTCDate()} de ${MONTHS_LONG[d.getUTCMonth()]}`;
}

/** ISO 8601 timestamp with Angola's +01:00 offset. */
export function angolaIso(date: Date = new Date()): string {
  return new Date(date.getTime() + LUANDA_OFFSET_MS).toISOString().replace("Z", "+01:00");
}

/** Calendar date (YYYY-MM-DD) in Luanda for today + offsetDays. */
export function angolaDateInput(offsetDays = 0): string {
  const d = new Date(Date.now() + LUANDA_OFFSET_MS + offsetDays * 24 * 60 * 60 * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** Calendar date (YYYY-MM-DD) in Luanda for an ISO timestamp. */
export function angolaDateKey(value: string | number | Date): string {
  const ms = typeof value === "number" ? value : value instanceof Date ? value.getTime() : Date.parse(value);
  if (Number.isNaN(ms)) return "";
  const d = luandaDate(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** UI date label (DD/MM/YYYY) for today + offsetDays in Luanda. */
export function defaultDateLabel(offsetDays = 1): string {
  const [year, month, day] = angolaDateInput(offsetDays).split("-");
  return `${day}/${month}/${year}`;
}

/** Parses a DD/MM/YYYY label into YYYY-MM-DD, or null when invalid. */
export function parseDateLabel(label: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(label.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** Parses HH:mm (24h) into a normalized label, or null when invalid. */
export function parseTimeLabel(label: string): string | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(label.trim());
  if (!match) return null;
  return `${pad2(Number(match[1]))}:${match[2]}`;
}

/** Builds an ISO 8601 +01:00 departure timestamp from UI date and time fields. */
export function buildDepartureIso(dateLabel: string, timeLabel: string): string | null {
  const date = parseDateLabel(dateLabel);
  const time = parseTimeLabel(timeLabel);
  if (!date || !time) return null;
  return `${date}T${time}:00+01:00`;
}

export function normalizeText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
