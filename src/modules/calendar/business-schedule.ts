import Holidays from "date-holidays";
import { z } from "zod";

export const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DATE_YYYYMMDD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export interface TenantScheduleConfig {
  timezone: string;
  workingDays: number[];
  startTime: string;
  endTime: string;
  lunchStart?: string | null | undefined;
  lunchEnd?: string | null | undefined;
  holidayCountry: string;
  holidayState?: string | null | undefined;
  customBlockedDates: string[];
  minNoticeMinutes: number;
}

export const DEFAULT_TENANT_SCHEDULE_CONFIG: TenantScheduleConfig = {
  timezone: "America/Sao_Paulo",
  workingDays: [1, 2, 3, 4, 5],
  startTime: "09:00",
  endTime: "18:00",
  lunchStart: null,
  lunchEnd: null,
  holidayCountry: "BR",
  holidayState: "SP",
  customBlockedDates: [],
  minNoticeMinutes: 60
};

export const tenantScheduleConfigSchema = z
  .object({
    timezone: z
      .string()
      .trim()
      .min(1, "Fuso horário é obrigatório")
      .max(100)
      .refine((tz) => {
        try {
          Intl.DateTimeFormat("en-US", { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, "Fuso horário IANA inválido"),
    workingDays: z
      .array(z.number().int().min(0).max(6))
      .min(1, "Selecione pelo menos um dia de atendimento")
      .max(7),
    startTime: z.string().regex(TIME_HHMM_REGEX, "Use o formato HH:mm"),
    endTime: z.string().regex(TIME_HHMM_REGEX, "Use o formato HH:mm"),
    lunchStart: z
      .string()
      .regex(TIME_HHMM_REGEX, "Use o formato HH:mm")
      .nullable()
      .optional(),
    lunchEnd: z
      .string()
      .regex(TIME_HHMM_REGEX, "Use o formato HH:mm")
      .nullable()
      .optional(),
    holidayCountry: z.string().trim().min(2).max(4).default("BR"),
    holidayState: z.string().trim().min(2).max(4).nullable().optional(),
    customBlockedDates: z
      .array(z.string().regex(DATE_YYYYMMDD_REGEX, "Use o formato YYYY-MM-DD"))
      .max(365)
      .default([]),
    minNoticeMinutes: z.coerce.number().int().min(0).max(10080).default(60)
  })
  .superRefine((data, ctx) => {
    if (parseTimeToMinutes(data.endTime) <= parseTimeToMinutes(data.startTime)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endTime"],
        message: "O horário de término deve ser maior que o de início"
      });
    }

    const hasLunchStart = Boolean(data.lunchStart);
    const hasLunchEnd = Boolean(data.lunchEnd);
    if (hasLunchStart !== hasLunchEnd) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasLunchStart ? "lunchEnd" : "lunchStart"],
        message: "Informe início e fim do intervalo de almoço"
      });
    } else if (data.lunchStart && data.lunchEnd) {
      if (parseTimeToMinutes(data.lunchEnd) <= parseTimeToMinutes(data.lunchStart)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lunchEnd"],
          message: "O fim do almoço deve ser maior que o início"
        });
      }
    }
  });

export type BusinessSlotInvalidReason =
  | "INVALID_TIME_RANGE"
  | "PAST_TIME"
  | "MIN_NOTICE"
  | "NON_WORKING_DAY"
  | "HOLIDAY"
  | "CUSTOM_BLOCKED_DATE"
  | "OUTSIDE_WORKING_HOURS"
  | "LUNCH_BREAK";

export type BusinessSlotValidationResult =
  | { valid: true }
  | {
      valid: false;
      reason: BusinessSlotInvalidReason;
      holidayName?: string;
      message: string;
      suggestedNextBusinessDay: string;
    };

export interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  date: string; // YYYY-MM-DD
  minutes: number; // minutes since 00:00
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
}

