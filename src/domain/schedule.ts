/** Horario de la tienda en línea. Días 1=Lunes … 7=Domingo, minutos desde medianoche. */

export type ShopHour = {
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
};

/** México central. Sin horario de verano desde 2022. */
const TZ_OFFSET_MINUTES = -360;
const DAY_MINUTES = 24 * 60;
const DAY_MS = 86_400_000;

function shifted(date: Date) {
  return new Date(date.getTime() + TZ_OFFSET_MINUTES * 60_000);
}

export function localDayOfWeek(date: Date) {
  const day = shifted(date).getUTCDay(); // 0=Domingo
  return day === 0 ? 7 : day;
}

export function localMinuteOfDay(date: Date) {
  const local = shifted(date);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}

export function isOpenAt(date: Date, hours: ShopHour[]) {
  const day = localDayOfWeek(date);
  const minute = localMinuteOfDay(date);
  return hours.some((row) => row.dayOfWeek === day && minute >= row.startMinute && minute < row.endMinute);
}

export function nextOpenAt(from: Date, hours: ShopHour[]) {
  if (!hours.length) return null;
  const local = shifted(from);
  for (let offset = 0; offset <= 14; offset += 1) {
    const day = new Date(local.getTime() + offset * DAY_MS);
    const dayOfWeek = day.getUTCDay() === 0 ? 7 : day.getUTCDay();
    const intervals = hours
      .filter((row) => row.dayOfWeek === dayOfWeek)
      .sort((left, right) => left.startMinute - right.startMinute);
    for (const interval of intervals) {
      const candidate = new Date(
        Date.UTC(
          day.getUTCFullYear(),
          day.getUTCMonth(),
          day.getUTCDate(),
          0,
          interval.startMinute,
        ) -
          TZ_OFFSET_MINUTES * 60_000,
      );
      if (candidate.getTime() > from.getTime()) return candidate;
    }
  }
  return null;
}

export function normalizeShopHours(hours: ShopHour[]) {
  const normalized = hours
    .map((row) => ({
      dayOfWeek: Math.round(row.dayOfWeek),
      startMinute: Math.round(row.startMinute),
      endMinute: Math.round(row.endMinute),
    }))
    .sort((left, right) => left.dayOfWeek - right.dayOfWeek || left.startMinute - right.startMinute);
  for (const row of normalized) {
    if (row.dayOfWeek < 1 || row.dayOfWeek > 7) throw new Error("Día de la semana inválido");
    if (
      !Number.isInteger(row.startMinute) ||
      !Number.isInteger(row.endMinute) ||
      row.startMinute < 0 ||
      row.endMinute > DAY_MINUTES ||
      row.startMinute >= row.endMinute
    ) {
      throw new Error("Horario inválido");
    }
  }
  for (let index = 1; index < normalized.length; index += 1) {
    const previous = normalized[index - 1];
    const current = normalized[index];
    if (previous.dayOfWeek === current.dayOfWeek && current.startMinute < previous.endMinute) {
      throw new Error("Hay horarios traslapados en el mismo día");
    }
  }
  return normalized;
}

export function parseClock(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

export function clockFromMinutes(value: number) {
  const safe = Math.max(0, Math.min(DAY_MINUTES, value));
  if (safe >= DAY_MINUTES) return "23:59";
  const hour = Math.floor(safe / 60);
  const minute = safe % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export const DAY_LABELS = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
