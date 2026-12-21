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
  className?: string;
};

/**
 * Sayfa başlığı.
 *
 * Telefonda: çerçevesiz, tek satır; başlık solda, düğmeler sağda; açıklama gizli.
 * `sm` (640px) ve üstünde: beyaz kutu içinde başlık ve açıklama, eskisi gibi.
 */
export function PageHeader({ title, description, actions, children, back, className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        "flex flex-col gap-3 sm:rounded-2xl sm:border sm:border-border sm:bg-card sm:px-6 sm:py-4",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        {back && <div className="shrink-0 self-start sm:pt-0.5">{back}</div>}
        <div className="mr-auto flex min-w-0 flex-col gap-0.5">
          <h1 className="truncate text-lg font-semibold tracking-tight sm:text-2xl">{title}</h1>
          {description && (
            <p className="hidden text-sm text-muted-foreground sm:block">{description}</p>
          )}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}
