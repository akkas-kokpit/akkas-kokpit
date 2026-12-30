import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type PageHeaderProps = {
  title: ReactNode;
  /** Sayfanın kısa açıklaması. Telefonda yer kaplamasın diye gizlenir. */
  description?: ReactNode;
  /** Sağdaki düğmeler (Excel'e aktar, İzin talep et…). */
  actions?: ReactNode;
  /** Başlığın altına eklenecek içerik (ör. sekmeler). */
  children?: ReactNode;
  /** Başlığın solundaki geri düğmesi (ör. üst sayfaya dönüş). */
  back?: ReactNode;
  /** Tek ekran sayfalarında: bilgisayarda kutusuz, açıklama başlığın yanında */
  compact?: boolean;
  className?: string;
};

/**
 * Sayfa başlığı.
 *
 * Telefonda: çerçevesiz, tek satır; başlık solda, düğmeler sağda; açıklama gizli.
 * `sm` (640px) ve üstünde: beyaz kutu içinde başlık ve açıklama, eskisi gibi.
 */
export function PageHeader({ title, description, actions, children, back, compact = false, className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        "flex flex-col gap-3 sm:rounded-2xl sm:border sm:border-border sm:bg-card sm:px-6 sm:py-4",
        compact && "lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        {back && <div className="shrink-0 self-start sm:pt-0.5">{back}</div>}
        <div
          className={cn(
            "mr-auto flex min-w-0 flex-col gap-0.5",
            compact && "lg:flex-row lg:items-baseline lg:gap-2",
          )}
        >
          <h1
            className={cn(
              "truncate text-lg font-semibold tracking-tight",
              compact ? "shrink-0 md:text-[18px]" : "sm:text-2xl",
            )}
          >
            {title}
          </h1>
          {description && (
            <p className={cn("hidden text-sm text-muted-foreground sm:block", compact && "lg:truncate")}>{description}</p>
          )}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}