const WEEKDAY_NAMES_PT = [
  "domingo",
  "segunda-feira",
  "terça-feira",
  "quarta-feira",
  "quinta-feira",
  "sexta-feira",
  "sábado"
];

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function resolveScheduleConfig(
  raw?: Partial<TenantScheduleConfig> | null,
  fallback?: Partial<TenantScheduleConfig> | null
): TenantScheduleConfig {
  const merged = {
    ...DEFAULT_TENANT_SCHEDULE_CONFIG,
    ...(fallback ?? {}),
    ...(raw ?? {})
  };

  const workingDays = Array.isArray(merged.workingDays)
    ? Array.from(
        new Set(
          merged.workingDays.filter(
            (d): d is number => Number.isInteger(d) && d >= 0 && d <= 6
          )
        )
      ).sort((a, b) => a - b)
    : [...DEFAULT_TENANT_SCHEDULE_CONFIG.workingDays];

  const customBlockedDates = Array.isArray(merged.customBlockedDates)
    ? Array.from(
        new Set(
          merged.customBlockedDates.filter(
            (d): d is string => typeof d === "string" && DATE_YYYYMMDD_REGEX.test(d)
          )
        )
      ).sort()
    : [];

  return {
    timezone:
      typeof merged.timezone === "string" && merged.timezone.trim().length > 0
        ? merged.timezone.trim()
        : DEFAULT_TENANT_SCHEDULE_CONFIG.timezone,
    workingDays:
      workingDays.length > 0 ? workingDays : [...DEFAULT_TENANT_SCHEDULE_CONFIG.workingDays],
    startTime: TIME_HHMM_REGEX.test(merged.startTime)
      ? merged.startTime
      : DEFAULT_TENANT_SCHEDULE_CONFIG.startTime,
    endTime: TIME_HHMM_REGEX.test(merged.endTime)
      ? merged.endTime
      : DEFAULT_TENANT_SCHEDULE_CONFIG.endTime,
    lunchStart:
      merged.lunchStart && TIME_HHMM_REGEX.test(merged.lunchStart)
        ? merged.lunchStart
        : null,
    lunchEnd:
      merged.lunchEnd && TIME_HHMM_REGEX.test(merged.lunchEnd)
        ? merged.lunchEnd
        : null,
    holidayCountry:
      typeof merged.holidayCountry === "string" && merged.holidayCountry.trim().length >= 2
        ? merged.holidayCountry.trim().toUpperCase()
        : DEFAULT_TENANT_SCHEDULE_CONFIG.holidayCountry,
    holidayState:
      merged.holidayState === null
        ? null
        : typeof merged.holidayState === "string" && merged.holidayState.trim().length >= 2
          ? merged.holidayState.trim().toUpperCase()
          : DEFAULT_TENANT_SCHEDULE_CONFIG.holidayState,
    customBlockedDates,
    minNoticeMinutes:
      typeof merged.minNoticeMinutes === "number" &&
      Number.isFinite(merged.minNoticeMinutes) &&
      merged.minNoticeMinutes >= 0
        ? Math.floor(merged.minNoticeMinutes)
        : DEFAULT_TENANT_SCHEDULE_CONFIG.minNoticeMinutes
  };
}

export function extractLocalDateTimeParts(
  date: Date,
  timeZone: string
): LocalDateTimeParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  });

  const parts = formatter.formatToParts(date);
  const getPart = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");

  const year = getPart("year");
  const month = getPart("month");
  const day = getPart("day");
  const rawHour = getPart("hour");
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = getPart("minute");
  const second = getPart("second");

  const dateStr = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay();

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    date: dateStr,
    minutes: hour * 60 + minute,
    dayOfWeek
  };
}

export function zonedDateTimeToUtc(
  dateStr: string,
  timeStr: string,
  timeZone: string
): Date {
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);

  const local = extractLocalDateTimeParts(new Date(utcGuess), timeZone);
  const zonedAsUtc = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second
  );

  const offsetMs = zonedAsUtc - utcGuess;
  return new Date(utcGuess - offsetMs);
}

function addDaysToDateString(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return dt.toISOString().slice(0, 10);
}

