"use client";

import { useCallback, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  Calculator,
  CalendarCheck,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FileUp,
  Gavel,
  HandCoins,
  IdCard,
  Landmark,
  LayoutGrid,
  ReceiptText,
  SlidersHorizontal,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";

import { useLiveSessionUser } from "@/components/auth/live-session-user";
import { ApiError } from "@/lib/api";
import { MONTH_NAMES, PERIOD_STATUS_LABELS, type PeriodStatus } from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { isActivePath } from "../../../_lib/navigation";
import { hasPermission } from "../../../_lib/permissions";

/* ------------------------------------------------------------------------ */
/* Seçili dönem: bütün bordro sayfalarında ortak, tarayıcıda hatırlanır       */
/* ------------------------------------------------------------------------ */

const STORAGE_KEY = "kokpit.payroll.period";
const EVENT = "kokpit-payroll-period";

function defaultPeriod() {
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() + 1}`;
}

function read(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? defaultPeriod();
  } catch {
    return defaultPeriod();
  }
}

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function usePayrollPeriod() {
  const value = useSyncExternalStore(subscribe, read, defaultPeriod);
  const [year, month] = value.split("-").map(Number);

  const setPeriod = useCallback((nextYear: number, nextMonth: number) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, `${nextYear}-${nextMonth}`);
    } catch {
      // Depolama kapalıysa seçim yalnız bu sekmede kalır
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);

  return { year, month, setPeriod };
}

export function PeriodPicker({ year, month, onChange }: { year: number; month: number; onChange: (year: number, month: number) => void }) {
  const shift = (delta: number) => {
    const index = year * 12 + (month - 1) + delta;
    onChange(Math.floor(index / 12), (index % 12) + 1);
  };
  return (
    <div className="flex items-center gap-1 rounded-xl border border-border bg-card p-1">
      <button type="button" onClick={() => shift(-1)} className="rounded-lg p-1.5 hover:bg-muted" aria-label="Önceki ay">
        <ChevronLeft className="size-4" />
      </button>
      <span className="min-w-28 text-center text-sm font-semibold tabular-nums">
        {MONTH_NAMES[month - 1]} {year}
      </span>
      <button type="button" onClick={() => shift(1)} className="rounded-lg p-1.5 hover:bg-muted" aria-label="Sonraki ay">
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

const STATUS_TONES: Record<PeriodStatus, string> = {
  OPEN: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  CALCULATED: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  CLOSED: "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300",
};

export function PeriodStatusBadge({ status }: { status: PeriodStatus }) {
  return (
    <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", STATUS_TONES[status])}>
      {PERIOD_STATUS_LABELS[status]}
    </span>
  );
}

/* ------------------------------------------------------------------------ */
/* Bordro alt sayfaları arasında sekmeler                                    */
/* ------------------------------------------------------------------------ */

type PayrollTab = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Sayfanın izni (navigation.ts ile aynı) */
  permission: "payroll:manage" | "payroll:view";
};

const TABS: PayrollTab[] = [
  { href: "/bordrolama", label: "Bordrolama İşlemleri", icon: LayoutGrid, permission: "payroll:manage" },
  { href: "/bordrolama/puantaj", label: "Personel Puantaj Listesi", icon: CalendarCheck, permission: "payroll:manage" },
  { href: "/bordrolama/toplu-puantaj", label: "Toplu Puantaj Hazırlama", icon: CalendarDays, permission: "payroll:manage" },
  { href: "/bordrolama/banka-maas", label: "Banka Maaş Ödeme Listesi", icon: Landmark, permission: "payroll:manage" },
  { href: "/bordrolama/muhasebe", label: "Muhasebe Fişi", icon: BookOpen, permission: "payroll:manage" },
  { href: "/bordrolama/ek-odeme", label: "Ek Ödeme ve Kesinti Fişleri", icon: ReceiptText, permission: "payroll:manage" },
  { href: "/bordrolama/kidem-ihbar", label: "Kıdem-İhbar Listesi", icon: HandCoins, permission: "payroll:manage" },
  { href: "/bordrolama/icra-nafaka", label: "Personel İcra/Nafaka Takibi", icon: Gavel, permission: "payroll:manage" },
  { href: "/bordrolama/e-bildirge", label: "E-Bildirge Hazırlama", icon: FileUp, permission: "payroll:manage" },
  { href: "/bordrolama/rapor-sorgulama", label: "Personel Rapor Sorgulama", icon: Stethoscope, permission: "payroll:manage" },
  { href: "/bordrolama/ucret-kartlari", label: "Ücret Kartları", icon: IdCard, permission: "payroll:manage" },
  { href: "/bordrolama/parametreler", label: "Personel Parametreleri", icon: SlidersHorizontal, permission: "payroll:manage" },
  { href: "/bordro-hesaplama", label: "Bordro Hesaplama", icon: Calculator, permission: "payroll:view" },
];

/**
 * Bordro sayfaları, iki sıra kart olarak. Kişi yalnızca izni olan sayfaların
 * kartını görür. Telefonda iki sıra yana kaydırılır, sayfayı aşağı itmez.
 */
export function PayrollTabs() {
  const pathname = usePathname();
  const user = useLiveSessionUser();
  const tabs = TABS.filter((tab) => hasPermission(user, tab.permission));
  if (tabs.length < 2) return null;

  return (
    <nav
      aria-label="Bordro sayfaları"
      style={{ "--payroll-tab-cols": Math.ceil(tabs.length / 2) } as CSSProperties}
      className="-mx-1 grid auto-cols-[9.5rem] grid-flow-col grid-rows-2 gap-1.5 overflow-x-auto p-1 lg:grid-flow-row lg:grid-cols-[repeat(var(--payroll-tab-cols),minmax(0,1fr))] lg:grid-rows-none lg:overflow-visible"
    >
      {tabs.map((tab) => {
        const active = tab.href === "/bordrolama" ? pathname === tab.href : isActivePath(pathname, tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-12 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-[13px] leading-tight font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              active
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "border-border bg-card text-foreground hover:border-primary/40 hover:bg-muted",
            )}
          >
            <tab.icon className={cn("size-[18px] shrink-0", !active && "text-primary")} aria-hidden />
            <span className="min-w-0">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Geri düğmesi: bir üst sayfaya döner (modülden Bordrolama İşlemleri'ne,
 * fişten listesine). Tarayıcı geçmişine bağlı değil; yeni sekmede açılan
 * sayfada da aynı yere gider.
 */
export function BackLink({ href = "/bordrolama", label = "Bordrolama İşlemleri" }: { href?: string; label?: string }) {
  return (
    <Link
      href={href}
      title={`${label} sayfasına dön`}
      className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-primary px-3.5 text-sm font-semibold text-primary-foreground shadow-sm ring-1 ring-primary/20 transition hover:-translate-x-0.5 hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
    >
      <ArrowLeft className="size-[18px]" strokeWidth={2.5} aria-hidden />
      <span>Geri</span>
      <span className="hidden font-normal opacity-80 lg:inline">· {label}</span>
    </Link>
  );
}

/**
 * Bordro sayfalarının ortak üst kısmı: Geri, başlık, kısa açıklama, sağda
 * düğmeler ve sayfa sekmeleri. Bütün sayfalarda aynı yükseklikte ve sayfa
 * kayarken üstte sabit kalır.
 */
export function PayrollHeader({
  title,
  description,
  actions,
  back = { href: "/bordrolama", label: "Bordrolama İşlemleri" },
}: {
  title: ReactNode;
  description?: string;
  actions?: ReactNode;
  back?: { href: string; label: string } | false;
}) {
  return (
    <div className="z-30 -mx-1 bg-background px-1 pb-2 md:sticky md:-top-10 md:-mt-10 md:pt-10">
      <header className="flex flex-col gap-2.5 rounded-2xl border border-border bg-card px-4 pt-3 pb-2 shadow-sm sm:px-5">
        <div className="flex min-h-11 items-center gap-3">
          {back && <BackLink href={back.href} label={back.label} />}
          <div className="flex min-w-0 flex-1 flex-col">
            <h1 className="truncate text-lg font-semibold tracking-tight sm:text-xl">{title}</h1>
            <p className="hidden truncate text-sm text-muted-foreground sm:block" title={description}>
              {description ?? "\u00a0"}
            </p>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
        <PayrollTabs />
      </header>
    </div>
  );
}

/**
 * Sayfanın altındaki işlem düğmeleri (Ekle, Değiştir, Kaydet, Vazgeç…):
 * içerik kısa da olsa uzun da olsa ekranın altında sabit durur.
 */
export function PayrollActionBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="sticky bottom-0 z-30 -mx-1 mt-auto bg-gradient-to-t from-background from-60% to-transparent px-1 pt-4 md:-bottom-10 md:-mb-10 md:pb-3">
      <div
        className={cn(
          "flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-border bg-card px-4 py-2.5 shadow-lg",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** Bordro sayfasının gövdesi: başlık üstte, işlem çubuğu altta */
export function PayrollPage({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex min-h-full flex-1 flex-col gap-3", className)}>{children}</div>;
}

/* ------------------------------------------------------------------------ */
/* Küçük ortak parçalar                                                       */
/* ------------------------------------------------------------------------ */

export function errorText(error: unknown, fallback = "İşlem yapılamadı.") {
  if (error instanceof ApiError) return error.fieldErrors[0]?.message ?? error.message;
  return error instanceof Error ? error.message : fallback;
}

export function Notice({ tone, children }: { tone: "error" | "info" | "success"; children: ReactNode }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-xl px-3 py-2 text-sm",
        tone === "error" && "bg-rose-500/10 text-rose-700 dark:text-rose-300",
        tone === "info" && "bg-amber-500/10 text-amber-800 dark:text-amber-200",
        tone === "success" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      )}
    >
      {children}
    </div>
  );
}

export function TableCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-2xl border border-border bg-card", className)}>
      <div className="max-h-[70vh] overflow-auto">{children}</div>
    </div>
  );
}

export function HeadCell({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th
      scope="col"
      className={cn(
        "sticky top-0 z-10 whitespace-nowrap bg-card px-3 py-2.5 text-left text-xs font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Cell({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cn("whitespace-nowrap px-3 py-2 align-middle", className)}>{children}</td>;
}

export const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30";

export function FormField({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}
