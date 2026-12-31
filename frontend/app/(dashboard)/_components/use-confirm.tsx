"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";

import { ConfirmDialog } from "./confirm-dialog";

export type ConfirmOptions = {
  title: string;
  /** Başlığın altındaki açıklama */
  body?: ReactNode;
  /** Onay düğmesi; varsayılan "Tamam" */
  confirmLabel?: string;
  /** Vazgeç düğmesi; varsayılan "Vazgeç" */
  cancelLabel?: string;
  /** "danger": silme gibi geri alınamaz işlemler (kırmızı); varsayılan "default" */
  tone?: "danger" | "default";
};

/**
 * window.confirm yerine Kokpit onay penceresi, await ile:
 *
 *   const [confirmDialog, ask] = useConfirm();
 *   if (!(await ask({ title: "Silinsin mi?", tone: "danger", confirmLabel: "Sil" }))) return;
 *   ...
 *   return <>{...}{confirmDialog}</>;
 *
 * Pencere Esc ya da Vazgeç ile kapanırsa false döner. Bilgi vermek için (window.alert yerine)
 * cancelLabel aynı metinle verilip sonuç yok sayılabilir.
 */
export function useConfirm() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const ask = useCallback((next: ConfirmOptions) => {
    // Açık bir soru varken yenisi gelirse eskisi "vazgeç" sayılır
    resolver.current?.(false);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setOptions(next);
    });
  }, []);

  const finish = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOptions(null);
  };

  const dialog = (
    <ConfirmDialog
      open={options !== null}
      title={options?.title ?? ""}
      confirmLabel={options?.confirmLabel ?? "Tamam"}
      cancelLabel={options?.cancelLabel}
      tone={options?.tone ?? "default"}
      onCancel={() => finish(false)}
      onConfirm={() => finish(true)}
    >
      {options?.body ? <p>{options.body}</p> : null}
    </ConfirmDialog>
  );

  return [dialog, ask] as const;
}
