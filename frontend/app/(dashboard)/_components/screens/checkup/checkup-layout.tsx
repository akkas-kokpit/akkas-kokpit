import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Building2,
  CircleAlert,
  CircleCheck,
  FileDown,
  FileText,
  ChevronLeft,
  ChevronRight,
  Trash2,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import type { CheckupData } from "@/lib/checkups";
import type { CheckupReportBadge } from "@/lib/checkup-reports";
import { CHECKUP_SECTIONS, getSectionProgress } from "@/lib/checkup-completion";
import { cn } from "@/lib/utils";

import type { Completion } from "./checkup-defaults";
import { REPORT_STATUS } from "./checkup-report-panel";

// ===============================================================
// Üst başlık + doluluk çubuğu
// ===============================================================

export function CheckupHeader({
  title,
  subtitle = "Firma Bilgi Formu",
  completion,
  onBack,
}: {
  title: string;
  subtitle?: string;
  completion: Completion;
  onBack?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1.5">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Firma listesi
          </button>
        )}
        <h1 className="text-[22px] font-semibold tracking-tight sm:text-[26px]">{title}</h1>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </div>

      <div className="flex w-full flex-col gap-2 sm:max-w-[320px]">
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="font-medium">Form doluluğu</span>
          <span className="tabular-nums text-muted-foreground">
            {completion.answered}/{completion.total} soru · %{completion.percent}
          </span>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-secondary"
          role="progressbar"
          aria-valuenow={completion.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Form doluluğu"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-300"
            style={{ width: `${completion.percent}%` }}
          />
        </div>
      </div>
    </div>
  );
}

// ===============================================================
// Sekmeler: Firma bilgileri / Analiz raporu
// ===============================================================

export type CheckupTab = "form" | "rapor";

