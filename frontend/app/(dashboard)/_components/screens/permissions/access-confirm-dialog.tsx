"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, Minus, Plus, Search, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { PERMISSION_CATALOG } from "../../../_lib/permission-catalog";
import type { Permission } from "../../../_lib/permissions";

export type AffectedPerson = {
  id: number;
  name: string;
  /** Rol kişiye yalnız ekibinden geliyorsa ekibin adı */
  team?: string;
};

/** Bir kişide / rolde değişecek izinler */
export type AccessChange = {
  id: number;
  name: string;
  /** Adın yanında: kişinin rolleri */
  detail?: string;
  added: Permission[];
  removed: Permission[];
  /** Rol değişikliğinden etkilenecek kişiler (ada göre sıralı) */
  people?: AffectedPerson[];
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
                {change.people && <AffectedPeople role={change.name} people={change.people} />}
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

/** Bu kadar kişiye kadar arama kutusu gerekmez */
const SEARCH_FROM = 10;

/**
 * "78 kişi etkilenecek: Alişen, Aslı, Aytuğ ve 75 kişi daha". Basınca isimlerin
 * tamamı açılır. Kalabalık rollerde (yüzlerce kişi) pencere uzamasın diye liste
 * kendi içinde kayar ve aranabilir.
 */
function AffectedPeople({ role, people }: { role: string; people: AffectedPerson[] }) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");

  if (people.length === 0) {
    return <p className="text-xs text-subtle">Bu rolde kimse yok; şu an kimse etkilenmez.</p>;
  }

  const normalize = (text: string) => text.toLocaleLowerCase("tr-TR").trim();
  const found = people.filter((person) => normalize(person.name).includes(normalize(query)));
  const preview = people.slice(0, 3).map((person) => person.name).join(", ");
  const rest = people.length - 3;

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((value) => !value)}
        className="-mx-1.5 flex min-h-9 items-start gap-1.5 rounded-md px-1.5 py-1 text-left text-xs transition-colors hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:min-h-0"
      >
        <ChevronRight
          className={cn(
            "mt-0.5 size-3.5 shrink-0 text-chart-4 transition-transform",
            isOpen && "rotate-90",
          )}
          aria-hidden
        />
        <span className="min-w-0">
          <span className="font-medium text-chart-4">{people.length} kişi etkilenecek</span>
          {!isOpen && (
            <span className="text-muted-foreground">
              : {preview}
              {rest > 0 && ` ve ${rest} kişi daha`}
            </span>
          )}
        </span>
      </button>

      {isOpen && (
        <div className="overflow-hidden rounded-lg border border-border">
          {people.length > SEARCH_FROM && (
            <label className="flex h-10 items-center gap-2 border-b border-border bg-popover px-2.5 md:h-8">
              <Search className="size-3.5 shrink-0 text-subtle" aria-hidden />
              <span className="sr-only">{role} rolündeki kişilerde ara</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Kişi ara"
                className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-subtle md:text-xs"
              />
            </label>
          )}
          <ul
            tabIndex={0}
            aria-label={`${role} rolündeki kişiler`}
            className="grid max-h-40 gap-x-4 overflow-y-auto overscroll-contain px-2.5 py-1.5 sm:grid-cols-2"
          >
            {found.map((person) => (
              <li key={person.id} className="truncate py-0.5 text-xs" title={person.name}>
                {person.name}
                {person.team && <span className="ml-1 text-subtle">· {person.team} ekibinden</span>}
              </li>
            ))}
            {found.length === 0 && (
              <li className="py-0.5 text-xs text-muted-foreground">Bu isimde kişi yok.</li>
            )}
          </ul>
        </div>
      )}
    </div>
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
