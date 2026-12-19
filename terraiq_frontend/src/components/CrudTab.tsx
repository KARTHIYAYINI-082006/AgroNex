import * as React from "react";
import { useForm } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Pencil, Plus } from "lucide-react";
import { api } from "@/lib/api";
import { useAct } from "@/lib/queries";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { QueryState, SearchInput, Table, Td } from "@/components/ui/misc";

export type FieldDef = {
  name: string; label: string; type?: "text" | "number" | "date" | "select" | "checkbox" | "email" | "tel" | "password";
  options?: { value: string | number; label: string }[]; required?: boolean; step?: string; createOnly?: boolean; editOnly?: boolean;
  span?: 1 | 2;
};
export type ColDef<T> = { label: string; render: (row: T) => React.ReactNode; className?: string };

/** Generic list + create/edit dialog for master data. */
export function CrudTab<T extends { id: number }>({
  queryKey, list, columns, fields, createPath, updatePath, updateMethod = "PATCH", searchText, canCreate = true,
  canEdit = true, toForm, title, extraActions,
}: {
  queryKey: string[]; list: () => Promise<T[]>; columns: ColDef<T>[]; fields: FieldDef[]; createPath?: string;
  updatePath?: (row: T) => string; updateMethod?: "PATCH" | "PUT"; searchText?: (row: T) => string; canCreate?: boolean;
  canEdit?: boolean; toForm?: (row: T) => Record<string, unknown>; title: string; extraActions?: (row: T) => React.ReactNode;
}) {
  const { t } = useTranslation();
  const q = useQuery({ queryKey, queryFn: list });
  const [search, setSearch] = React.useState("");
  const [editing, setEditing] = React.useState<T | null | "new">(null);
  const form = useForm<Record<string, unknown>>();

  const save = useAct(
    (v: Record<string, unknown>) => {
      const body: Record<string, unknown> = {};
      for (const f of fields) {
        if (editing === "new" ? f.editOnly : f.createOnly) continue;
        let val = v[f.name];
        if (f.type === "number" || (f.type === "select" && typeof f.options?.[0]?.value === "number")) {
          val = val === "" || val === undefined || val === null ? null : Number(val);
        } else if (val === "") val = null;
        if (f.type === "password" && !val) continue;
        body[f.name] = val;
      }
      return editing === "new"
        ? api(createPath!, { body })
        : api(updatePath!(editing as T), { method: updateMethod, body });
    },
    { invalidate: [queryKey], onSuccess: () => setEditing(null) },
  );

  const open = (row: T | "new") => {
    const init: Record<string, unknown> = {};
    for (const f of fields) init[f.name] = f.type === "checkbox" ? true : "";
    if (row !== "new") Object.assign(init, toForm ? toForm(row) : row);
    form.reset(init);
    setEditing(row);
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {searchText && <SearchInput value={search} onChange={setSearch} className="w-full sm:w-72" />}
        <div className="flex-1" />
        {canCreate && createPath && <Button onClick={() => open("new")}><Plus /> {t("common.add")}</Button>}
      </div>
      <QueryState q={q} empty={(d) => d.length === 0}>
        {(rows) => {
          const s = search.trim().toLowerCase();
          const shown = s && searchText ? rows.filter((r) => searchText(r).toLowerCase().includes(s)) : rows;
          return (
            <Table head={[...columns.map((c) => c.label), ""]}>
              {shown.map((r) => (
                <tr key={r.id} className="hover:bg-muted/40">
                  {columns.map((c, i) => <Td key={i} className={c.className}>{c.render(r)}</Td>)}
                  <Td className="text-right whitespace-nowrap">
                    {extraActions?.(r)}
                    {canEdit && updatePath && (
                      <Button variant="ghost" size="icon" onClick={() => open(r)} aria-label={t("common.edit")}><Pencil /></Button>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          );
        }}
      </QueryState>
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}
        title={`${editing === "new" ? t("common.add") : t("common.edit")} · ${title}`}
        footer={<>
          <Button variant="outline" onClick={() => setEditing(null)}>{t("common.cancel")}</Button>
          <Button loading={save.isPending} onClick={form.handleSubmit((v) => save.mutate(v))}>{t("common.save")}</Button>
        </>}>
        <form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={(e) => e.preventDefault()}>
          {fields.filter((f) => !(editing === "new" ? f.editOnly : f.createOnly)).map((f) => {
            const err = form.formState.errors[f.name] ? t("validation.required") : undefined;
            const reg = form.register(f.name, { required: f.required });
            return (
              <Field key={f.name} label={f.type === "checkbox" ? undefined : f.label} error={err} className={f.span === 2 ? "sm:col-span-2" : ""}>
                {f.type === "select" ? (
                  <Select {...reg}>
                    <option value="">{t("common.choose")}</option>
                    {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                ) : f.type === "checkbox" ? (
                  <Checkbox label={f.label} {...reg} />
                ) : (
                  <Input type={f.type ?? "text"} step={f.step ?? (f.type === "number" ? "any" : undefined)} {...reg} />
                )}
              </Field>
            );
          })}
        </form>
      </Dialog>
    </div>
  );
}