export function CheckupTabs({
  tab,
  reportStatus,
  onChange,
}: {
  tab: CheckupTab;
  /** Rapor durumu (yüklenene kadar null) */
  reportStatus: CheckupReportBadge | null;
  onChange: (tab: CheckupTab) => void;
}) {
  const items = [
    { id: "form" as const, label: "Firma bilgileri", icon: Building2, panel: "sekme-form" },
    { id: "rapor" as const, label: "Analiz raporu", icon: FileText, panel: "sekme-rapor" },
  ];

  return (
    <div role="tablist" aria-label="Firma sayfası" className="flex gap-1 border-b border-border">
      {items.map((item) => {
        const isActive = tab === item.id;
        const Icon = item.icon;
        const badge =
          item.id === "rapor" && reportStatus ? REPORT_STATUS[reportStatus] : null;

        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls={item.panel}
            onClick={() => onChange(item.id)}
            className={cn(
              "-mb-px flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors sm:px-4",
              isActive
                ? "border-primary font-semibold text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {item.label}
            {badge && (
              <span
                className={cn(
                  "hidden rounded-full px-2 py-0.5 text-[11px] font-medium sm:inline",
                  badge.className,
                )}
              >
                {badge.label}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ===============================================================
// Bölüm menüsü (bilgisayarda solda, telefonda alt çubukta)
// ===============================================================

/**
 * Bölüme kaydırır. `offset` verilirse (telefonda sabit şerit için) bölüm başlığı
 * şeridin altında kalmasın diye o kadar boşluk bırakılır.
 */
function scrollToSection(id: string, offset?: number) {
  const element = document.getElementById(id);
  if (!element) return;
  if (offset !== undefined) element.style.scrollMarginTop = `${offset}px`;
  element.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** Bölüm listesi: hem sol menüde hem telefondaki açılır listede kullanılır */
function SectionLinks({
  values,
  activeSection,
  onNavigate,
}: {
  values: CheckupData;
  activeSection: string;
  onNavigate?: () => void;
}) {
  return (
    <>
      {CHECKUP_SECTIONS.map((section) => {
        const isQuality = section.id === "bolum-kalite";
        const progress = getSectionProgress(values, section.fields);
        const isComplete = !isQuality && progress.answered === progress.total;
        const isActive = activeSection === section.id;

        return (
          <button
            key={section.id}
            type="button"
            onClick={() => {
              scrollToSection(section.id);
              onNavigate?.();
            }}
            aria-current={isActive ? "true" : undefined}
            className={cn(
              "flex min-h-9 shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-[13px] transition-colors",
              isActive
                ? "bg-accent font-medium text-accent-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            <span>{section.title}</span>
            {isComplete ? (
              <CircleCheck className="size-4 shrink-0 text-primary" aria-label="Tamamlandı" />
            ) : (
              <span className="shrink-0 text-xs tabular-nums text-subtle">
                {isQuality
                  ? `${values.qualityCertificates.length} belge`
                  : `${progress.answered}/${progress.total}`}
              </span>
            )}
          </button>
        );
      })}
    </>
  );
}

const SIDEBAR_STORAGE_KEY = "checkup-sidebar-collapsed";

/** Bölüm menüsünün açık/kapalı durumu. Tercih tarayıcıda hatırlanır. */
export function useSidebarCollapsed() {
  const [isCollapsed, setIsCollapsed] = useState(false);

  // Kayıtlı tercihi sayfa açıldıktan sonra oku (sunucu ile ilk görüntü aynı olsun)
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsCollapsed(window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1");
    } catch {
      // Tarayıcı depolaması kapalıysa varsayılan: açık
    }
  }, []);

  function toggle() {
    setIsCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Tercih kaydedilemezse sadece bu sayfada geçerli olur
      }
      return next;
    });
  }

  return [isCollapsed, toggle] as const;
}

/** Ana menüdeki gibi kenarda duran yuvarlak aç/kapat düğmesi */
export function PanelEdgeToggle({
  isOpen,
  onClick,
  openLabel,
  closeLabel,
  className,
}: {
  isOpen: boolean;
  onClick: () => void;
  openLabel: string;
  closeLabel: string;
  className?: string;
}) {
  const label = isOpen ? closeLabel : openLabel;
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-expanded={isOpen}
      className={cn(
        "z-20 flex size-[30px] items-center justify-center rounded-full border border-primary bg-background text-ring shadow-md transition-all duration-200",
        "hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        className,
      )}
    >
      {isOpen ? <ChevronLeft className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
    </button>
  );
}

/** Menü kapalıyken solda kalan ince şerit; ortasında menüyü açan düğme */
function CollapsedSidebar({ onToggle }: { onToggle: () => void }) {
  return (
    <div className="sticky top-[40vh] hidden w-4 shrink-0 lg:block">
      <PanelEdgeToggle
        isOpen={false}
        onClick={onToggle}
        openLabel="Bölüm menüsünü göster"
        closeLabel="Bölüm menüsünü gizle"
        className="-ml-[15px]"
      />
    </div>
  );
}

/** Sayfayı kaydıran kutu (yoksa null = pencerenin kendisi) */
function findScrollParent(element: HTMLElement): HTMLElement | null {
  let parent = element.parentElement;
  while (parent && parent !== document.body) {
    const { overflowY } = window.getComputedStyle(parent);
    if (overflowY === "auto" || overflowY === "scroll") return parent;
    parent = parent.parentElement;
  }
  return null;
}

/** Formdaki küçültme (zoom) oranı: üst öğelerdeki tüm zoom değerlerinin çarpımı */
function zoomOf(element: HTMLElement): number {
  let zoom = 1;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const value = parseFloat(window.getComputedStyle(node).zoom);
    if (Number.isFinite(value) && value > 0) zoom *= value;
  }
  return zoom;
}

/**
 * Soldaki bölüm menüsünün ekranda nerede duracağını ve en fazla ne kadar
 * uzayacağını, sayfanın gerçek düzenine göre hesaplar: üst menü, kaydırma
 * kutusu, alttaki Kaydet çubuğu ve formdaki küçültme hesaba katılır.
 * Böylece menü aşağı inince kesilmez ve Kaydet çubuğunun arkasına girmez.
 */
function useStickyPanel() {
  const ref = useRef<HTMLElement>(null);
  const [layout, setLayout] = useState<{ top: number; maxHeight: number } | null>(
    null,
  );

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const scroller = findScrollParent(element);
    const GAP = 16; // menünün üstünde ve altında bırakılan boşluk (ekran pikseli)

    function measure() {
      const element = ref.current;
      if (!element) return;
      const zoom = zoomOf(element);

      // Görünen alanın üstü ve altı (ekran pikseli)
      let viewTop = scroller ? scroller.getBoundingClientRect().top : 0;
      const viewBottom = scroller
        ? scroller.getBoundingClientRect().bottom
        : window.innerHeight;

      // Sayfa pencereyle kayıyorsa ve üst menü sabitse onun altından başla
      if (!scroller) {
        const header = document.querySelector("header");
        const position = header ? window.getComputedStyle(header).position : "";
        if (header && (position === "sticky" || position === "fixed")) {
          viewTop = Math.max(viewTop, header.getBoundingClientRect().bottom);
        }
      }

      // Yapışkan öğeler kaydırma kutusunun iç boşluklarını (padding) hesaba katar
      const scrollerStyle = scroller ? window.getComputedStyle(scroller) : null;
      const paddingTop = scrollerStyle ? parseFloat(scrollerStyle.paddingTop) || 0 : 0;
      const paddingBottom = scrollerStyle
        ? parseFloat(scrollerStyle.paddingBottom) || 0
        : 0;

      const footer = document.querySelector("[data-checkup-footer]");
      const footerHeight = footer ? footer.getBoundingClientRect().height : 0;

      // CSS değerleri küçültmeden önceki ölçüyle yazılır (zoom'a böl)
      const top = (Math.max(0, viewTop - (scroller ? scroller.getBoundingClientRect().top : 0)) + GAP) / zoom;
      const maxHeight =
        (viewBottom - viewTop - paddingTop - paddingBottom - footerHeight - GAP * 2) /
        zoom;

      setLayout({ top: Math.round(top), maxHeight: Math.max(160, Math.floor(maxHeight)) });
    }

    measure();
    window.addEventListener("resize", measure);
    const observer =
      scroller && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    if (scroller) observer?.observe(scroller);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, []);

  return [ref, layout] as const;
}

/** Bilgisayarda soldaki bölüm menüsü. Kapalıyken hiç yer kaplamaz. */
export function CheckupSidebar({
  values,
  percent,
  isDirty,
  activeSection,
  isCollapsed,
  onToggle,
}: {
  values: CheckupData;
  percent: number;
  isDirty: boolean;
  activeSection: string;
  isCollapsed: boolean;
  onToggle: () => void;
}) {
  if (isCollapsed) return <CollapsedSidebar onToggle={onToggle} />;
  return (
    <SidebarPanel
      values={values}
      percent={percent}
      isDirty={isDirty}
      activeSection={activeSection}
      onToggle={onToggle}
    />
  );
}

function SidebarPanel({
  values,
  percent,
  isDirty,
  activeSection,
  onToggle,
}: {
  values: CheckupData;
  percent: number;
  isDirty: boolean;
  activeSection: string;
  onToggle: () => void;
}) {
  const [ref, layout] = useStickyPanel();

  return (
    <nav
      ref={ref}
      aria-label="Form bölümleri"
      // Yeri ve yüksekliği useStickyPanel hesaplar; ölçülene kadar güvenli varsayılan
      style={
        layout
          ? { top: layout.top, maxHeight: layout.maxHeight }
          : { top: 16, maxHeight: "70vh" }
      }
      className="sticky hidden w-[230px] shrink-0 flex-col gap-1 rounded-xl border border-border bg-card p-2 lg:flex"
    >
      {/* Kapatma düğmesi: ana menüdeki gibi sağ kenarın ortasında */}
      <PanelEdgeToggle
        isOpen
        onClick={onToggle}
        openLabel="Bölüm menüsünü göster"
        closeLabel="Bölüm menüsünü gizle"
        className="absolute top-1/2 -right-[15px] -translate-y-1/2"
      />

      <div className="flex shrink-0 items-center gap-2 px-3 pt-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-subtle">
          Bölümler
        </span>
      </div>

      <div className="mb-1 flex shrink-0 flex-col gap-2 border-b border-border px-3 pb-3 pt-1">
        <span className="truncate text-sm font-semibold" title={values.companyName || undefined}>
          {values.companyName.trim() || "Yeni firma"}
        </span>
        <div className="flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary" aria-hidden>
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300"
              style={{ width: `${percent}%` }}
            />
          </div>
          <span className="text-xs tabular-nums text-muted-foreground">%{percent}</span>
        </div>
        {isDirty && (
          <span className="text-xs text-muted-foreground">Kaydedilmemiş değişiklikler var</span>
        )}
      </div>

      {/* Ekrana sığmazsa sadece bölüm listesi kayar; üstteki başlık hep görünür */}
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        <SectionLinks values={values} activeSection={activeSection} />
      </div>
    </nav>
  );
}

/**
 * Telefonda / dar ekranda formun üstünde sabit duran, yana kaydırılabilen bölüm şeridi.
 * Bulunulan bölüm vurgulanır ve şerit kendiliğinden o bölüme kayar.
 */
export function CheckupMobileSections({
  values,
  activeSection,
}: {
  values: CheckupData;
  activeSection: string;
}) {
  const navRef = useRef<HTMLElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [stickyTop, setStickyTop] = useState(0);

  // Uygulamanın üst menüsü ekrana sabitse şerit onun hemen altına yapışsın
  useEffect(() => {
    function measure() {
      const header = document.querySelector("header");
      if (!header) return setStickyTop(0);
      const position = window.getComputedStyle(header).position;
      setStickyTop(
        position === "sticky" || position === "fixed"
          ? Math.round(header.getBoundingClientRect().height)
          : 0,
      );
    }
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  // Aktif bölüm değişince şeridi o bölüme kaydır (sayfanın kendisini kaydırmadan)
  useEffect(() => {
    const strip = stripRef.current;
    const active = strip?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!strip || !active) return;
    const left = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2;
    strip.scrollTo({ left, behavior: "smooth" });
  }, [activeSection]);

  return (
    <nav
      ref={navRef}
      aria-label="Form bölümleri"
      style={{ top: stickyTop }}
      className="sticky z-20 -mx-4 border-b border-border bg-background/95 px-4 py-2 backdrop-blur lg:hidden"
    >
      <div
        ref={stripRef}
        className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {CHECKUP_SECTIONS.map((section) => {
          const isQuality = section.id === "bolum-kalite";
          const progress = getSectionProgress(values, section.fields);
          const isComplete = !isQuality && progress.answered === progress.total;
          const isActive = activeSection === section.id;

          return (
            <button
              key={section.id}
              type="button"
              onClick={() =>
                scrollToSection(
                  section.id,
                  stickyTop + (navRef.current?.offsetHeight ?? 0) + 8,
                )
              }
              aria-current={isActive ? "true" : undefined}
              className={cn(
                "flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] transition-colors",
                isActive
                  ? "border-ring bg-accent font-medium text-accent-foreground"
                  : "border-border bg-card text-muted-foreground",
              )}
            >
              {section.title}
              {isComplete ? (
                <CircleCheck className="size-3.5 text-primary" aria-label="Tamamlandı" />
              ) : (
                <span className="text-[11px] tabular-nums text-subtle">
                  {isQuality
                    ? values.qualityCertificates.length
                    : `${progress.answered}/${progress.total}`}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

// ===============================================================
// Alt bar (sil / durum / kaydet)
// ===============================================================

export function CheckupFooter({
  submitLabel = "Kaydet",
  showDelete,
  isDeleting,
  isSaving,
  isDirty,
  savedAt,
  isExportingPdf,
  sectionsMenu,
  onDelete,
  onDownloadPdf,
  onBack,
}: {
  submitLabel?: string;
  showDelete: boolean;
  isDeleting: boolean;
  isSaving: boolean;
  isDirty: boolean;
  savedAt: Date | null;
  isExportingPdf: boolean;
  /** Telefonda bölüm menüsü (bilgisayarda gizli) */
  sectionsMenu?: ReactNode;
  onDelete: () => void;
  onDownloadPdf: () => void;
  onBack?: () => void;
}) {
  return (
    <div
      data-checkup-footer
      className="sticky bottom-0 z-30 -mx-1 mt-auto bg-gradient-to-t from-background from-60% to-transparent px-1 pt-4 md:-bottom-10 md:-mb-10 md:pb-3 lg:-bottom-[50px] lg:-mb-[50px]"
    ><div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-border bg-card px-4 py-2.5 shadow-lg sm:gap-3">
      {sectionsMenu}

      {showDelete && (
        <Button
          type="button"
          variant="outline"
          onClick={onDelete}
          disabled={isDeleting || isSaving}
          aria-label="Firmayı sil"
          title="Firmayı sil"
          className="h-10 gap-2 border-red-200 dark:border-red-800 px-3 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-700 dark:hover:text-red-300"
        >
          <Trash2 className="size-4" aria-hidden />
          <span className="hidden sm:inline">
            {isDeleting ? "Siliniyor..." : "Firmayı sil"}
          </span>
        </Button>
      )}

      {/* Telefonda yer kaplamasın; kaydedilmemiş değişiklik Kaydet düğmesindeki noktayla gösterilir */}
      <div
        role="status"
        aria-live="polite"
        className="hidden items-center gap-2 whitespace-nowrap text-sm sm:flex"
      >
        {isSaving ? (
          <span className="text-muted-foreground">Kaydediliyor...</span>
        ) : isDirty ? (
          <span className="flex items-center gap-2 text-muted-foreground">
            <span className="size-2 rounded-full bg-amber-500" aria-hidden />
            Kaydedilmemiş değişiklikler var
          </span>
        ) : savedAt ? (
          <span className="flex items-center gap-1.5 font-medium text-green-700 dark:text-green-300">
            <CircleCheck className="size-4" aria-hidden />
            Kaydedildi ·{" "}
            {savedAt.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}
          </span>
        ) : null}
      </div>

      <Button
        type="button"
        variant="outline"
        onClick={onDownloadPdf}
        disabled={isExportingPdf}
        aria-label="Form çıktısını PDF olarak indir"
        title="Formda girilen bilgileri PDF olarak indir (rapor değil)"
        className="h-10 gap-2 px-3"
      >
        <FileDown className="size-4" aria-hidden />
        {/* Telefonda kısa "Form", bilgisayarda "Form çıktısı" (listedeki adla aynı) */}
        <span className="sm:hidden">{isExportingPdf ? "..." : "Form"}</span>
        <span className="hidden sm:inline">
          {isExportingPdf ? "Hazırlanıyor..." : "Form çıktısı"}
        </span>
      </Button>
      {/* Telefonda kısa "Liste", bilgisayarda "Listeye dön" */}
      {onBack && (
        <Button
          type="button"
          variant="outline"
          onClick={onBack}
          aria-label="Listeye dön"
          title="Listeye dön"
          className="h-10 gap-2 px-3"
        >
          <ArrowLeft className="size-4 sm:hidden" aria-hidden />
          <span className="sm:hidden">Liste</span>
          <span className="hidden sm:inline">Listeye dön</span>
        </Button>
      )}
      <Button
        type="submit"
        disabled={isSaving}
        className="h-10 min-w-0 flex-1 gap-2 sm:flex-none sm:min-w-[120px]"
      >
        {isDirty && !isSaving && (
          <span
            className="size-2 rounded-full bg-amber-500 sm:hidden"
            aria-label="Kaydedilmemiş değişiklikler var"
          />
        )}
        {isSaving ? "Kaydediliyor..." : submitLabel}
      </Button>
            </div>
    </div>
  );
}

// ===============================================================
// Uyarı kutusu ve bildirim
// ===============================================================

export function FormAlert({ message, onClose }: { message: string; onClose: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="flex-1">{message}</span>
      <button type="button" onClick={onClose} aria-label="Uyarıyı kapat">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}

/** Sağ üstte çıkan, birkaç saniye sonra kendiliğinden kapanan bildirim */
export function SaveToast({
  message,
  onClose,
  duration = 4000,
}: {
  message: string;
  onClose: () => void;
  duration?: number;
}) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const timer = window.setTimeout(() => onCloseRef.current(), duration);
    return () => window.clearTimeout(timer);
  }, [message, duration]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-4 top-20 z-50 flex max-w-[calc(100%-32px)] items-start gap-3 sm:right-6 sm:top-24 sm:max-w-[calc(100%-48px)] rounded-xl border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/40 px-4 py-3 text-sm text-green-800 dark:text-green-300 shadow-lg"
    >
      <CircleCheck className="mt-0.5 size-5 shrink-0 text-green-600 dark:text-green-400" aria-hidden />
      <span className="flex-1 font-medium">{message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Bildirimi kapat"
        className="text-green-700 dark:text-green-300 hover:text-green-900 dark:hover:text-green-300"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}