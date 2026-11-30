/**
 * Client contract for per-creator INR watch-hour rates.
 * The API may still be unmerged, so callers treat HTTP 404 and 501 as "not deployed"
 * and leave the existing revenue screens alone.
 * Responses may be the raw body or `{ success, data }`.
 */

const RATE_PATTERN = /^\d+(\.\d{1,2})?$/;

export type RevenueSettings = {
  defaultRatePerHour: number;
  currency: "INR";
};

export type CreatorRateItem = {
  creatorId: string;
  name: string;
  email: string;
  ratePerHour: number | null;
  effectiveRatePerHour: number;
  usesDefault: boolean;
  updatedAt: string | null;
};

export type CreatorRatesPage = {
  items: CreatorRateItem[];
  total: number;
  page: number;
  limit: number;
};

export type RateHistoryEntry = {
  ratePerHour: number | null;
  effectiveFrom: string;
  changedBy: string;
};

export type CreatorOwnRate = {
  ratePerHour: number | null;
  effectiveRatePerHour: number;
  usesDefault: boolean;
};

export type RateRequest = (path: string, init?: { method?: string; body?: string }) => Promise<unknown>;

export const REVENUE_SETTINGS_PATH = "/api/admin/revenue-settings";
export const CREATOR_RATES_PATH = "/api/admin/creators/rates";
export const CREATOR_RATES_BULK_PATH = "/api/admin/creators/rates/bulk";
export const CREATOR_OWN_RATE_PATH = "/api/creator/revenue/rate";

export function creatorRatePath(creatorId: string) {
  return `/api/admin/creators/${encodeURIComponent(creatorId)}/rate`;
}

export function creatorRateHistoryPath(creatorId: string) {
  return `/api/admin/creators/${encodeURIComponent(creatorId)}/rate-history`;
}

export function creatorRatesQueryPath(query: { search?: string; page?: number; limit?: number }) {
  const params = new URLSearchParams();
  const search = query.search?.trim();
  if (search) params.set("search", search);
  params.set("page", String(query.page && query.page > 0 ? query.page : 1));
  params.set("limit", String(query.limit && query.limit > 0 ? query.limit : 20));
  return `${CREATOR_RATES_PATH}?${params.toString()}`;
}

export function parseRatePerHour(raw: string): { ok: true; ratePerHour: number } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!RATE_PATTERN.test(trimmed)) {
    return { ok: false, error: "Enter a rate of 0 or more, with at most 2 decimal places." };
  }
  const ratePerHour = Number(trimmed);
  if (!Number.isFinite(ratePerHour) || ratePerHour < 0 || ratePerHour > 100000) {
    return { ok: false, error: "Enter a rate from 0 to 100000 with at most 2 decimal places." };
  }
  return { ok: true, ratePerHour };
}

export function isRatesEndpointMissing(error: unknown) {
  const status = typeof error === "object" && error && "status" in error
    ? Number((error as { status?: number }).status)
    : NaN;
  return status === 404 || status === 501;
}

export function pageCount(total: number, limit: number) {
  if (!Number.isFinite(total) || total <= 0) return 1;
  if (!Number.isFinite(limit) || limit <= 0) return 1;
  return Math.max(1, Math.ceil(total / limit));
}

export function findCreatorRate(page: CreatorRatesPage | null | undefined, creatorId: string) {
  return page?.items.find((item) => item.creatorId === creatorId) ?? null;
}

export function formatChangedBy(changedBy: unknown) {
  if (!changedBy) return "System";
  if (typeof changedBy === "string") return changedBy.trim() || "Staff";
  if (typeof changedBy === "object") {
    const row = changedBy as { name?: string; email?: string };
    const label = [row.name, row.email].filter((part) => typeof part === "string" && part.trim()).join(" · ");
    return label || "Staff";
  }
  return "Staff";
}

function unwrapData(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  const record = body as Record<string, unknown>;
  if (record.data && typeof record.data === "object" && !Array.isArray(record.data)) {
    if ("success" in record || "message" in record) return record.data as Record<string, unknown>;
  }
  return record;
}

function readNullableRate(value: unknown): number | null {
  if (value == null || value === "") return null;
  const rate = Number(value);
  if (!Number.isFinite(rate) || rate < 0) {
    throw new Error("Creator rate was not a valid number.");
  }
  return rate;
}

export function normalizeRevenueSettings(body: unknown): RevenueSettings {
  const raw = unwrapData(body);
  const defaultRatePerHour = Number(raw.defaultRatePerHour);
  if (!Number.isFinite(defaultRatePerHour) || defaultRatePerHour < 0) {
    throw new Error("Revenue settings did not include a valid default rate.");
  }
  return { defaultRatePerHour, currency: "INR" };
}

export function normalizeCreatorRateItem(body: unknown): CreatorRateItem {
  const raw = unwrapData(body);
  const creatorId = String(raw.creatorId || "");
  if (!creatorId) throw new Error("Creator rate did not include a creator id.");
  const ratePerHour = readNullableRate(raw.ratePerHour);
  const effective = Number(raw.effectiveRatePerHour);
  const usesDefault = typeof raw.usesDefault === "boolean" ? raw.usesDefault : ratePerHour == null;
  return {
    creatorId,
    name: String(raw.name || "Creator"),
    email: String(raw.email || ""),
    ratePerHour,
    effectiveRatePerHour: Number.isFinite(effective) ? effective : (ratePerHour ?? 0),
    usesDefault,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : null,
  };
}

