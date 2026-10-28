"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  IdCard,
  KeyRound,
  Loader2,
  Pencil,
  Search,
  UserPlus,
  X,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  fetchUsers,
  fullName,
  resetUserPassword,
  ROLE_LABELS,
  updateUser,
  type Person,
} from "@/lib/users";

import { hasPermission } from "../../_lib/permissions";
import { PersonFormPanel } from "./people/person-form-panel";

type StatusFilter = "active" | "inactive" | "all";
type Panel = { mode: "create" } | { mode: "edit"; personId: number } | null;
type Toast = {
  id: number;
  kind: "success" | "error" | "confirm";
  title: string;
  description?: string;
  actionLabel?: string;
  danger?: boolean;
  onAction?: () => void;
};
type ToastInput = Omit<Toast, "id">;

const PAGE_SIZE = 10;
const TOAST_DURATION = 4000;

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Tümü" },
  { value: "active", label: "Aktif" },
  { value: "inactive", label: "Pasif" },
];

function toSearchText(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

function initials(person: Person) {
  return fullName(person)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toLocaleUpperCase("tr-TR"))
    .join("");
}

function getPageItems(current: number, total: number): (number | "gap")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);

  const items: (number | "gap")[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  if (start > 2) items.push("gap");
  for (let i = start; i <= end; i++) items.push(i);
  if (end < total - 1) items.push("gap");
  items.push(total);

  return items;
}