function getDayOfWeekFromDateString(dateStr: string): number {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function getHolidayForDate(
  dateStr: string,
  holidayCountry: string,
  holidayState?: string | null
): { name: string } | null {
  if (!DATE_YYYYMMDD_REGEX.test(dateStr)) {
    return null;
  }

  const year = Number(dateStr.slice(0, 4));
  const hd = holidayState
    ? new Holidays(holidayCountry, holidayState)
    : new Holidays(holidayCountry);

  const holidays = hd.getHolidays(year);
  const match = holidays.find(
    (h) =>
      h.date.slice(0, 10) === dateStr &&
      (h.type === "public" || h.type === "bank")
  );

  if (match) {
    return { name: match.name };
  }

  // Lei nº 14.759/2023 tornou 20/11 feriado nacional no Brasil a partir de 2024.
  if (
    holidayCountry.toUpperCase() === "BR" &&
    year >= 2024 &&
    dateStr.endsWith("-11-20")
  ) {
    return { name: "Dia Nacional de Zumbi e da Consciência Negra" };
  }

  return null;
}

export function isBusinessDay(
  dateStr: string,
  config: TenantScheduleConfig
): boolean {
  if (!DATE_YYYYMMDD_REGEX.test(dateStr)) {
    return false;
  }

  const dayOfWeek = getDayOfWeekFromDateString(dateStr);
  if (!config.workingDays.includes(dayOfWeek)) {
    return false;
  }

  if (config.customBlockedDates.includes(dateStr)) {
    return false;
  }

  if (getHolidayForDate(dateStr, config.holidayCountry, config.holidayState)) {
    return false;
  }

  return true;
}

export function findNextBusinessDay(
  startFromDateStr: string,
  config: TenantScheduleConfig,
  includeStartDate = false
): string {
  const initialOffset = includeStartDate ? 0 : 1;
  for (let offset = initialOffset; offset <= 90; offset += 1) {
    const candidate = addDaysToDateString(startFromDateStr, offset);
    if (isBusinessDay(candidate, config)) {
      return candidate;
    }
  }
  return addDaysToDateString(startFromDateStr, 1);
}

export function validateBusinessDay(
  dateStr: string,
  scheduleConfig?: Partial<TenantScheduleConfig> | null,
  now: Date = new Date()
): BusinessSlotValidationResult {
  const config = resolveScheduleConfig(scheduleConfig);
  const nowLocal = extractLocalDateTimeParts(now, config.timezone);

  if (!DATE_YYYYMMDD_REGEX.test(dateStr)) {
    return {
      valid: false,
      reason: "INVALID_TIME_RANGE",
      message: "Data inválida. Informe uma data no formato YYYY-MM-DD.",
      suggestedNextBusinessDay: findNextBusinessDay(nowLocal.date, config, true)
    };
  }

  const dayEndUtc = zonedDateTimeToUtc(dateStr, config.endTime, config.timezone);
  const minNoticeMs = config.minNoticeMinutes * 60_000;

  if (dayEndUtc.getTime() <= now.getTime()) {
    const includeToday =
      nowLocal.minutes + config.minNoticeMinutes < parseTimeToMinutes(config.endTime);
    return {
      valid: false,
      reason: "PAST_TIME",
      message: `A data ${dateStr} já passou. Escolha um horário a partir do próximo dia útil.`,
      suggestedNextBusinessDay: findNextBusinessDay(
        nowLocal.date,
        config,
        includeToday
      )
    };
  }

  if (dayEndUtc.getTime() - now.getTime() <= minNoticeMs) {
    return {
      valid: false,
      reason: "MIN_NOTICE",
      message: `É necessário agendar com pelo menos ${config.minNoticeMinutes} minutos de antecedência.`,
      suggestedNextBusinessDay: findNextBusinessDay(nowLocal.date, config, false)
    };
  }

  const dayOfWeek = getDayOfWeekFromDateString(dateStr);
  if (!config.workingDays.includes(dayOfWeek)) {
    const dayName = WEEKDAY_NAMES_PT[dayOfWeek] ?? "este dia";
    const baseDate = dateStr >= nowLocal.date ? dateStr : nowLocal.date;
    return {
      valid: false,
      reason: "NON_WORKING_DAY",
      message: `Não há atendimento em ${dayName} (${dateStr}).`,
      suggestedNextBusinessDay: findNextBusinessDay(baseDate, config, false)
    };
  }

  const holiday = getHolidayForDate(
    dateStr,
    config.holidayCountry,
    config.holidayState
  );
  if (holiday) {
    const baseDate = dateStr >= nowLocal.date ? dateStr : nowLocal.date;
    return {
      valid: false,
      reason: "HOLIDAY",
      holidayName: holiday.name,
      message: `Não há atendimento em ${dateStr} devido ao feriado: ${holiday.name}.`,
      suggestedNextBusinessDay: findNextBusinessDay(baseDate, config, false)
    };
  }

  if (config.customBlockedDates.includes(dateStr)) {
    const baseDate = dateStr >= nowLocal.date ? dateStr : nowLocal.date;
    return {
      valid: false,
      reason: "CUSTOM_BLOCKED_DATE",
      message: `A data ${dateStr} está bloqueada para atendimentos.`,
      suggestedNextBusinessDay: findNextBusinessDay(baseDate, config, false)
    };
  }

  return { valid: true };
}

export function validateBusinessSlot(
  startIso: string,
  endIso: string,
  scheduleConfig?: Partial<TenantScheduleConfig> | null,
  now: Date = new Date()
): BusinessSlotValidationResult {
  const config = resolveScheduleConfig(scheduleConfig);
  const nowLocal = extractLocalDateTimeParts(now, config.timezone);

  const startDate = new Date(startIso);
  const endDate = new Date(endIso);

  if (
    Number.isNaN(startDate.getTime()) ||
    Number.isNaN(endDate.getTime()) ||
    endDate.getTime() <= startDate.getTime()
  ) {
    return {
      valid: false,
      reason: "INVALID_TIME_RANGE",
      message: "Intervalo de horário inválido.",
      suggestedNextBusinessDay: findNextBusinessDay(nowLocal.date, config, true)
    };
  }

  if (startDate.getTime() <= now.getTime()) {
    const includeToday =
      nowLocal.minutes + config.minNoticeMinutes < parseTimeToMinutes(config.endTime);
    return {
      valid: false,
      reason: "PAST_TIME",
      message: "Não é possível agendar em um horário que já passou.",
      suggestedNextBusinessDay: findNextBusinessDay(
        nowLocal.date,
        config,
        includeToday
      )
    };
  }

  const minNoticeMs = config.minNoticeMinutes * 60_000;
  if (startDate.getTime() - now.getTime() < minNoticeMs) {
    const includeToday =
      nowLocal.minutes + config.minNoticeMinutes < parseTimeToMinutes(config.endTime) &&
      isBusinessDay(nowLocal.date, config);
    return {
      valid: false,
      reason: "MIN_NOTICE",
      message: `É necessário agendar com pelo menos ${config.minNoticeMinutes} minutos de antecedência.`,
      suggestedNextBusinessDay: findNextBusinessDay(
        nowLocal.date,
        config,
        includeToday
      )
    };
  }

  const startLocal = extractLocalDateTimeParts(startDate, config.timezone);
  const endLocal = extractLocalDateTimeParts(endDate, config.timezone);

  if (!config.workingDays.includes(startLocal.dayOfWeek)) {
    const dayName = WEEKDAY_NAMES_PT[startLocal.dayOfWeek] ?? "este dia";
    return {
      valid: false,
      reason: "NON_WORKING_DAY",
      message: `Não há atendimento em ${dayName} (${startLocal.date}).`,
      suggestedNextBusinessDay: findNextBusinessDay(startLocal.date, config, false)
    };
  }

  const holiday = getHolidayForDate(
    startLocal.date,
    config.holidayCountry,
    config.holidayState
  );
  if (holiday) {
    return {
      valid: false,
      reason: "HOLIDAY",
      holidayName: holiday.name,
      message: `Não há atendimento em ${startLocal.date} devido ao feriado: ${holiday.name}.`,
      suggestedNextBusinessDay: findNextBusinessDay(startLocal.date, config, false)
    };
  }

  if (config.customBlockedDates.includes(startLocal.date)) {
    return {
      valid: false,
      reason: "CUSTOM_BLOCKED_DATE",
      message: `A data ${startLocal.date} está bloqueada para atendimentos.`,
      suggestedNextBusinessDay: findNextBusinessDay(startLocal.date, config, false)
    };
  }

  const startMin = parseTimeToMinutes(config.startTime);
  const endMin = parseTimeToMinutes(config.endTime);

  if (
    startLocal.date !== endLocal.date ||
    startLocal.minutes < startMin ||
    endLocal.minutes > endMin
  ) {
    const includeStartDate = startLocal.minutes < startMin;
    return {
      valid: false,
      reason: "OUTSIDE_WORKING_HOURS",
      message: `O horário solicitado está fora do expediente (${config.startTime} às ${config.endTime}, ${config.timezone}).`,
      suggestedNextBusinessDay: findNextBusinessDay(
        startLocal.date,
        config,
        includeStartDate
      )
    };
  }

  if (config.lunchStart && config.lunchEnd) {
    const lunchStartMin = parseTimeToMinutes(config.lunchStart);
    const lunchEndMin = parseTimeToMinutes(config.lunchEnd);
    if (
      lunchStartMin < lunchEndMin &&
      startLocal.minutes < lunchEndMin &&
      endLocal.minutes > lunchStartMin
    ) {
      return {
        valid: false,
        reason: "LUNCH_BREAK",
        message: `O horário solicitado coincide com o intervalo de almoço (${config.lunchStart} às ${config.lunchEnd}).`,
        suggestedNextBusinessDay: findNextBusinessDay(startLocal.date, config, true)
      };
    }
  }

  return { valid: true };
}