export function normalizeCreatorRatesPage(body: unknown): CreatorRatesPage {
  const raw = unwrapData(body);
  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  const total = Number(raw.total);
  return {
    items: itemsRaw.map((item) => normalizeCreatorRateItem(item)),
    total: Number.isFinite(total) ? total : itemsRaw.length,
    page: Number(raw.page) > 0 ? Number(raw.page) : 1,
    limit: Number(raw.limit) > 0 ? Number(raw.limit) : 20,
  };
}

export function normalizeBulkResult(body: unknown): { updated: number } {
  const raw = unwrapData(body);
  const updated = Number(raw.updated);
  if (!Number.isFinite(updated) || updated < 0) {
    throw new Error("Bulk update did not report how many creators changed.");
  }
  return { updated };
}

export function normalizeRateHistory(body: unknown): { items: RateHistoryEntry[] } {
  const raw = unwrapData(body);
  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  return {
    items: itemsRaw.map((entry) => {
      const row = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
      return {
        ratePerHour: readNullableRate(row.ratePerHour),
        effectiveFrom: String(row.effectiveFrom || ""),
        changedBy: formatChangedBy(row.changedBy),
      };
    }),
  };
}

export function normalizeOwnRate(body: unknown): CreatorOwnRate {
  const raw = unwrapData(body);
  const ratePerHour = readNullableRate(raw.ratePerHour);
  const effectiveRatePerHour = Number(raw.effectiveRatePerHour);
  if (!Number.isFinite(effectiveRatePerHour) || effectiveRatePerHour < 0) {
    throw new Error("Your rate could not be read.");
  }
  const usesDefault = typeof raw.usesDefault === "boolean" ? raw.usesDefault : ratePerHour == null;
  return { ratePerHour, effectiveRatePerHour, usesDefault };
}

function checkedRate(ratePerHour: number) {
  const parsed = parseRatePerHour(String(ratePerHour));
  if (parsed.ok === false) throw new Error(parsed.error);
  return parsed.ratePerHour;
}

export function createCreatorRatesClient(request: RateRequest) {
  return {
    getSettings: async () => normalizeRevenueSettings(await request(REVENUE_SETTINGS_PATH)),
    putSettings: async (defaultRatePerHour: number) => normalizeRevenueSettings(await request(REVENUE_SETTINGS_PATH, {
      method: "PUT",
      body: JSON.stringify({ defaultRatePerHour: checkedRate(defaultRatePerHour) }),
    })),
    listCreators: async (query: { search?: string; page?: number; limit?: number }) =>
      normalizeCreatorRatesPage(await request(creatorRatesQueryPath(query))),
    putCreatorRate: async (creatorId: string, ratePerHour: number | null) => normalizeCreatorRateItem(await request(creatorRatePath(creatorId), {
      method: "PUT",
      body: JSON.stringify({ ratePerHour: ratePerHour == null ? null : checkedRate(ratePerHour) }),
    })),
    putBulk: async (creatorIds: string[], ratePerHour: number | null) => {
      const ids = [...new Set(creatorIds.map((id) => id.trim()).filter(Boolean))];
      if (ids.length === 0) throw new Error("Select at least one creator.");
      return normalizeBulkResult(await request(CREATOR_RATES_BULK_PATH, {
        method: "PUT",
        body: JSON.stringify({
          creatorIds: ids,
          ratePerHour: ratePerHour == null ? null : checkedRate(ratePerHour),
        }),
      }));
    },
    getHistory: async (creatorId: string) => normalizeRateHistory(await request(creatorRateHistoryPath(creatorId))),
    getOwnRate: async () => normalizeOwnRate(await request(CREATOR_OWN_RATE_PATH)),
  };
}

function readNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

type EarningsRow = {
  watchHours?: number | null;
  earningsInr?: number | null;
  amountInr?: number | null;
};

type EarningsSummary = EarningsRow & {
  totalWatchHours?: number | null;
  totalEarningsInr?: number | null;
  ratePerHour?: number | null;
  rate?: { rateInrPerHour?: number | null } | null;
  totals?: {
    watchHours?: number | null;
    totalWatchHours?: number | null;
    amountInr?: number | null;
    totalEarningsInr?: number | null;
    earningsInr?: number | null;
    ratePerHour?: number | null;
  } | null;
};

export function itemWatchHours(item: { watchHours?: number | null } | null | undefined) {
  return readNumber(item?.watchHours) ?? 0;
}

/** INR earned on a title. Prefer the new field, then the existing amount. */
export function itemEarningsInr(item: EarningsRow | null | undefined) {
  return readNumber(item?.earningsInr) ?? readNumber(item?.amountInr) ?? 0;
}

export function summaryWatchHours(summary: EarningsSummary | null | undefined) {
  return readNumber(summary?.totalWatchHours)
    ?? readNumber(summary?.totals?.totalWatchHours)
    ?? readNumber(summary?.totals?.watchHours)
    ?? readNumber(summary?.watchHours)
    ?? 0;
}

export function summaryEarningsInr(summary: EarningsSummary | null | undefined) {
  return readNumber(summary?.totalEarningsInr)
    ?? readNumber(summary?.totals?.totalEarningsInr)
    ?? readNumber(summary?.totals?.earningsInr)
    ?? readNumber(summary?.earningsInr)
    ?? readNumber(summary?.totals?.amountInr)
    ?? readNumber(summary?.amountInr)
    ?? 0;
}

export function summaryRatePerHour(summary: EarningsSummary | null | undefined) {
  return readNumber(summary?.ratePerHour)
    ?? readNumber(summary?.totals?.ratePerHour)
    ?? readNumber(summary?.rate?.rateInrPerHour);
}
