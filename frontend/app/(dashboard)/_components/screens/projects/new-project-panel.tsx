"use client";

import { useState } from "react";
import { CircleAlert, Users, X } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { getFieldErrors } from "@/lib/api";
import {
  createProject,
  PROJECT_DESCRIPTION_MAX,
  PROJECT_KEY_PATTERN,
  PROJECT_NAME_MAX,
  suggestProjectKey,
  type ProjectDetail,
  type ProjectOptions,
  type ProjectPerson,
} from "@/lib/projects";
import { personName } from "@/lib/requests";
import { cn } from "@/lib/utils";

import { Avatar, PersonPicker } from "./project-ui";

/**
 * Yeni proje (sağdan açılan panel): ad, kod, açıklama, üyeler ve ekipler.
 * Projeyi açan kişi kendiliğinden yönetici olur.
 */
export function NewProjectPanel({
  options,
  onClose,
  onCreated,
}: {
  options: ProjectOptions;
  onClose: () => void;
  onCreated: (project: ProjectDetail) => void;
}) {
  const user = useSessionUser();

  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [members, setMembers] = useState<ProjectPerson[]>([]);
  const [teamIds, setTeamIds] = useState<number[]>([]);
  const [tried, setTried] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const effectiveKey = keyTouched ? key : suggestProjectKey(name);

  const nameError = serverErrors["name"] ?? (tried && !name.trim() ? "Proje adı zorunludur." : null);
  const keyError =
    serverErrors["key"] ??
    (tried && !PROJECT_KEY_PATTERN.test(effectiveKey)
      ? "Harfle başlamalı; 2-10 harf ya da rakam olmalı (ör. WEB)."
      : null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setTried(true);
    setServerErrors({});
    setError(null);

    if (!name.trim() || !PROJECT_KEY_PATTERN.test(effectiveKey)) return;

    setIsSaving(true);
    try {
      const project = await createProject({
        key: effectiveKey,
        name: name.trim(),
        description: description.trim(),
        memberIds: members.map((person) => person.id),
        teamIds,
      });
      onCreated(project);
    } catch (err) {
      setServerErrors(getFieldErrors(err));
      setError(err instanceof Error ? err.message : "Proje oluşturulamadı.");
    } finally {
      setIsSaving(false);
    }
  }

  const fieldClass =
    "w-full rounded-lg border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <SidePanel label="Yeni proje" onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex min-h-full flex-col">
        <div className="border-b border-border px-6 pt-6 pb-4 pr-14">
          <h2 className="text-lg font-semibold">Yeni proje</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Projeyi siz yönetirsiniz. Üyeler ve ekipler projeyi görür, iş paketi açar.
          </p>
        </div>

        <div className="flex flex-1 flex-col gap-5 px-6 py-5">
          {error && (
            <p role="alert" className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="prj-name" className="text-sm font-medium">
              Proje adı <span className="text-destructive">*</span>
            </label>
            <input
              id="prj-name"
              value={name}
              maxLength={PROJECT_NAME_MAX}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={Boolean(nameError)}
              placeholder="ör. Kurumsal Web Sitesi"
              className={cn(fieldClass, "h-10", nameError ? "border-destructive" : "border-input")}
            />
            {nameError && <span className="text-xs text-destructive">{nameError}</span>}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="prj-key" className="text-sm font-medium">
              Proje kodu <span className="text-destructive">*</span>
            </label>
            <input
              id="prj-key"
              value={effectiveKey}
              maxLength={10}
              onChange={(event) => {
                setKeyTouched(true);
                setKey(event.target.value.toLocaleUpperCase("en-US").replace(/[^A-Z0-9]/g, ""));
              }}
              aria-invalid={Boolean(keyError)}
              placeholder="ör. WEB"
              className={cn(fieldClass, "h-10 w-40 font-mono uppercase", keyError ? "border-destructive" : "border-input")}
            />
            {keyError ? (
              <span className="text-xs text-destructive">{keyError}</span>
            ) : (
              <span className="text-xs text-muted-foreground">
                İş paketi numaraları bununla başlar: {effectiveKey || "WEB"}-1, {effectiveKey || "WEB"}-2… Sonradan değiştirilemez.
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="prj-desc" className="text-sm font-medium">
              Açıklama
            </label>
            <textarea
              id="prj-desc"
              rows={3}
              value={description}
              maxLength={PROJECT_DESCRIPTION_MAX}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Projenin amacı ve kapsamı (isteğe bağlı)"
              className={cn(fieldClass, "resize-y border-input py-2.5 leading-relaxed")}
            />
          </div>

          {/* Ekipler */}
          {options.teams.length > 0 && (
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-sm font-medium">Ekipler</legend>
              <div className="flex flex-wrap gap-2">
                {options.teams.map((team) => {
                  const selected = teamIds.includes(team.id);
                  return (
                    <button
                      key={team.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setTeamIds((list) => (selected ? list.filter((id) => id !== team.id) : [...list, team.id]))
                      }
                      className={cn(
                        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors",
                        selected
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-input text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Users className="size-3.5" aria-hidden />
                      {team.name}
                      <span className="text-xs text-muted-foreground">{team.memberCount}</span>
                    </button>
                  );
                })}
              </div>
              <span className="text-xs text-muted-foreground">
                Ekibe sonradan katılan ya da ayrılan kişiler projeye de kendiliğinden eklenir ya da çıkar.
              </span>
            </fieldset>
          )}

          {/* Kişiler */}
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Kişiler</span>
            <PersonPicker
              people={options.people}
              excludeIds={[user.id, ...members.map((person) => person.id)]}
              label="Projeye kişi ekle"
              placeholder="İsim yazın…"
              onSelect={(person) => person && setMembers((list) => [...list, person])}
            />
            {members.length > 0 && (
              <ul className="flex flex-col gap-1.5">
                {members.map((person) => (
                  <li key={person.id} className="flex items-center gap-2.5 rounded-lg border border-border py-1.5 pr-1.5 pl-2.5">
                    <Avatar person={person} size="sm" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium">{personName(person)}</span>
                      {person.subtitle && (
                        <span className="truncate text-xs text-muted-foreground">{person.subtitle}</span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setMembers((list) => list.filter((item) => item.id !== person.id))}
                      aria-label={`${personName(person)} kişisini çıkar`}
                      className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <span className="text-xs text-muted-foreground">
              Eklenen kişiler “Üye” olur ve e-postayla bilgilendirilir. Rolleri sonradan değiştirilebilir.
            </span>
          </div>
        </div>

        <div className="sticky bottom-0 flex justify-end gap-2.5 border-t border-border bg-card px-6 py-4">
          <Button type="button" variant="outline" className="h-10 px-4" onClick={onClose} disabled={isSaving}>
            Vazgeç
          </Button>
          <Button type="submit" className="h-10 px-5 font-semibold" disabled={isSaving}>
            {isSaving ? "Oluşturuluyor…" : "Projeyi oluştur"}
          </Button>
        </div>
      </form>
    </SidePanel>
  );
}
