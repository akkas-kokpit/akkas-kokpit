"use client";

import { useEffect, useRef } from "react";
import { Minus, Plus, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { PERMISSION_CATALOG } from "../../../_lib/permission-catalog";
import type { Permission } from "../../../_lib/permissions";

/** Bir kişide / rolde değişecek izinler */
export type AccessChange = {
  id: number;
  name: string;
  /** Adın yanında: kişinin rolü ya da rolün kişi sayısı */
  detail?: string;
  added: Permission[];
  removed: Permission[];
  /** Kişiye verilecek / kişiden alınacak rollerin adları */
  addedRoles?: string[];
  removedRoles?: string[];
  /** Admin rolü veriliyor: ayrıca uyarılır */
  becomesAdmin?: boolean;
  /** Bu değişiklikten sonra hiç rolü kalmıyor */
  leftWithoutRole?: boolean;
};

/**
 * Yetki matrisinde kaydetmeden önce sorulan onay: kime hangi izin verilecek,
 * kimden hangisi kapatılacak tek tek yazar. Onaylanmadan hiçbir şey kaydedilmez.
 */
export function AccessConfirmDialog({
  open,
  kind,
  changes,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  kind: "people" | "roles";
  changes: AccessChange[];
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const who = kind === "people" ? "kişi" : "rol";
  const added = changes.reduce((sum, change) => sum + change.added.length, 0);
  const removed = changes.reduce((sum, change) => sum + change.removed.length, 0);
  const addedRoles = changes.reduce((sum, c) => sum + (c.addedRoles?.length ?? 0), 0);
  const removedRoles = changes.reduce((sum, c) => sum + (c.removedRoles?.length ?? 0), 0);
  const summary = [
    addedRoles > 0 && `${addedRoles} rol verilecek`,
    removedRoles > 0 && `${removedRoles} rol alınacak`,
    added > 0 && `${added} izin verilecek`,
    removed > 0 && `${removed} izin kapatılacak`,
  ]
    .filter(Boolean)
    .join(", ");
  // Bu izni alan başkalarının yetkisini de değiştirebilir: ayrıca uyarılır
  const givesManage = changes.some((change) => change.added.includes("permissions:manage"));

  const newAdmins = changes.filter((change) => change.becomesAdmin).map((change) => change.name);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="access-confirm-title"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
      className="m-auto w-[min(520px,calc(100vw-32px))] rounded-xl border border-border bg-popover p-0 text-foreground shadow-xl backdrop:bg-black/40"
    >
      {open && (
        <div className="flex max-h-[min(640px,calc(100dvh-48px))] flex-col">
          <div className="flex flex-col gap-1 border-b border-border px-5 py-4">
            <h2 id="access-confirm-title" className="text-base font-semibold">
              Bu yetki değişikliklerini onaylıyor musun?
            </h2>
            <p className="text-sm text-muted-foreground">
              {changes.length} {who}: {summary}.
            </p>
          </div>

          <ul className="flex min-h-0 flex-1 flex-col divide-y divide-border overflow-y-auto px-5">
            {changes.map((change) => (
              <li key={change.id} className="flex flex-col gap-1.5 py-3">
                <p className="text-sm font-semibold">
                  {change.name}
                  {change.detail && (
                    <span className="ml-1.5 text-xs font-normal text-subtle">{change.detail}</span>
                  )}
                </p>
                <ChangeLines
                  title="Verilecek rol"
                  items={(change.addedRoles ?? []).map((name) => ({ label: name }))}
                />
                <ChangeLines
                  title="Alınacak rol"
                  items={(change.removedRoles ?? []).map((name) => ({ label: name }))}
                  removed
                />
                <ChangeLines title="Verilecek" items={change.added.map(permissionLine)} />
                <ChangeLines title="Kapatılacak" items={change.removed.map(permissionLine)} removed />
                {change.leftWithoutRole && (
                  <p className="text-xs text-warning">
                    Hiç rolü kalmıyor: yalnız herkese açık sayfaları ve kişiye özel izinlerini görür.
                  </p>
                )}
              </li>
            ))}
          </ul>

          {newAdmins.length > 0 && (
            <DialogWarning>
              {newAdmins.join(", ")} Admin oluyor: Admin rolündeki bütün izinleri alır ve başkalarının
              yetkilerini değiştirebilir.
            </DialogWarning>
          )}
          {givesManage && (
            <DialogWarning>
              “{PERMISSION_CATALOG["permissions:manage"].label}” iznini alan, başkalarının
              yetkilerini de değiştirebilir.
            </DialogWarning>
          )}

          <div className="flex justify-end gap-2.5 border-t border-border px-5 py-3">
            <Button variant="outline" className="h-10 md:h-9" onClick={onCancel} autoFocus>
              Vazgeç
            </Button>
            <Button className="h-10 md:h-9" onClick={onConfirm}>
              Onayla ve kaydet
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}

function DialogWarning({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 border-t border-warning-border bg-warning-muted px-5 py-2.5 text-xs leading-relaxed text-warning">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

function permissionLine(permission: Permission): { label: string; group: string } {
  const { label, group } = PERMISSION_CATALOG[permission];
  return { label, group };
}

function ChangeLines({
  title,
  items,
  removed = false,
}: {
  title: string;
  items: { label: string; group?: string }[];
  removed?: boolean;
}) {
  if (items.length === 0) return null;
  const Icon = removed ? Minus : Plus;

  return (
    <div className="flex flex-col gap-0.5">
      <span
        className={cn(
          "text-xs font-medium",
          removed ? "text-destructive" : "text-emerald-700 dark:text-emerald-400",
        )}
      >
        {title}
      </span>
      <ul className="flex flex-col gap-0.5">
        {items.map((item) => (
          <li key={item.label} className="flex items-start gap-1.5 text-sm">
            <Icon
              className={cn(
                "mt-[3px] size-3.5 shrink-0",
                removed ? "text-destructive" : "text-emerald-600 dark:text-emerald-400",
              )}
              aria-hidden
            />
            <span className="min-w-0">
              {item.label}
              {item.group && <span className="ml-1.5 text-xs text-subtle">{item.group}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
