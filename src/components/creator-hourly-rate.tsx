import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { QueryState } from "@/components/creator-revenue-ui";
import { useToast } from "@/hooks/use-toast";
import { errorMessage, formatIstDateTime, formatRate } from "@/lib/creator-revenue";
import {
  findCreatorRate,
  isRatesEndpointMissing,
  parseRatePerHour,
} from "@/lib/creator-rates-contract";
import {
  useCreatorRateHistory,
  useCreatorRatesList,
  useSetCreatorHourlyRate,
} from "@/lib/creator-rates";

export const RATE_FORWARD_NOTE = "Changes apply to watch time credited from now on. Hours already recorded keep the rate from that day.";

export function DefaultBadge() {
  return (
    <span className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
      Default
    </span>
  );
}

export function RatesUnavailable({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-8 text-center">
      <p className="font-semibold text-foreground">Per-creator rates are not on the API yet</p>
      <p className="mt-1 text-sm text-muted-foreground">
        This section will load when revenue settings are deployed. Existing creator revenue stays available.
      </p>
      {onRetry && (
        <Button type="button" variant="outline" size="sm" className="mt-3" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

export function RateHistorySheet({
  creatorId,
  name,
  open,
  onOpenChange,
}: {
  creatorId: string | null;
  name?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const history = useCreatorRateHistory(creatorId || undefined, open && !!creatorId);
  const missing = history.isError && isRatesEndpointMissing(history.error);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto bg-card text-foreground sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Rate history</SheetTitle>
          <SheetDescription>
            {name || "Creator"}. Each row is the rate from that time forward.
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-2">
          {history.isLoading ? (
            <QueryState isLoading loadingLabel="Loading rate history" />
          ) : missing ? (
            <RatesUnavailable onRetry={() => history.refetch()} />
          ) : history.isError ? (
            <QueryState isError error={history.error} onRetry={() => history.refetch()} />
          ) : (history.data?.items.length || 0) === 0 ? (
            <p className="text-sm text-muted-foreground">No rate history yet.</p>
          ) : history.data?.items.map((row, index) => (
            <div key={`${row.effectiveFrom}-${index}`} className="rounded-lg border border-border px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  {row.ratePerHour == null ? "Platform default" : formatRate(row.ratePerHour)}
                </p>
                <span className="text-xs text-muted-foreground">{formatIstDateTime(row.effectiveFrom)}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{row.changedBy}</p>
            </div>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function CreatorHourlyRateCard({
  creatorId,
  search,
  canEdit,
}: {
  creatorId: string;
  search?: string;
  canEdit: boolean;
}) {
  const { toast } = useToast();
  const list = useCreatorRatesList({ search: search || creatorId, page: 1, limit: 20 }, !!creatorId);
  const save = useSetCreatorHourlyRate();
  const item = findCreatorRate(list.data, creatorId);
  const [draft, setDraft] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const missing = list.isError && isRatesEndpointMissing(list.error);

  useEffect(() => {
    if (!item) return;
    setDraft(item.ratePerHour == null ? String(item.effectiveRatePerHour) : String(item.ratePerHour));
  }, [item]);

  const onSave = async () => {
    const parsed = parseRatePerHour(draft);
    if (parsed.ok === false) {
      setFormError(parsed.error);
      return;
    }
    setFormError(null);
    try {
      await save.mutateAsync({ creatorId, ratePerHour: parsed.ratePerHour });
      toast({ title: "Creator rate updated", description: RATE_FORWARD_NOTE });
    } catch (error) {
      toast({ title: "Could not update this rate", description: errorMessage(error, "Try again."), variant: "destructive" });
    }
  };

  const onReset = async () => {
    setFormError(null);
    try {
      await save.mutateAsync({ creatorId, ratePerHour: null });
      toast({ title: "Creator uses the platform default", description: RATE_FORWARD_NOTE });
    } catch (error) {
      toast({ title: "Could not reset this rate", description: errorMessage(error, "Try again."), variant: "destructive" });
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Hourly rate</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          INR per hour of watch time on this creator&apos;s films. {RATE_FORWARD_NOTE}
        </p>
        {list.isLoading ? (
          <QueryState isLoading loadingLabel="Loading this creator's rate" />
        ) : missing ? (
          <RatesUnavailable onRetry={() => list.refetch()} />
        ) : list.isError ? (
          <QueryState isError error={list.error} onRetry={() => list.refetch()} />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-2xl font-bold tabular-nums">
                {item ? formatRate(item.effectiveRatePerHour) : "No saved rate yet"}
              </p>
              {item?.usesDefault && <DefaultBadge />}
            </div>
            {item?.updatedAt && (
              <p className="text-xs text-muted-foreground">Updated {formatIstDateTime(item.updatedAt)}</p>
            )}
            {!item && (
              <p className="text-sm text-muted-foreground">
                This creator is not in the current rate list. Saving a rate creates their row.
              </p>
            )}
            {canEdit ? (
              <div className="space-y-2">
                <Label htmlFor={`creator-hourly-rate-${creatorId}`}>INR per watch hour</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id={`creator-hourly-rate-${creatorId}`}
                    inputMode="decimal"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder="5.00"
                    className="w-[160px]"
                  />
                  <Button type="button" onClick={onSave} disabled={save.isPending}>
                    {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Save rate
                  </Button>
                  <Button type="button" variant="outline" onClick={onReset} disabled={save.isPending || item?.usesDefault === true}>
                    Use default
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">0 or more, at most two decimal places. Use default clears a personal rate.</p>
                {formError && <p className="text-sm text-rose-500">{formError}</p>}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Only admins can change this rate.</p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" size="sm" onClick={() => setHistoryOpen(true)}>
                Rate history
              </Button>
              <Link href="/creator-rates" className="text-sm font-semibold text-primary hover:underline">
                All creator rates
              </Link>
            </div>
          </>
        )}
        <RateHistorySheet
          creatorId={creatorId}
          name={item?.name}
          open={historyOpen}
          onOpenChange={setHistoryOpen}
        />
      </CardContent>
    </Card>
  );
}
