import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import i18n from "./i18n";
import { api, errorText, type Page } from "./api";
import type { Group, Machine, Season, Service, Tool, Village } from "./types";
import type { User } from "./auth";

const LONG = 5 * 60_000;

export const useVillages = () => useQuery({ queryKey: ["villages"], queryFn: () => api<Village[]>("/villages"), staleTime: LONG });
export const useServices = () => useQuery({ queryKey: ["services"], queryFn: () => api<Service[]>("/services"), staleTime: LONG });
export const useMachines = (type?: string) =>
  useQuery({ queryKey: ["machines", type ?? "all"], queryFn: () => api<Machine[]>("/machines", { query: { type } }) });
export const useGroups = () => useQuery({ queryKey: ["groups"], queryFn: () => api<Group[]>("/groups"), staleTime: LONG });
export const useSeasons = () => useQuery({ queryKey: ["seasons"], queryFn: () => api<Season[]>("/seasons"), staleTime: LONG });
export const useTools = (status?: string) => useQuery({ queryKey: ["tools", status ?? "all"], queryFn: () => api<Tool[]>("/tools", { query: { status } }) });
export const useUsers = (role?: string) =>
  useQuery({
    queryKey: ["users", role ?? "all"],
    queryFn: () => api<Page<User>>("/users", { query: { role, page_size: 200 } }).then((p) => p.items),
    staleTime: LONG,
  });
export const useSettings = () => useQuery({ queryKey: ["settings"], queryFn: () => api<Record<string, unknown>>("/settings") });

/** Lookup map helper: id → item. */
export function byId<T extends { id: number }>(list: T[] | undefined): Record<number, T> {
  const m: Record<number, T> = {};
  for (const x of list ?? []) m[x.id] = x;
  return m;
}

/** Mutation with toast + cache invalidation. */
export function useAct<TVars, TRes = unknown>(
  fn: (v: TVars) => Promise<TRes>,
  opts: { invalidate?: string[][]; success?: string; onSuccess?: (r: TRes, v: TVars) => void } = {},
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r, v) => {
      for (const k of opts.invalidate ?? []) void qc.invalidateQueries({ queryKey: k });
      toast.success(opts.success ?? i18n.t("common.saved"));
      opts.onSuccess?.(r, v);
    },
    onError: (e) => toast.error(errorText(e)),
  });
}
