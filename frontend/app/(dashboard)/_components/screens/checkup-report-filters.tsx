"use client";

import { useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, X } from "lucide-react";

import {
  describeFilter,
  districtOptionsOf,
  EMPTY,
  FILTER_GROUP_ORDER,
  isFilterSet,
  optionsOf,
  type ActiveFilter,
  type FilterField,
  type FilterValue,
} from "@/lib/checkup-filters";
import { cn } from "@/lib/utils";

/**
 * Raporlar sayfasının solundaki filtre paneli.
 * Sorular formdaki bölümlere göre gruplu; bölümler açılıp kapanır.
 * Birden fazla filtre seçilirse hepsine uyan firmalar listelenir.
 */
export function CheckupReportFilterPanel({
  fields,
  filters,
  onChange,
}: {
  fields: FilterField[];
  filters: ActiveFilter[];
  onChange: (filters: ActiveFilter[]) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, FilterField[]>();
    fields.forEach((field) => map.set(field.group, [...(map.get(field.group) ?? []), field]));
    const rank = (group: string) => {
      const index = FILTER_GROUP_ORDER.indexOf(group);
      return index < 0 ? FILTER_GROUP_ORDER.length : index;
    };
    return Array.from(map).sort(([a], [b]) => rank(a) - rank(b));
  }, [fields]);

  // Bölümler başta kapalı; filtresi olan bölüm (yazılı aramayla eklenen dahil) açık görünür.
  // Kullanıcının açıp kapattığı ayrıca tutulur.
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [closed, setClosed] = useState<Set<string>>(new Set());

  function isGroupOpen(group: string, activeCount: number) {
    return opened.has(group) || (activeCount > 0 && !closed.has(group));
  }

  // Açılan bölüm, panelin en üstüne kaydırılır (sorular hemen görünsün)
  const scrollRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef(new Map<string, HTMLElement>());

  function toggleGroup(group: string, activeCount: number) {
    const open = isGroupOpen(group, activeCount);
    const without = (set: Set<string>) => new Set([...set].filter((item) => item !== group));
    setOpened(open ? without(opened) : new Set([...opened, group]));
    setClosed(open ? new Set([...closed, group]) : without(closed));
    if (!open) {
      requestAnimationFrame(() => {
        const container = scrollRef.current;
        const section = sectionRefs.current.get(group);
        if (container && section) {
          container.scrollTo({ top: section.offsetTop, behavior: "smooth" });
        }
      });
    }
  }

  function valueOf(fieldId: string): FilterValue | null {
    return filters.find((filter) => filter.fieldId === fieldId)?.value ?? null;
  }

  function setValue(fieldId: string, value: FilterValue | null) {
    let current = filters;
    // İl değişince başka ile ait ilçe seçimi kalkar
    if (fieldId === "city") {
      const district = current.find((filter) => filter.fieldId === "district");
      const city = value?.kind === "values" ? value.values[0] : undefined;
      const keep =
        district?.value.kind === "values" &&
        city &&
        district.value.values.every((item) => item.startsWith(`${city}|`));
      if (!keep) current = current.filter((filter) => filter.fieldId !== "district");
    }
    if (!value || !isFilterSet(value)) {
      onChange(current.filter((filter) => filter.fieldId !== fieldId));
      return;
    }
    // Var olan filtre yerinde güncellenir (sütun sırası kaymasın)
    const exists = current.some((filter) => filter.fieldId === fieldId);
    onChange(
      exists
        ? current.map((filter) => (filter.fieldId === fieldId ? { fieldId, value } : filter))
        : [...current, { fieldId, value }],
    );
  }

  // İlçe seçenekleri: seçilen ilin bütün ilçeleri
  function choiceOptions(field: FilterField) {
    if (field.id !== "district") return optionsOf(field);
    const cityFilter = valueOf("city");
    const city = cityFilter?.kind === "values" ? cityFilter.values[0] : undefined;
    return city && city !== EMPTY ? districtOptionsOf(city) : [];
  }

  return (
    <aside className="flex flex-col overflow-hidden rounded-xl border border-border bg-card lg:max-h-[calc(125vh-190px)]">
      <div className="flex items-center justify-between border-b border-border px-[18px] py-3.5">
        <h2 className="text-base font-semibold">Filtreler</h2>
        {filters.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="text-xs text-primary hover:underline"
          >
            Temizle
          </button>
        )}
      </div>

      <div ref={scrollRef} className="relative flex-1 overflow-y-auto">
        {groups.map(([group, items]) => {
          const activeCount = items.filter((field) => valueOf(field.id)).length;
          const isOpen = isGroupOpen(group, activeCount);
          return (
            <section
              key={group}
              ref={(element) => {
                if (element) sectionRefs.current.set(group, element);
                else sectionRefs.current.delete(group);
              }}
              className="border-b border-border last:border-b-0"
            >
              <button
                type="button"
                onClick={() => toggleGroup(group, activeCount)}
                aria-expanded={isOpen}
                className={cn(
                  "flex w-full items-center justify-between gap-2 px-[18px] py-3.5 text-left transition-colors hover:bg-secondary/50",
                  isOpen && "bg-secondary/40",
                )}
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  {group}
                  {activeCount > 0 && (
                    <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold leading-[18px] text-primary-foreground">
                      {activeCount}
                    </span>
                  )}
                </span>
                {isOpen ? (
                  <ChevronDown className="size-4 text-foreground/60" aria-hidden />
                ) : (
                  <ChevronRight className="size-4 text-foreground/60" aria-hidden />
                )}
              </button>

              {isOpen && (
                <div className="flex flex-col gap-2 px-[18px] pb-4 pt-2">
                  {items.map((field) => (
                    <FieldFilter
                      key={field.id}
                      field={field}
                      options={choiceOptions(field)}
                      districtEnabled={Boolean(
                        valueOf("city")?.kind === "values" &&
                          (valueOf("city") as { values: string[] }).values.some((v) => v !== EMPTY),
                      )}
                      value={valueOf(field.id)}
                      onChange={(value) => setValue(field.id, value)}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </aside>
  );
}

function FieldFilter({
  field,
  options,
  districtEnabled,
  value,
  onChange,
}: {
  field: FilterField;
  options: { value: string; label: string }[];
  /** İlçe listesi sadece il seçiliyken açılır */
  districtEnabled: boolean;
  value: FilterValue | null;
  onChange: (value: FilterValue | null) => void;
}) {
  const label = <p className="mb-2 text-[13px] text-foreground">{field.label}</p>;

  // Var / Yok soruları: tek satır, sağda iki küçük düğme. Seçili olana tekrar basınca kalkar.
  if (field.kind === "yesno" || field.kind === "certificate") {
    const [yes, no] = optionsOf(field);
    const selected = value?.kind === "values" && value.values.length === 1 ? value.values[0] : null;
    const minCount = value?.kind === "values" ? (value.minCount ?? null) : null;
    const showCount = field.kind === "yesno" && field.countKey && selected === "yes";
    return (
      <div className="py-1.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] leading-snug text-foreground">{field.label}</span>
        <div role="group" aria-label={field.label} className="flex shrink-0 gap-1">
          {[yes, no].map((option) => {
            const isOn = selected === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isOn}
                onClick={() =>
                  onChange(isOn ? null : { kind: "values", values: [option.value] })
                }
                className={cn(
                  "h-7 min-w-[46px] rounded-md border px-2.5 text-xs font-medium transition-colors",
                  isOn
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground/70 hover:border-primary/50 hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>
      {showCount && (
        <div className="mt-1.5 flex items-center justify-end gap-1.5 text-xs text-muted-foreground">
          <span>{field.countUnit === "%" ? "Oranı en az %" : "En az"}</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            aria-label={`${field.label}: en az`}
            placeholder="—"
            value={minCount ?? ""}
            onChange={(event) =>
              onChange({
                kind: "values",
                values: ["yes"],
                minCount: event.target.value === "" ? null : Number(event.target.value),
              })
            }
            className="h-7 w-[58px] rounded-md border border-input bg-transparent px-2 text-center text-[12px] text-foreground outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-ring"
          />
          {field.countUnit !== "%" && <span>adet</span>}
        </div>
      )}
      </div>
    );
  }

  // Yazı soruları (adres, NACE, ürünler): içinde geçen
  if (field.kind === "text") {
    const current = value?.kind === "text" ? value.text : "";
    return (
      <div className="flex items-center justify-between gap-3 py-1.5">
        <span className="text-[13px] leading-snug text-foreground">{field.label}</span>
        <input
          type="text"
          aria-label={field.label}
          placeholder={field.placeholder}
          value={current}
          onChange={(event) => onChange({ kind: "text", text: event.target.value })}
          className="h-7 w-[124px] shrink-0 rounded-md border border-input bg-transparent px-2 text-[12px] outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
    );
  }

  // Tarih: başlık üstte, altında "başlangıç – bitiş"
  if (field.kind === "date") {
    const range = value?.kind === "dateRange" ? value : { kind: "dateRange" as const, from: null, to: null };
    const update = (key: "from" | "to", text: string) => {
      const next = { ...range, [key]: text || null };
      onChange(next.from || next.to ? next : null);
    };
    const inputClass =
      "h-7 min-w-0 flex-1 rounded-md border border-input bg-transparent px-1.5 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring";
    return (
      <div className="py-1.5">
        <span className="text-[13px] leading-snug text-foreground">{field.label}</span>
        <div className="mt-1.5 flex items-center gap-1">
          <input
            type="date"
            aria-label={`${field.label}: başlangıç`}
            value={range.from ?? ""}
            max={range.to ?? undefined}
            onChange={(event) => update("from", event.target.value)}
            className={inputClass}
          />
          <span className="text-foreground/50">–</span>
          <input
            type="date"
            aria-label={`${field.label}: bitiş`}
            value={range.to ?? ""}
            min={range.from ?? undefined}
            onChange={(event) => update("to", event.target.value)}
            className={inputClass}
          />
        </div>
      </div>
    );
  }

  // Sayılar: tek satır, sağda "en az – en çok"
  if (field.kind === "number") {
    const range = value?.kind === "range" ? value : { kind: "range" as const, min: null, max: null };
    const update = (key: "min" | "max", text: string) =>
      onChange({ ...range, [key]: text === "" ? null : Number(text) });
    return (
      <div className="flex items-center justify-between gap-3 py-1.5">
        <span className="text-[13px] leading-snug text-foreground">{field.label}</span>
        <div className="flex shrink-0 items-center gap-1">
          <NumberBox placeholder="En az" value={range.min} onChange={(text) => update("min", text)} />
          <span className="text-foreground/50">–</span>
          <NumberBox placeholder="En çok" value={range.max} onChange={(text) => update("max", text)} />
        </div>
      </div>
    );
  }

  // İl / ilçe: tek satır açılır liste (ilçe, il seçilince açılır)
  if (field.id === "city" || field.id === "district") {
    const current = value?.kind === "values" ? (value.values[0] ?? "") : "";
    const choices = options.filter((option) => option.value !== EMPTY);
    const disabled = field.id === "district" && !districtEnabled;
    return (
      <div className="flex items-center justify-between gap-3 py-1.5">
        <span className="text-[13px] leading-snug text-foreground">{field.label}</span>
        <select
          aria-label={field.label}
          value={current}
          disabled={disabled}
          onChange={(event) =>
            onChange(event.target.value ? { kind: "values", values: [event.target.value] } : null)
          }
          className="h-7 w-[160px] shrink-0 rounded-md border border-input bg-transparent px-2 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <option value="">{disabled ? "Önce il seçin" : "Tümü"}</option>
          {choices.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
          <option value={EMPTY}>Cevaplanmamış</option>
        </select>
      </div>
    );
  }

  // Seçenekler (ciro aralıkları vb.): birden fazla işaretlenebilir
  const selected = value?.kind === "values" ? value.values : [];
  return (
    <div>
      {label}
      <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
        {options.length <= 1 && (
          <p className="px-2 py-1 text-xs text-muted-foreground">Kayıtlı firmalarda bilgi yok.</p>
        )}
        {options.map((option) => {
          const checked = selected.includes(option.value);
          return (
            <label
              key={option.value}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1 text-[13px] hover:bg-secondary",
                checked ? "text-foreground" : "text-foreground/75",
              )}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() =>
                  onChange({
                    kind: "values",
                    values: checked
                      ? selected.filter((item) => item !== option.value)
                      : [...selected, option.value],
                  })
                }
                className="size-4 accent-[var(--primary)]"
              />
              {option.label}
            </label>
          );
        })}
      </div>
    </div>
  );
}

function NumberBox({
  placeholder,
  value,
  onChange,
}: {
  placeholder: string;
  value: number | null;
  onChange: (text: string) => void;
}) {
  return (
    <input
      type="number"
      inputMode="numeric"
      min={0}
      placeholder={placeholder === "En az" ? "min" : "maks"}
      aria-label={placeholder}
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value)}
      className="h-7 w-[58px] rounded-md border border-input bg-transparent px-2 text-[12px] outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-ring"
    />
  );
}

/** Sonuç tablosunun üstünde seçili filtrelerin özeti (✕ ile kaldırılır) */
export function ActiveFilterChips({
  fields,
  filters,
  onChange,
}: {
  fields: FilterField[];
  filters: ActiveFilter[];
  onChange: (filters: ActiveFilter[]) => void;
}) {
  if (filters.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5 border-b border-border bg-secondary/30 px-5 py-2.5">
      {filters.map((filter) => {
        const field = fields.find((item) => item.id === filter.fieldId);
        if (!field) return null;
        return (
          <span
            key={filter.fieldId}
            className="flex items-center gap-1 rounded-full bg-primary/10 py-0.5 pl-2.5 pr-1 text-xs text-foreground"
          >
            {field.label}: <span className="font-medium">{describeFilter(field, filter.value)}</span>
            <button
              type="button"
              onClick={() => onChange(filters.filter((item) => item.fieldId !== filter.fieldId))}
              aria-label={`${field.label} filtresini kaldır`}
              className="rounded-full p-0.5 text-muted-foreground hover:bg-primary/15 hover:text-foreground"
            >
              <X className="size-3" aria-hidden />
            </button>
          </span>
        );
      })}
    </div>
  );
}
