import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api-client";
import { createCreatorRatesClient, isRatesEndpointMissing } from "@/lib/creator-rates-contract";

const client = createCreatorRatesClient((path, init) => apiRequest(path, init));

export const creatorRatesKey = ["creator-hourly-rates"] as const;

function retryUnlessMissing(failureCount: number, error: unknown) {
  if (isRatesEndpointMissing(error)) return false;
  return failureCount < 2;
}

export function useRevenueSettings(enabled = true) {
  return useQuery({
    queryKey: [...creatorRatesKey, "settings"],
    queryFn: () => client.getSettings(),
    enabled,
    retry: retryUnlessMissing,
  });
}

export function useCreatorRatesList(
  query: { search: string; page: number; limit?: number },
  enabled = true
) {
  const limit = query.limit ?? 20;
  return useQuery({
    queryKey: [...creatorRatesKey, "list", query.search, query.page, limit],
    queryFn: () => client.listCreators({ search: query.search, page: query.page, limit }),
    enabled,
    retry: retryUnlessMissing,
  });
}

export function useCreatorRateHistory(creatorId?: string, enabled = true) {
  return useQuery({
    queryKey: [...creatorRatesKey, "history", creatorId || ""],
    queryFn: () => client.getHistory(creatorId || ""),
    enabled: enabled && !!creatorId,
    retry: retryUnlessMissing,
  });
}

export function useCreatorOwnRate(enabled = true) {
  return useQuery({
    queryKey: [...creatorRatesKey, "own"],
    queryFn: () => client.getOwnRate(),
    enabled,
    retry: retryUnlessMissing,
  });
}

function useInvalidateRates() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: [...creatorRatesKey] });
}

export function useSetDefaultHourlyRate() {
  const invalidate = useInvalidateRates();
  return useMutation({
    mutationFn: (defaultRatePerHour: number) => client.putSettings(defaultRatePerHour),
    onSuccess: invalidate,
  });
}

export function useSetCreatorHourlyRate() {
  const invalidate = useInvalidateRates();
  return useMutation({
    mutationFn: ({ creatorId, ratePerHour }: { creatorId: string; ratePerHour: number | null }) =>
      client.putCreatorRate(creatorId, ratePerHour),
    onSuccess: invalidate,
  });
}

export function useSetCreatorHourlyRatesBulk() {
  const invalidate = useInvalidateRates();
  return useMutation({
    mutationFn: ({ creatorIds, ratePerHour }: { creatorIds: string[]; ratePerHour: number | null }) =>
      client.putBulk(creatorIds, ratePerHour),
    onSuccess: invalidate,
  });
}
