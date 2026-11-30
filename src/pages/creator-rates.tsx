import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { IndianRupee, Loader2, Search } from "lucide-react";
import { useGetMe } from "@/lib/api-client";
import { ADMIN_CREATOR_REVENUE_PATH, canEditCreatorHourlyRate, canViewCreatorProfile } from "@/lib/creator-access";
import { errorMessage, formatIstDateTime, formatRate } from "@/lib/creator-revenue";
import { isRatesEndpointMissing, pageCount, parseRatePerHour, type CreatorRateItem } from "@/lib/creator-rates-contract";
import {
  useCreatorRatesList,
  useRevenueSettings,
  useSetCreatorHourlyRate,
  useSetCreatorHourlyRatesBulk,
  useSetDefaultHourlyRate,
} from "@/lib/creator-rates";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Pager, QueryState } from "@/components/creator-revenue-ui";
import { DefaultBadge, RATE_FORWARD_NOTE, RateHistorySheet, RatesUnavailable } from "@/components/creator-hourly-rate";

const PAGE_SIZE = 20;

export default function CreatorRatesPage() {
  const { data: me, isLoading: meLoading } = useGetMe();
  const canEdit = !!me && canEditCreatorHourlyRate(me);
  const canOpenProfile = canViewCreatorProfile(me);
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [defaultDraft, setDefaultDraft] = useState("");
  const [defaultError, setDefaultError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rowDraft, setRowDraft] = useState("");
  const [rowError, setRowError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDraft, setBulkDraft] = useState("");
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [historyFor, setHistoryFor] = useState<CreatorRateItem | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
    setSelected(new Set());
    setEditingId(null);
  }, [debouncedSearch]);

  const settings = useRevenueSettings();
  const list = useCreatorRatesList({ search: debouncedSearch, page, limit: PAGE_SIZE });
  const saveDefault = useSetDefaultHourlyRate();
  const saveOne = useSetCreatorHourlyRate();
  const saveBulk = useSetCreatorHourlyRatesBulk();

  const settingsMissing = settings.isError && isRatesEndpointMissing(settings.error);
  const listMissing = list.isError && isRatesEndpointMissing(list.error);
  const items = list.data?.items || [];
  const pages = pageCount(list.data?.total || 0, list.data?.limit || PAGE_SIZE);

  useEffect(() => {
    if (settings.data) setDefaultDraft(String(settings.data.defaultRatePerHour));
  }, [settings.data]);

  const pageIds = useMemo(() => items.map((item) => item.creatorId), [items]);
  const allSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const someSelected = pageIds.some((id) => selected.has(id));

  const toggleAll = (on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of pageIds) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const toggleOne = (id: string, on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const savePlatformDefault = async () => {
    const parsed = parseRatePerHour(defaultDraft);
    if (parsed.ok === false) {
      setDefaultError(parsed.error);
      return;
    }
    setDefaultError(null);
    try {
      await saveDefault.mutateAsync(parsed.ratePerHour);
      toast({ title: "Default rate updated", description: "Creators without a personal rate use this for new watch time." });
    } catch (error) {
      toast({ title: "Could not update the default rate", description: errorMessage(error, "Try again."), variant: "destructive" });
    }
  };

  const saveRow = async (creatorId: string) => {
    const parsed = parseRatePerHour(rowDraft);
    if (parsed.ok === false) {
      setRowError(parsed.error);
      return;
    }
    setRowError(null);
    try {
      await saveOne.mutateAsync({ creatorId, ratePerHour: parsed.ratePerHour });
      setEditingId(null);
      toast({ title: "Creator rate updated", description: RATE_FORWARD_NOTE });
    } catch (error) {
      toast({ title: "Could not update this rate", description: errorMessage(error, "Try again."), variant: "destructive" });
    }
  };

  const resetRow = async (creatorId: string) => {
    try {
      await saveOne.mutateAsync({ creatorId, ratePerHour: null });
      if (editingId === creatorId) setEditingId(null);
      toast({ title: "Creator uses the platform default", description: RATE_FORWARD_NOTE });
    } catch (error) {
      toast({ title: "Could not reset this rate", description: errorMessage(error, "Try again."), variant: "destructive" });
    }
  };

  const applyBulk = async (useDefault: boolean) => {
    let ratePerHour: number | null = null;
    if (!useDefault) {
      const parsed = parseRatePerHour(bulkDraft);
      if (parsed.ok === false) {
        setBulkError(parsed.error);
        return;
      }
      ratePerHour = parsed.ratePerHour;
    }
    setBulkError(null);
    const creatorIds = [...selected];
    try {
      const result = await saveBulk.mutateAsync({ creatorIds, ratePerHour });
      setSelected(new Set());
      setBulkDraft("");
      toast({
        title: ratePerHour == null ? "Selected creators use the default" : "Rates updated",
        description: `${result.updated} updated. ${RATE_FORWARD_NOTE}`,
      });
    } catch (error) {
      toast({ title: "Could not update those rates", description: errorMessage(error, "Try again."), variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Creator rates</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Each creator earns INR per hour of watch time. A personal rate replaces the platform default. {RATE_FORWARD_NOTE}
          </p>
        </div>
        <Link href={ADMIN_CREATOR_REVENUE_PATH} className="text-sm font-semibold text-primary hover:underline">
          Creator revenue
        </Link>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <IndianRupee className="h-4 w-4 text-primary" /> Platform default
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {settings.isLoading || meLoading ? (
            <QueryState isLoading loadingLabel="Loading the default rate" />
          ) : settingsMissing ? (
            <RatesUnavailable onRetry={() => settings.refetch()} />
          ) : settings.isError ? (
            <QueryState isError error={settings.error} onRetry={() => settings.refetch()} />
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Current default {settings.data ? formatRate(settings.data.defaultRatePerHour) : "—"} · {settings.data?.currency || "INR"}
              </p>
              {canEdit ? (
                <div className="space-y-2">
                  <Label htmlFor="platform-default-rate">INR per watch hour</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      id="platform-default-rate"
                      inputMode="decimal"
                      value={defaultDraft}
                      onChange={(event) => setDefaultDraft(event.target.value)}
                      className="w-[160px]"
                    />
                    <Button type="button" onClick={savePlatformDefault} disabled={saveDefault.isPending}>
                      {saveDefault.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      Save default
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">0 or more, at most two decimal places. Creators marked Default use this number.</p>
                  {defaultError && <p className="text-sm text-rose-500">{defaultError}</p>}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Only admins can change the default rate.</p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Creators</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name or email"
              className="pl-9"
              aria-label="Search creators"
            />
          </div>

          {canEdit && selected.size > 0 && (
            <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-muted/30 p-3">
              <p className="pb-2 text-sm font-semibold">{selected.size} selected</p>
              <div>
                <Label htmlFor="bulk-rate" className="text-xs text-muted-foreground">INR per hour</Label>
                <Input
                  id="bulk-rate"
                  inputMode="decimal"
                  value={bulkDraft}
                  onChange={(event) => setBulkDraft(event.target.value)}
                  placeholder="5.00"
                  className="w-[140px]"
                />
              </div>
              <Button type="button" onClick={() => applyBulk(false)} disabled={saveBulk.isPending}>
                {saveBulk.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Set rate
              </Button>
              <Button type="button" variant="outline" onClick={() => applyBulk(true)} disabled={saveBulk.isPending}>
                Use default
              </Button>
              <Button type="button" variant="ghost" onClick={() => setSelected(new Set())}>
                Clear
              </Button>
              {bulkError && <p className="w-full text-sm text-rose-500">{bulkError}</p>}
            </div>
          )}

          {list.isLoading ? (
            <QueryState isLoading loadingLabel="Loading creator rates" />
          ) : listMissing ? (
            <RatesUnavailable onRetry={() => list.refetch()} />
          ) : list.isError ? (
            <QueryState isError error={list.error} onRetry={() => list.refetch()} />
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
              No creators match this search.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    {canEdit && (
                      <TableHead className="w-10">
                        <Checkbox
                          checked={allSelected ? true : someSelected ? "indeterminate" : false}
                          onCheckedChange={(value) => toggleAll(value === true)}
                          aria-label="Select creators on this page"
                        />
                      </TableHead>
                    )}
                    <TableHead>Creator</TableHead>
                    <TableHead>Rate</TableHead>
                    <TableHead>Updated</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => {
                    const editing = editingId === item.creatorId;
                    return (
                      <TableRow key={item.creatorId}>
                        {canEdit && (
                          <TableCell>
                            <Checkbox
                              checked={selected.has(item.creatorId)}
                              onCheckedChange={(value) => toggleOne(item.creatorId, value === true)}
                              aria-label={`Select ${item.name || item.email || "creator"}`}
                            />
                          </TableCell>
                        )}
                        <TableCell>
                          {canOpenProfile ? (
                            <Link href={`/creators/${item.creatorId}`} className="font-medium text-foreground hover:underline">
                              {item.name || "Creator"}
                            </Link>
                          ) : (
                            <p className="font-medium">{item.name || "Creator"}</p>
                          )}
                          <p className="text-xs text-muted-foreground">{item.email}</p>
                        </TableCell>
                        <TableCell>
                          {editing ? (
                            <div className="space-y-1">
                              <Input
                                aria-label={`Rate for ${item.name || "creator"}`}
                                inputMode="decimal"
                                value={rowDraft}
                                onChange={(event) => setRowDraft(event.target.value)}
                                className="w-[120px]"
                              />
                              {rowError && <p className="text-xs text-rose-500">{rowError}</p>}
                            </div>
                          ) : (
                            <div className="flex flex-nowrap items-center gap-2">
                              <span className="whitespace-nowrap tabular-nums">{formatRate(item.effectiveRatePerHour)}</span>
                              {item.usesDefault && <DefaultBadge />}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">{formatIstDateTime(item.updatedAt)}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-nowrap justify-end gap-2">
                            {canEdit && (editing ? (
                              <>
                                <Button type="button" size="sm" onClick={() => saveRow(item.creatorId)} disabled={saveOne.isPending}>
                                  Save
                                </Button>
                                <Button type="button" size="sm" variant="ghost" onClick={() => { setEditingId(null); setRowError(null); }}>
                                  Cancel
                                </Button>
                              </>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setEditingId(item.creatorId);
                                  setRowDraft(item.ratePerHour == null ? String(item.effectiveRatePerHour) : String(item.ratePerHour));
                                  setRowError(null);
                                }}
                              >
                                Edit
                              </Button>
                            ))}
                            {canEdit && (
                              <Button type="button" size="sm" variant="outline" onClick={() => resetRow(item.creatorId)} disabled={saveOne.isPending || item.usesDefault}>
                                Use default
                              </Button>
                            )}
                            <Button type="button" size="sm" variant="ghost" onClick={() => setHistoryFor(item)}>
                              History
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          <Pager page={list.data?.page || page} pages={items.length === 0 ? 0 : pages} onPage={setPage} />
        </CardContent>
      </Card>

      <RateHistorySheet
        creatorId={historyFor?.creatorId || null}
        name={historyFor?.name}
        open={!!historyFor}
        onOpenChange={(open) => { if (!open) setHistoryFor(null); }}
      />
    </div>
  );
}
