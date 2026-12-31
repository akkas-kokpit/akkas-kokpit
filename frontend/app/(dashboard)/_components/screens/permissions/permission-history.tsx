"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CircleAlert, Loader2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  fetchPermissionHistory,
  fullName,
  type PermissionHistoryFilter,
  type PermissionHistoryItem,
  type PermissionHistoryKind,
  type UserAccess,
} from "@/lib/role-permissions";
import { cn } from "@/lib/utils";

import { PERMISSION_CATALOG } from "../../../_lib/permission-catalog";

const KINDS: { value: PermissionHistoryKind; label: string }[] = [
  { value: "people", label: "Kişi yetkileri" },
  { value: "roles", label: "Roller" },
  { value: "teams", label: "Ekipler" },
  { value: "denied", label: "Reddedilen denemeler" },
  { value: "export", label: "Excel'e aktarma" },
];

/** Kayıtlarda izinler kod adıyla durur ("chat:use"); ekranda Türkçe adı yazılır */
const LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(PERMISSION_CATALOG).map(([code, info]) => [code, info.label]),
);

function withLabels(text: string): string {
  // Artık olmayan eski izinlerin kod adı olduğu gibi kalır
  return text.replace(/[a-z][a-z-]*(?::[a-z][a-z-]*)+/g, (code) => LABELS[code] ?? code);
}

type Change = { tone: "added" | "removed" | "neutral"; title: string; text: string };

const ADDED = /^(verilen|eklenen|kişiye özel verilen|kapatması kaldırılan|üyeye yeniden|izinler)/;
const REMOVED = /^(kaldırılan|alınan|çıkarılan|kişiye özel kaldırılan|kişiye özel kapatılan|üyeye geçmeyecek)/;

