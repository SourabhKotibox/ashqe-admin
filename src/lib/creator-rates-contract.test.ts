import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createCreatorRatesClient,
  creatorRatesQueryPath,
  findCreatorRate,
  formatChangedBy,
  isRatesEndpointMissing,
  itemEarningsInr,
  itemWatchHours,
  normalizeBulkResult,
  normalizeCreatorRateItem,
  normalizeCreatorRatesPage,
  normalizeOwnRate,
  normalizeRateHistory,
  normalizeRevenueSettings,
  pageCount,
  parseRatePerHour,
  summaryEarningsInr,
  summaryRatePerHour,
  summaryWatchHours,
} from "./creator-rates-contract.ts";
import { canEditCreatorHourlyRate } from "./creator-access.ts";

const creator = {
  creatorId: "c1",
  name: "Asha Rao",
  email: "asha@example.com",
  ratePerHour: 8,
  effectiveRatePerHour: 8,
  usesDefault: false,
  updatedAt: "2026-11-01T10:00:00.000Z",
};

describe("parseRatePerHour", () => {
  it("accepts zero and rupee amounts with two decimals", () => {
    assert.deepEqual(parseRatePerHour("0"), { ok: true, ratePerHour: 0 });
    assert.deepEqual(parseRatePerHour(" 5 "), { ok: true, ratePerHour: 5 });
    assert.deepEqual(parseRatePerHour("5.50"), { ok: true, ratePerHour: 5.5 });
  });

  it("rejects negative, blank, and more than two decimals", () => {
    assert.equal(parseRatePerHour("-1").ok, false);
    assert.equal(parseRatePerHour("").ok, false);
    assert.equal(parseRatePerHour("5.555").ok, false);
    assert.equal(parseRatePerHour("abc").ok, false);
  });
});

describe("mocked revenue-settings responses", () => {
  it("reads an unwrapped settings body", () => {
    assert.deepEqual(normalizeRevenueSettings({ defaultRatePerHour: 5, currency: "INR" }), {
      defaultRatePerHour: 5,
      currency: "INR",
    });
  });

  it("reads a wrapped settings body", () => {
    assert.deepEqual(
      normalizeRevenueSettings({ success: true, data: { defaultRatePerHour: 7.5, currency: "INR" } }),
      { defaultRatePerHour: 7.5, currency: "INR" }
    );
  });

  it("rejects a missing or negative default", () => {
    assert.throws(() => normalizeRevenueSettings({ currency: "INR" }));
    assert.throws(() => normalizeRevenueSettings({ defaultRatePerHour: -2, currency: "INR" }));
  });
});

describe("mocked creator rate list", () => {
  it("builds the search and page query", () => {
    assert.equal(
      creatorRatesQueryPath({ search: "asha rao", page: 2, limit: 20 }),
      "/api/admin/creators/rates?search=asha+rao&page=2&limit=20"
    );
  });

  it("normalizes items, including a null rate that uses the default", () => {
    const page = normalizeCreatorRatesPage({
      items: [creator, { ...creator, creatorId: "c2", ratePerHour: null, effectiveRatePerHour: 5, usesDefault: true }],
      total: 22,
      page: 2,
      limit: 20,
    });
    assert.equal(page.total, 22);
    assert.equal(page.items[1].ratePerHour, null);
    assert.equal(page.items[1].usesDefault, true);
    assert.equal(page.items[1].effectiveRatePerHour, 5);
    assert.equal(findCreatorRate(page, "c2")?.name, "Asha Rao");
    assert.equal(pageCount(page.total, page.limit), 2);
  });

  it("reads a wrapped list", () => {
    const page = normalizeCreatorRatesPage({ success: true, data: { items: [creator], total: 1, page: 1, limit: 20 } });
    assert.equal(page.items[0].creatorId, "c1");
  });
});

describe("mocked rate writes and history", () => {
  it("reads a single item and a null reset", () => {
    assert.equal(normalizeCreatorRateItem({ success: true, data: creator }).ratePerHour, 8);
    const reset = normalizeCreatorRateItem({ ...creator, ratePerHour: null, effectiveRatePerHour: 5, usesDefault: true });
    assert.equal(reset.ratePerHour, null);
    assert.equal(reset.usesDefault, true);
  });

  it("reads bulk updated count and history rows", () => {
    assert.deepEqual(normalizeBulkResult({ updated: 3 }), { updated: 3 });
    assert.deepEqual(normalizeBulkResult({ success: true, data: { updated: 0 } }), { updated: 0 });
    const history = normalizeRateHistory({
      items: [
        { ratePerHour: 5, effectiveFrom: "2026-01-01T00:00:00.000Z", changedBy: "Admin" },
        { ratePerHour: null, effectiveFrom: "2026-02-01T00:00:00.000Z", changedBy: { name: "Neel", email: "neel@ashqe.app" } },
      ],
    });
    assert.equal(history.items[0].changedBy, "Admin");
    assert.equal(history.items[1].ratePerHour, null);
    assert.equal(history.items[1].changedBy, "Neel · neel@ashqe.app");
    assert.equal(formatChangedBy(null), "System");
  });

  it("reads the creator's own rate", () => {
    assert.deepEqual(normalizeOwnRate({ ratePerHour: null, effectiveRatePerHour: 5, usesDefault: true }), {
      ratePerHour: null,
      effectiveRatePerHour: 5,
      usesDefault: true,
    });
  });
});

