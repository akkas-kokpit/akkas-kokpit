"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, CircleCheck, Search, UserPlus, X } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fetchUsers, fullName, ROLE_LABELS, type Person } from "@/lib/users";

import { hasPermission } from "../../_lib/permissions";
import { PersonFormPanel } from "./people/person-form-panel";

type StatusFilter = "active" | "inactive" | "all";
type Panel = { mode: "create" } | { mode: "edit"; personId: number } | null;

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "active", label: "Aktif" },
  { value: "inactive", label: "Pasif" },
  { value: "all", label: "Tümü" },
];

function toSearchText(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

export function PeopleScreen() {
  const user = useSessionUser();
  const canManage = hasPermission(user.role, "people:manage");

  const [people, setPeople] = useState<Person[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("active");
  const [panel, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const selected =
    panel?.mode === "edit"
      ? people.find((p) => p.id === panel.personId)
      : undefined;

  async function handleDone(message: string) {
    setNotice(message);
    setPanel(null);
    await load();
  }

  function openPanel(next: Panel) {
    setNotice(null);
    setPanel(next);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] font-semibold tracking-tight">Kişiler</h1>
          <p className="text-sm text-muted-foreground">
            {activeCount} aktif kişi
          </p>
        </div>
        {canManage && (
          <Button
            onClick={() => openPanel({ mode: "create" })}
            className="h-10 gap-2"
          >
            <UserPlus className="size-4" aria-hidden />
            Kişi ekle
          </Button>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-border bg-card px-4 py-3 text-sm"
        >
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Bildirimi kapat"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{loadError}</span>
        </div>
      )}

      <div className="flex flex-wrap items-start gap-6">
        <section className="flex min-w-0 flex-[999_1_600px] flex-col gap-3.5">
          <div className="flex flex-wrap gap-2.5">
            <div className="flex h-11 min-w-[240px] flex-1 items-center gap-2.5 rounded-lg border border-input bg-popover px-3.5">
              <Search className="size-4 text-subtle" aria-hidden />
              <label htmlFor="people-search" className="sr-only">
                Ad, e-posta veya telefon ara
              </label>
              <input
                id="people-search"
                type="search"
                placeholder="Ad, e-posta veya telefon ara"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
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
                  onClick={() => setFilter(item.value)}
                  className={cn(
                    "h-[34px] rounded-md px-3.5 text-[13px] transition-colors",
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

          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[680px] border-collapse text-sm">
              <thead>
                <tr className="text-left text-xs text-subtle">
                  <th
                    scope="col"
                    className="border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    Ad Soyad
                  </th>
                  <th
                    scope="col"
                    className="border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    E-posta
                  </th>
                  <th
                    scope="col"
                    className="border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    Cep No
                  </th>
                  <th
                    scope="col"
                    className="border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    Durum
                  </th>
                  {canManage && (
                    <th
                      scope="col"
                      className="border-b border-border px-[18px] py-3.5 text-right font-medium"
                    >
                      <span className="sr-only">İşlem</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-[18px] py-10 text-center text-muted-foreground"
                    >
                      Kişiler yükleniyor...
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-[18px] py-10 text-center text-muted-foreground"
                    >
                      {people.length === 0
                        ? "Henüz kişi eklenmedi."
                        : "Aramaya uygun kişi bulunamadı."}
                    </td>
                  </tr>
                ) : (
                  filtered.map((person) => (
                    <tr
                      key={person.id}
                      className={cn(
                        "border-b border-secondary last:border-b-0",
                        selected?.id === person.id && "bg-secondary",
                        !person.isActive && "text-muted-foreground",
                      )}
                    >
                      <td className="px-[18px] py-3.5">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-medium">
                            {fullName(person)}
                          </span>
                          {person.role !== "USER" && (
                            <span className="text-xs text-subtle">
                              {ROLE_LABELS[person.role]}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-[18px] py-3.5 text-muted-foreground">
                        <a
                          href={`mailto:${person.email}`}
                          className="hover:text-foreground"
                        >
                          {person.email}
                        </a>
                      </td>
                      <td className="px-[18px] py-3.5 whitespace-nowrap tabular-nums">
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
                      <td className="px-[18px] py-3.5">
                        <StatusLabel person={person} />
                      </td>
                      {canManage && (
                        <td className="px-[18px] py-2.5 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              openPanel({ mode: "edit", personId: person.id })
                            }
                            className="h-9"
                          >
                            Düzenle
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {canManage && panel && (
          <aside className="min-w-0 flex-[1_1_320px]">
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

function StatusLabel({ person }: { person: Person }) {
  if (!person.isActive) {
    return (
      <span className="rounded-full border border-dashed border-ring px-2.5 py-0.5 text-xs">
        Pasif
      </span>
    );
  }

  if (person.mustChangePassword) {
    return <span className="text-xs text-warning">İlk giriş bekleniyor</span>;
  }

  return <span className="text-xs text-muted-foreground">Aktif</span>;
}