export function PeopleScreen() {
  const user = useSessionUser();
  const router = useRouter();
  const pathname = usePathname();
  const profileHref = (id: number) => `${pathname.replace(/\/$/, "")}/${id}`;
  const canManage = hasPermission(user, "people:manage");

  const [people, setPeople] = useState<Person[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [panel, setPanel] = useState<Panel>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const [busy, setBusy] = useState<{
    id: number;
    action: "toggle" | "reset";
  } | null>(null);

  const load = useCallback(async () => {
    try {
      setPeople(await fetchUsers());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Kişiler yüklenemedi.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const activeCount = people.filter((p) => p.isActive).length;

  const filtered = useMemo(() => {
    const query = toSearchText(search);

    return people.filter((person) => {
      if (filter === "active" && !person.isActive) return false;
      if (filter === "inactive" && person.isActive) return false;
      if (!query) return true;

      return [fullName(person), person.email, person.phone ?? ""].some((text) =>
        toSearchText(text).includes(query),
      );
    });
  }, [people, search, filter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(pageStart, pageStart + PAGE_SIZE);

  const selected =
    panel?.mode === "edit"
      ? people.find((p) => p.id === panel.personId)
      : undefined;

  const columnCount = 5;

  function dismissToast(id: number) {
    setToasts((list) => list.filter((t) => t.id !== id));
  }

  function showToast(input: ToastInput) {
    const id = ++toastId.current;
    setToasts((list) => [
      // Aynı anda tek onay toast'ı olsun
      ...list.filter(
        (t) => !(input.kind === "confirm" && t.kind === "confirm"),
      ),
      { ...input, id },
    ]);
    if (input.kind !== "confirm") {
      setTimeout(() => dismissToast(id), TOAST_DURATION);
    }
  }

  async function handleDone(message: string) {
    showToast({ kind: "success", title: message });
    setPanel(null);
    await load();
  }

  function openPanel(next: Panel) {
    setPanel(next);
  }

  function handleToggleActive(person: Person) {
    if (person.isActive) {
      showToast({
        kind: "confirm",
        title: `${fullName(person)} pasife alınsın mı?`,
        description: "Sisteme giriş yapamayacak ve açık oturumları kapanacak.",
        actionLabel: "Pasife al",
        danger: true,
        onAction: () => void applyActive(person, false),
      });
      return;
    }

    void applyActive(person, true);
  }

  async function applyActive(person: Person, next: boolean) {
    setBusy({ id: person.id, action: "toggle" });
    // İyimser güncelleme
    setPeople((list) =>
      list.map((p) => (p.id === person.id ? { ...p, isActive: next } : p)),
    );

    try {
      const updated = await updateUser(person.id, { isActive: next });
      setPeople((list) => list.map((p) => (p.id === updated.id ? updated : p)));
      showToast({
        kind: "success",
        title: `${fullName(person)} ${next ? "aktif" : "pasif"} hale getirildi.`,
      });
    } catch (err) {
      setPeople((list) =>
        list.map((p) => (p.id === person.id ? { ...p, isActive: !next } : p)),
      );
      showToast({
        kind: "error",
        title: "Durum güncellenemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  }

  function handleResetPassword(person: Person) {
    showToast({
      kind: "confirm",
      title: `${fullName(person)} için şifre sıfırlansın mı?`,
      description:
        "Şifre başlangıç şifresine dönecek, açık oturumları kapanacak. İlk girişte yeni şifre belirleyecek.",
      actionLabel: "Şifreyi sıfırla",
      onAction: () => void applyResetPassword(person),
    });
  }

  async function applyResetPassword(person: Person) {
    setBusy({ id: person.id, action: "reset" });

    try {
      const updated = await resetUserPassword(person.id);
      setPeople((list) => list.map((p) => (p.id === updated.id ? updated : p)));
      showToast({
        kind: "success",
        title: `${fullName(person)} şifresi sıfırlandı.`,
      });
    } catch (err) {
      showToast({
        kind: "error",
        title: "Şifre sıfırlanamadı.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[26px] font-semibold tracking-tight">Kişiler</h1>
          <p className="text-sm text-muted-foreground">
            {activeCount} aktif · {people.length - activeCount} pasif
          </p>
        </div>
        {canManage && (
          <Button
            onClick={() => openPanel({ mode: "create" })}
            className="h-9 gap-2"
          >
            <UserPlus className="size-4" aria-hidden />
            Kişi ekle
          </Button>
        )}
      </div>

      <Toaster toasts={toasts} onDismiss={dismissToast} />

      {loadError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{loadError}</span>
        </div>
      )}

      <div className="flex flex-wrap items-start gap-5">
        <section className="flex min-w-0 flex-[999_1_600px] flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <div className="flex h-10 min-w-[240px] flex-1 items-center gap-2.5 rounded-lg border border-input bg-popover px-3 focus-within:border-ring">
              <Search className="size-4 text-subtle" aria-hidden />
              <label htmlFor="people-search" className="sr-only">
                Ad, e-posta veya telefon ara
              </label>
              <input
                id="people-search"
                type="search"
                placeholder="Ad, e-posta veya telefon ara"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
              />
            </div>

            <div
              role="group"
              aria-label="Duruma göre filtrele"
              className="flex rounded-lg border border-border bg-popover p-1"
            >
              {FILTERS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={filter === item.value}
                  onClick={() => {
                    setFilter(item.value);
                    setPage(1);
                  }}
                  className={cn(
                    "h-8 rounded-md px-3 text-[13px] transition-colors",
                    filter === item.value
                      ? "bg-accent font-medium text-accent-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-card">
            {/* Kaydırma bu kutunun içinde: başlık satırı üstte sabit kalır */}
            <div className="max-h-[calc(100dvh-250px)] min-h-[280px] overflow-auto">
              <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
                <thead>
                  <tr className="text-left text-xs text-subtle">
                    <Th className={canManage ? "w-[30%]" : "w-[34%]"}>
                      Ad Soyad
                    </Th>
                    <Th className={canManage ? "w-[28%]" : "w-[34%]"}>
                      E-posta
                    </Th>
                    <Th className="w-[17%]">Cep No</Th>
                    <Th className="w-[15%]">Durum</Th>
                    <Th className="w-[10%] text-right">
                      <span className="sr-only">İşlemler</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading ? (
                    <EmptyRow colSpan={columnCount}>
                      <Loader2
                        className="mx-auto mb-2 size-5 animate-spin"
                        aria-hidden
                      />
                      Kişiler yükleniyor...
                    </EmptyRow>
                  ) : pageRows.length === 0 ? (
                    <EmptyRow colSpan={columnCount}>
                      {people.length === 0
                        ? "Henüz kişi eklenmedi."
                        : "Aramaya uygun kişi bulunamadı."}
                    </EmptyRow>
                  ) : (
                    pageRows.map((person) => {
                      const isSelf = person.id === user.id;
                      const rowBusy =
                        busy?.id === person.id ? busy.action : null;

                      return (
                        <tr
                          key={person.id}
                          className={cn(
                            "border-b border-secondary transition-colors last:border-b-0 hover:bg-secondary/40",
                            selected?.id === person.id && "bg-secondary",
                          )}
                        >
                          <td className="px-3.5 py-1.5">
                            <div className="flex items-center gap-2.5">
                              <span
                                aria-hidden
                                className={cn(
                                  "flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                                  person.isActive
                                    ? "bg-accent text-accent-foreground"
                                    : "bg-secondary text-subtle",
                                )}
                              >
                                {initials(person)}
                              </span>
                              <div className="flex min-w-0 flex-col">
                                <Link
                                  href={profileHref(person.id)}
                                  className={cn(
                                    "truncate font-medium leading-5 hover:underline",
                                    !person.isActive && "text-muted-foreground",
                                  )}
                                  title={`${fullName(person)}: kişi kartını aç`}
                                >
                                  {fullName(person)}
                                  {isSelf && (
                                    <span className="ml-1.5 text-xs font-normal text-subtle">
                                      (siz)
                                    </span>
                                  )}
                                </Link>
                                {person.role !== "USER" && (
                                  <span className="w-fit rounded border border-border px-1 text-[10px] leading-4 text-subtle">
                                    {ROLE_LABELS[person.role]}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-3.5 py-1.5 text-muted-foreground">
                            <a
                              href={`mailto:${person.email}`}
                              title={person.email}
                              className="block truncate hover:text-foreground"
                            >
                              {person.email}
                            </a>
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-1.5 tabular-nums">
                            {person.phone ? (
                              <a
                                href={`tel:${person.phone.replace(/\s+/g, "")}`}
                                className="hover:text-foreground"
                              >
                                {person.phone}
                              </a>
                            ) : (
                              <span className="text-subtle">—</span>
                            )}
                          </td>
                          <td className="px-3.5 py-1.5">
                            {canManage ? (
                              <div className="flex flex-col gap-0.5">
                                <ActiveSwitch
                                  checked={person.isActive}
                                  pending={rowBusy === "toggle"}
                                  disabled={isSelf || busy !== null}
                                  title={
                                    isSelf
                                      ? "Kendi hesabınızı pasife alamazsınız"
                                      : undefined
                                  }
                                  label={`${fullName(person)} aktif`}
                                  onChange={() => handleToggleActive(person)}
                                />
                                {person.isActive &&
                                  person.mustChangePassword && (
                                    <span className="text-[11px] leading-4 text-warning">
                                      İlk giriş bekleniyor
                                    </span>
                                  )}
                              </div>
                            ) : (
                              <StatusLabel person={person} />
                            )}
                          </td>
                          <td className="px-3.5 py-1.5">
                            <div className="flex items-center justify-end gap-1">
                              <IconAction
                                label="Kişi kartı"
                                onClick={() => router.push(profileHref(person.id))}
                              >
                                <IdCard className="size-4" aria-hidden />
                              </IconAction>
                              {canManage && (
                                <>
                                  <IconAction
                                    label="Şifre sıfırla"
                                    onClick={() => handleResetPassword(person)}
                                    disabled={
                                      isSelf || !person.isActive || busy !== null
                                    }
                                  >
                                    {rowBusy === "reset" ? (
                                      <Loader2
                                        className="size-4 animate-spin"
                                        aria-hidden
                                      />
                                    ) : (
                                      <KeyRound className="size-4" aria-hidden />
                                    )}
                                  </IconAction>
                                  <IconAction
                                    label="Bilgileri düzenle"
                                    onClick={() =>
                                      openPanel({
                                        mode: "edit",
                                        personId: person.id,
                                      })
                                    }
                                    active={selected?.id === person.id}
                                  >
                                    <Pencil className="size-4" aria-hidden />
                                  </IconAction>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {!isLoading && filtered.length > 0 && (
              <Pagination
                page={currentPage}
                pageCount={pageCount}
                from={pageStart + 1}
                to={pageStart + pageRows.length}
                total={filtered.length}
                onChange={setPage}
              />
            )}
          </div>
        </section>

        {canManage && panel && (
          <aside className="min-w-0 flex-[1_1_320px] lg:sticky lg:top-6">
            <PersonFormPanel
              key={panel.mode === "edit" ? panel.personId : "create"}
              person={selected ?? null}
              currentUserId={user.id}
              onCancel={() => setPanel(null)}
              onDone={handleDone}
            />
          </aside>
        )}
      </div>
    </div>
  );
}

function Toaster({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(380px,calc(100vw-32px))] flex-col gap-2.5"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.kind === "error" ? "alert" : "status"}
          className="pointer-events-auto flex items-start gap-3 rounded-xl border border-border bg-popover p-4 text-sm shadow-lg animate-in fade-in slide-in-from-bottom-2"
        >
          {toast.kind === "success" && (
            <CircleCheck
              className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
              aria-hidden
            />
          )}
          {toast.kind === "error" && (
            <CircleAlert
              className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400"
              aria-hidden
            />
          )}
          {toast.kind === "confirm" && (
            <CircleAlert
              className={cn(
                "mt-0.5 size-4 shrink-0",
                toast.danger
                  ? "text-red-600 dark:text-red-400"
                  : "text-warning",
              )}
              aria-hidden
            />
          )}

          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="font-medium">{toast.title}</p>
            {toast.description && (
              <p className="text-[13px] leading-normal text-muted-foreground">
                {toast.description}
              </p>
            )}

            {toast.kind === "confirm" && (
              <div className="mt-2 flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onDismiss(toast.id)}
                  className="h-8"
                >
                  Vazgeç
                </Button>
                <Button
                  type="button"
                  size="sm"
                  autoFocus
                  onClick={() => {
                    onDismiss(toast.id);
                    toast.onAction?.();
                  }}
                  className={cn(
                    "h-8 font-semibold",
                    toast.danger &&
                    "bg-red-600 text-white hover:bg-red-700 dark:bg-red-500 dark:hover:bg-red-600",
                  )}
                >
                  {toast.actionLabel ?? "Onayla"}
                </Button>
              </div>
            )}
          </div>

          {toast.kind !== "confirm" && (
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Bildirimi kapat"
              className="-mr-1 -mt-1 rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function Th({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <th
      scope="col"
      className={cn(
        // Sabit başlık: kaydırırken satırların üstünde kalır.
        // Alt çizgi gölgeyle verildi, çünkü sticky hücrede border kayıp gidiyor.
        "sticky top-0 z-10 bg-card px-3.5 py-2 font-medium shadow-[inset_0_-1px_0_var(--border)]",
        className,
      )}
    >
      {children}
    </th>
  );
}

function EmptyRow({
  colSpan,
  children,
}: {
  colSpan: number;
  children: React.ReactNode;
}) {
  return (
    <tr>
      <td
        colSpan={colSpan}
        className="px-3.5 py-10 text-center text-muted-foreground"
      >
        {children}
      </td>
    </tr>
  );
}

function ActiveSwitch({
  checked,
  pending,
  disabled,
  label,
  title,
  onChange,
}: {
  checked: boolean;
  pending: boolean;
  disabled: boolean;
  label: string;
  title?: string;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={onChange}
      className="group inline-flex w-fit items-center gap-2 disabled:cursor-not-allowed"
    >
      <span
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors",
          checked
            ? "border-emerald-600 bg-emerald-500"
            : "border-red-600 bg-red-500",
          "group-disabled:opacity-50",
          "group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2",
        )}
      >
        <span
          className={cn(
            "inline-block size-3.5 rounded-full bg-white shadow-sm transition-transform",
            checked ? "translate-x-[18px]" : "translate-x-[2px]",
          )}
        />
      </span>
      <span
        className={cn(
          "text-xs font-medium",
          pending
            ? "text-muted-foreground"
            : checked
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-red-600 dark:text-red-400",
        )}
      >
        {pending ? "Kaydediliyor…" : checked ? "Aktif" : "Pasif"}
      </span>
    </button>
  );
}

function IconAction({
  label,
  onClick,
  disabled,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="group/tip relative">
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        disabled={disabled}
        className={cn(
          "flex size-8 items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors",
          "hover:border-border hover:bg-popover hover:text-foreground",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          "disabled:pointer-events-none disabled:opacity-40",
          active && "border-border bg-popover text-foreground",
        )}
      >
        {children}
      </button>
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute right-0 top-full z-20 mt-1.5 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-[11px] font-medium text-background opacity-0 shadow-md transition-opacity",
          "group-hover/tip:opacity-100 group-focus-within/tip:opacity-100",
        )}
      >
        {label}
      </span>
    </div>
  );
}

function Pagination({
  page,
  pageCount,
  from,
  to,
  total,
  onChange,
}: {
  page: number;
  pageCount: number;
  from: number;
  to: number;
  total: number;
  onChange: (page: number) => void;
}) {
  return (
    <nav
      aria-label="Sayfalama"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-3.5 py-2"
    >
      <p className="text-xs text-muted-foreground tabular-nums">
        {from}–{to} / {total} kişi
      </p>

      {pageCount > 1 && (
        <div className="flex items-center gap-1">
          <PageButton
            aria-label="Önceki sayfa"
            disabled={page === 1}
            onClick={() => onChange(page - 1)}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </PageButton>

          {getPageItems(page, pageCount).map((item, i) =>
            item === "gap" ? (
              <span key={`gap-${i}`} className="px-1 text-xs text-subtle">
                …
              </span>
            ) : (
              <PageButton
                key={item}
                aria-current={item === page ? "page" : undefined}
                active={item === page}
                onClick={() => onChange(item)}
              >
                {item}
              </PageButton>
            ),
          )}

          <PageButton
            aria-label="Sonraki sayfa"
            disabled={page === pageCount}
            onClick={() => onChange(page + 1)}
          >
            <ChevronRight className="size-4" aria-hidden />
          </PageButton>
        </div>
      )}
    </nav>
  );
}

function PageButton({
  active,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-[13px] tabular-nums transition-colors",
        active
          ? "bg-accent font-medium text-accent-foreground"
          : "text-muted-foreground hover:bg-secondary hover:text-foreground",
        "disabled:pointer-events-none disabled:opacity-40",
        className,
      )}
    />
  );
}

function StatusLabel({ person }: { person: Person }) {
  if (!person.isActive) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
        <span className="size-2 rounded-full bg-red-500" aria-hidden />
        Pasif
      </span>
    );
  }

  return (
    <div className="flex flex-col gap-0.5">
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <span className="size-2 rounded-full bg-emerald-500" aria-hidden />
        Aktif
      </span>
      {person.mustChangePassword && (
        <span className="text-[11px] leading-4 text-warning">
          İlk giriş bekleniyor
        </span>
      )}
    </div>
  );
}