describe("createCreatorRatesClient", () => {
  it("sends the contract paths and bodies", async () => {
    const calls: Array<{ path: string; init?: { method?: string; body?: string } }> = [];
    const request = async (path: string, init?: { method?: string; body?: string }) => {
      calls.push({ path, init });
      if (path.startsWith("/api/admin/revenue-settings") && !init?.method) {
        return { defaultRatePerHour: 5, currency: "INR" };
      }
      if (path === "/api/admin/revenue-settings") return { defaultRatePerHour: 6, currency: "INR" };
      if (path.startsWith("/api/admin/creators/rates?")) {
        return { items: [creator], total: 1, page: 1, limit: 20 };
      }
      if (path === "/api/admin/creators/c1/rate") {
        return { ...creator, ratePerHour: null, effectiveRatePerHour: 5, usesDefault: true };
      }
      if (path === "/api/admin/creators/rates/bulk") return { updated: 2 };
      if (path === "/api/admin/creators/c1/rate-history") {
        return { items: [{ ratePerHour: 5, effectiveFrom: "2026-01-01T00:00:00.000Z", changedBy: "Admin" }] };
      }
      if (path === "/api/creator/revenue/rate") {
        return { ratePerHour: 8, effectiveRatePerHour: 8, usesDefault: false };
      }
      throw Object.assign(new Error("missing"), { status: 404 });
    };
    const client = createCreatorRatesClient(request);

    assert.equal((await client.getSettings()).defaultRatePerHour, 5);
    assert.equal((await client.putSettings(6)).defaultRatePerHour, 6);
    assert.equal((await client.listCreators({ search: "asha", page: 1, limit: 20 })).items[0].creatorId, "c1");
    assert.equal((await client.putCreatorRate("c1", null)).usesDefault, true);
    assert.equal((await client.putBulk(["c1", "c1", "c2"], 9)).updated, 2);
    assert.equal((await client.getHistory("c1")).items[0].ratePerHour, 5);
    assert.equal((await client.getOwnRate()).effectiveRatePerHour, 8);

    assert.equal(calls[1].init?.method, "PUT");
    assert.deepEqual(JSON.parse(calls[1].init?.body || "{}"), { defaultRatePerHour: 6 });
    assert.equal(calls[2].path, "/api/admin/creators/rates?search=asha&page=1&limit=20");
    assert.deepEqual(JSON.parse(calls[3].init?.body || "{}"), { ratePerHour: null });
    assert.deepEqual(JSON.parse(calls[4].init?.body || "{}"), { creatorIds: ["c1", "c2"], ratePerHour: 9 });
  });

  it("does not call the API for an invalid rate or an empty bulk selection", async () => {
    let calls = 0;
    const client = createCreatorRatesClient(async () => {
      calls += 1;
      return {};
    });
    await assert.rejects(() => client.putSettings(-5));
    await assert.rejects(() => client.putCreatorRate("c1", -1));
    await assert.rejects(() => client.putBulk([], null));
    assert.equal(calls, 0);
  });

  it("treats 404 and 501 as an endpoint that is not deployed yet", () => {
    assert.equal(isRatesEndpointMissing(Object.assign(new Error("nope"), { status: 404 })), true);
    assert.equal(isRatesEndpointMissing(Object.assign(new Error("nope"), { status: 501 })), true);
    assert.equal(isRatesEndpointMissing(Object.assign(new Error("nope"), { status: 500 })), false);
  });
});

describe("earnings fields added to existing revenue responses", () => {
  it("prefers watchHours and earningsInr, then the older amount", () => {
    assert.equal(itemWatchHours({ watchHours: 2 }), 2);
    assert.equal(itemEarningsInr({ watchHours: 2, earningsInr: 10, amountInr: 4 }), 10);
    assert.equal(itemEarningsInr({ watchHours: 2, amountInr: 4 }), 4);
    assert.equal(itemEarningsInr({}), 0);
  });

  it("reads summary totals and the rate, including nested totals", () => {
    const summary = { totalWatchHours: 3, totalEarningsInr: 15, ratePerHour: 5, watchHours: 1, amountInr: 1 };
    assert.equal(summaryWatchHours(summary), 3);
    assert.equal(summaryEarningsInr(summary), 15);
    assert.equal(summaryRatePerHour(summary), 5);
    assert.equal(summaryWatchHours({ totals: { watchHours: 4, amountInr: 20 } }), 4);
    assert.equal(summaryEarningsInr({ totals: { amountInr: 20 } }), 20);
    assert.equal(summaryRatePerHour({ rate: { rateInrPerHour: 5 } }), 5);
    assert.equal(summaryRatePerHour({}), null);
  });
});

describe("who can edit hourly rates", () => {
  it("allows admin and superadmin, and keeps creators read-only", () => {
    assert.equal(canEditCreatorHourlyRate({ role: "admin" }), true);
    assert.equal(canEditCreatorHourlyRate({ role: "superadmin" }), true);
    assert.equal(canEditCreatorHourlyRate({ role: "influencer" }), false);
    assert.equal(canEditCreatorHourlyRate({ role: "editor" }), false);
    assert.equal(canEditCreatorHourlyRate(null), false);
  });
});