/** "Rol güncellendi: Çalışan — verilen izinler: chat:use; …" → başlık, kim / ne, değişiklikler */
function parseDetails(details: string): { action: string; target: string; changes: Change[] } {
  const [head, ...rest] = details.split(" — ");
  const colon = head.indexOf(": ");
  const action = colon === -1 ? head : head.slice(0, colon);
  const target = colon === -1 ? "" : head.slice(colon + 2);
  const changes = rest
    .join(" — ")
    .split("; ")
    .filter(Boolean)
    .map((part): Change => {
      const match = /^([^:(]+): (.+)$/.exec(part);
      if (!match) return { tone: "neutral", title: "", text: withLabels(part) };
      return {
        tone: REMOVED.test(match[1]) ? "removed" : ADDED.test(match[1]) ? "added" : "neutral",
        title: match[1],
        text: withLabels(match[2]),
      };
    });
  return { action, target, changes };
}

const DATE_FORMAT = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const fieldClass =
  "flex h-9 items-center gap-2 rounded-lg border border-input bg-popover px-2.5 text-sm md:h-8";

/** Yetkilendirme → Geçmiş: işlem kayıtları, en yeni üstte; 50'şer yüklenir */
export function PermissionHistory({ people }: { people: UserAccess[] }) {
  const [filter, setFilter] = useState<PermissionHistoryFilter>({});
  const [items, setItems] = useState<PermissionHistoryItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Süzgeç hızla değişirse eski isteğin cevabı yenisinin üstüne yazmasın */
  const requestRef = useRef(0);

  /** `before` verilirse o kayıttan eskiler listenin sonuna eklenir */
  function load(next: PermissionHistoryFilter) {
    const request = ++requestRef.current;
    setIsLoading(true);
    setError(null);
    fetchPermissionHistory(next)
      .then((result) => {
        if (request !== requestRef.current) return;
        setItems((current) => (next.before ? [...current, ...result.items] : result.items));
        setHasMore(result.hasMore);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (request !== requestRef.current) return;
        // Yeni süzgeç yüklenemediyse eski liste sonuçmuş gibi kalmasın
        if (!next.before) setItems([]);
        setError(err instanceof Error ? err.message : "Geçmiş yüklenemedi.");
        setIsLoading(false);
      });
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load(filter);
  }, [filter]);

  // İşten ayrılanlar da seçilebilir: geçmişte onların da kaydı var
  const options = useMemo(
    () => [...people].sort((a, b) => fullName(a).localeCompare(fullName(b), "tr")),
    [people],
  );
  const isFiltered = Object.values(filter).some((value) => value !== undefined);

  function personSelect(key: "personId" | "actorId", label: string) {
    return (
      <label className={fieldClass}>
        <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
        <select
          value={filter[key] ?? ""}
          onChange={(event) =>
            setFilter((f) => ({ ...f, [key]: event.target.value ? Number(event.target.value) : undefined }))
          }
          className="h-full w-[130px] min-w-0 bg-transparent text-sm outline-none"
        >
          <option value="">Hepsi</option>
          {options.map((person) => (
            <option key={person.id} value={person.id}>
              {fullName(person)}
              {person.isActive ? "" : " (pasif)"}
            </option>
          ))}
        </select>
      </label>
    );
  }

  function dayInput(key: "from" | "to", label: string) {
    return (
      <label className={fieldClass}>
        <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
        <input
          type="date"
          value={filter[key] ?? ""}
          min={key === "to" ? filter.from : undefined}
          max={key === "from" ? filter.to : undefined}
          onChange={(event) => setFilter((f) => ({ ...f, [key]: event.target.value || undefined }))}
          className="h-full bg-transparent text-sm outline-none"
        />
      </label>
    );
  }

  return (
    <section
      aria-label="Yetki geçmişi"
      className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card lg:min-h-0 lg:flex-1"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
        <label className={fieldClass}>
          <span className="shrink-0 text-xs text-muted-foreground">Tür</span>
          <select
            value={filter.kind ?? ""}
            onChange={(event) =>
              setFilter((f) => ({
                ...f,
                kind: (event.target.value || undefined) as PermissionHistoryKind | undefined,
              }))
            }
            className="h-full bg-transparent text-sm outline-none"
          >
            <option value="">Hepsi</option>
            {KINDS.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label}
              </option>
            ))}
          </select>
        </label>
        {personSelect("personId", "Kimin yetkisi")}
        {personSelect("actorId", "Değiştiren")}
        {dayInput("from", "Başlangıç")}
        {dayInput("to", "Bitiş")}
        {isFiltered && (
          <button
            type="button"
            onClick={() => setFilter({})}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-chart-4 hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <X className="size-3.5" aria-hidden />
            Temizle
          </button>
        )}
      </div>

      <div
        aria-busy={isLoading}
        className={cn(
          "transition-opacity lg:relative lg:min-h-0 lg:flex-1 lg:overflow-y-auto",
          isLoading && items.length > 0 && "opacity-60",
        )}
      >
        {/* Bilgisayarda sütun başlıkları; telefonda her kayıt alt alta yazılır */}
        <div className="sticky top-0 z-10 hidden border-b border-border bg-secondary px-3 py-1.5 text-xs font-semibold text-muted-foreground md:grid md:grid-cols-[120px_160px_240px_1fr] md:gap-3">
          <span>Tarih</span>
          <span>Değiştiren</span>
          <span>İşlem</span>
          <span>Ne değişti</span>
        </div>
        {error && (
          <p role="alert" className="flex items-center gap-2 px-4 py-3 text-sm text-destructive">
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            {error}
          </p>
        )}
        {items.length === 0 && !error && (
          <p className="flex items-center justify-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
            {isLoading ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden />
                Yükleniyor...
              </>
            ) : isFiltered ? (
              "Bu süzgece uyan kayıt yok."
            ) : (
              "Henüz kayıt yok."
            )}
          </p>
        )}
        <ul>
          {items.map((item) => (
            <HistoryRow key={item.id} item={item} />
          ))}
        </ul>
        {hasMore && items.length > 0 && (
          <div className="flex justify-center py-2.5">
            <Button
              variant="outline"
              className="h-9 gap-2 md:h-8 md:text-xs"
              disabled={isLoading}
              onClick={() => load({ ...filter, before: items[items.length - 1]?.id })}
            >
              {isLoading && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Daha eski kayıtlar
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

function HistoryRow({ item }: { item: PermissionHistoryItem }) {
  const { action, target, changes } = parseDetails(item.details);
  const isDenied = action === "Reddedilen deneme";

  return (
    <li
      className={cn(
        "flex flex-col gap-1 border-b border-border px-3 py-2.5 text-sm md:grid md:grid-cols-[120px_160px_240px_1fr] md:items-start md:gap-3 md:py-1.5 md:text-xs",
        isDenied && "bg-warning-muted",
      )}
    >
      <time dateTime={item.createdAt} className="text-xs text-muted-foreground tabular-nums">
        {DATE_FORMAT.format(new Date(item.createdAt))}
      </time>
      <span className="font-medium">
        {item.actor ? fullName(item.actor) : <span className="text-subtle">Silinmiş kullanıcı</span>}
      </span>
      <span className="min-w-0 break-words">
        <span className={cn("text-muted-foreground", isDenied && "font-medium text-warning")}>{action}</span>
        {target && <span className="block font-medium">{withLabels(target)}</span>}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5 break-words">
        {changes.map((change, index) => (
          <span key={index}>
            {change.title && (
              <span
                className={cn(
                  "font-medium",
                  change.tone === "added" && "text-emerald-700 dark:text-emerald-400",
                  change.tone === "removed" && "text-destructive",
                )}
              >
                {change.tone === "added" ? "+ " : change.tone === "removed" ? "− " : ""}
                {change.title}:{" "}
              </span>
            )}
            {change.text}
          </span>
        ))}
      </span>
    </li>
  );
}
