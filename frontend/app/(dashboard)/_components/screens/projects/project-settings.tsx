"use client";

import { useState } from "react";
import { Archive, ArchiveRestore, Check, Pencil, Plus, Trash2, Users, X } from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  addProjectMember,
  addProjectTeam,
  createProjectLabel,
  deleteProjectLabel,
  LABEL_COLORS,
  LABEL_NAME_MAX,
  LABEL_STYLES,
  PROJECT_DESCRIPTION_MAX,
  PROJECT_NAME_MAX,
  removeProjectMember,
  removeProjectTeam,
  ROLE_LABELS,
  setProjectArchived,
  updateProject,
  updateProjectLabel,
  updateProjectMember,
  type LabelColor,
  type ProjectDetail,
  type ProjectLabel,
  type ProjectMemberRole,
  type ProjectOptions,
} from "@/lib/projects";
import { personName } from "@/lib/requests";
import { cn } from "@/lib/utils";

import { Avatar, LabelChip, PersonPicker } from "./project-ui";

type Confirm = {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  run: () => void;
};

/**
 * Proje ayarları: üyeler, ekipler, etiketler, proje bilgileri ve arşiv.
 * Düzenleme yalnızca proje yöneticisine açıktır; diğerleri listeyi görür.
 */
export function ProjectSettings({
  project,
  options,
  busy,
  act,
}: {
  project: ProjectDetail;
  options: ProjectOptions | null;
  busy: boolean;
  /** İşlemi çalıştırır, projeyi günceller ve sonucu bildirir */
  act: (task: () => Promise<ProjectDetail>, success: string) => Promise<boolean>;
}) {
  const canManage = project.permissions.canManage;
  const editable = canManage && project.status === "ACTIVE";

  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [editingInfo, setEditingInfo] = useState(false);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");

  const [labelName, setLabelName] = useState("");
  const [labelColor, setLabelColor] = useState<LabelColor>("sky");
  const [editingLabel, setEditingLabel] = useState<ProjectLabel | null>(null);

  const linkedTeamIds = project.teams.map((team) => team.id);
  const availableTeams = (options?.teams ?? []).filter((team) => !linkedTeamIds.includes(team.id));
  const directIds = project.members.filter((member) => member.direct).map((member) => member.id);

  function saveLabel() {
    const value = labelName.trim();
    if (!value) return;
    const editing = editingLabel;
    void act(
      () =>
        editing
          ? updateProjectLabel(editing.id, value, labelColor)
          : createProjectLabel(project.id, value, labelColor),
      editing ? "Etiket güncellendi" : "Etiket eklendi",
    ).then((ok) => {
      if (ok) {
        setLabelName("");
        setEditingLabel(null);
      }
    });
  }

  const cardClass = "flex flex-col gap-4 rounded-2xl border border-border bg-card p-5";

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title ?? ""}
        description={confirm?.description ?? ""}
        confirmLabel={confirm?.confirmLabel ?? "Onayla"}
        destructive={confirm?.destructive}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const task = confirm;
          setConfirm(null);
          task?.run();
        }}
      />

      {/* Üyeler */}
      <section aria-labelledby="prj-members" className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="prj-members" className="text-base font-semibold">
            Üyeler <span className="text-sm font-normal text-muted-foreground">({project.members.length})</span>
          </h2>
          {editable && options && (
            <PersonPicker
              people={options.people}
              excludeIds={directIds}
              label="Projeye kişi ekle"
              triggerLabel="Kişi ekle"
              disabled={busy}
              onSelect={(person) =>
                person && void act(() => addProjectMember(project.id, person.id), `${personName(person)} eklendi`)
              }
            />
          )}
        </div>

        <ul className="flex flex-col divide-y divide-secondary">
          {project.members.map((member) => (
            <li key={member.id} className="flex flex-wrap items-center gap-3 py-2.5">
              <Avatar person={member} size="md" tone={member.role === "MANAGER" ? "accent" : "default"} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{personName(member)}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {[member.subtitle, member.teams.length > 0 && `Ekip: ${member.teams.join(", ")}`]
                    .filter(Boolean)
                    .join(" · ") || " "}
                </span>
              </span>
              {editable ? (
                <select
                  aria-label={`${personName(member)} rolü`}
                  value={member.role}
                  disabled={busy}
                  onChange={(event) =>
                    void act(
                      () => updateProjectMember(project.id, member.id, event.target.value as ProjectMemberRole),
                      "Rol değişti",
                    )
                  }
                  className="h-8 rounded-md border border-input bg-background px-2 text-[13px] font-medium"
                >
                  {(Object.keys(ROLE_LABELS) as ProjectMemberRole[]).map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </option>
                  ))}
                </select>
              ) : (
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    member.role === "MANAGER" ? "bg-primary/10 text-primary" : "bg-secondary text-secondary-foreground",
                  )}
                >
                  {ROLE_LABELS[member.role]}
                </span>
              )}
              {editable && member.direct && (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`${personName(member)} kişisini projeden çıkar`}
                  title={member.teams.length > 0 ? "Ekibi üzerinden projede kalır" : "Projeden çıkar"}
                  onClick={() =>
                    setConfirm({
                      title: "Projeden çıkar",
                      description:
                        member.teams.length > 0
                          ? `${personName(member)} tek tek eklenmiş üyeliğinden çıkarılacak; ${member.teams.join(", ")} ekibi üzerinden üye olarak projede kalır.`
                          : `${personName(member)} projeyi göremeyecek. Kendisine atanmış iş paketleri üzerinde kalır; başkasına atamanız gerekebilir.`,
                      confirmLabel: "Çıkar",
                      destructive: true,
                      run: () => void act(() => removeProjectMember(project.id, member.id), "Kişi çıkarıldı"),
                    })
                  }
                  className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  <X className="size-4" aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
        {!canManage && (
          <p className="text-xs text-muted-foreground">Üyeleri yalnızca proje yöneticisi değiştirebilir.</p>
        )}
      </section>

      <div className="flex flex-col gap-5">
        {/* Ekipler */}
        <section aria-labelledby="prj-teams" className={cardClass}>
          <div className="flex items-center justify-between gap-2">
            <h2 id="prj-teams" className="text-base font-semibold">
              Ekipler
            </h2>
            {editable && availableTeams.length > 0 && (
              <select
                aria-label="Ekip ekle"
                value=""
                disabled={busy}
                onChange={(event) => {
                  const team = availableTeams.find((item) => item.id === Number(event.target.value));
                  if (team) void act(() => addProjectTeam(project.id, team.id), `${team.name} eklendi`);
                }}
                className="h-8 rounded-md border border-input bg-background px-2 text-[13px] font-semibold text-primary"
              >
                <option value="">+ Ekip ekle</option>
                {availableTeams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name} ({team.memberCount})
                  </option>
                ))}
              </select>
            )}
          </div>
          {project.teams.length === 0 ? (
            <p className="text-sm text-muted-foreground">Projeye bağlı ekip yok.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {project.teams.map((team) => (
                <li key={team.id} className="flex items-center gap-2.5 rounded-xl border border-border py-2 pr-1.5 pl-3">
                  <Users className="size-4 text-muted-foreground" aria-hidden />
                  <span className="flex-1 text-sm font-medium">{team.name}</span>
                  <span className="text-xs text-muted-foreground">{team.memberCount} kişi</span>
                  {editable && (
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`${team.name} ekibini projeden kaldır`}
                      onClick={() =>
                        setConfirm({
                          title: "Ekibi kaldır",
                          description: `${team.name} ekibinin üyeleri, projeye ayrıca eklenmedilerse projeyi göremeyecek.`,
                          confirmLabel: "Kaldır",
                          destructive: true,
                          run: () => void act(() => removeProjectTeam(project.id, team.id), "Ekip kaldırıldı"),
                        })
                      }
                      className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            Ekibe katılan ya da ekipten ayrılan kişiler projeye de kendiliğinden eklenir ya da çıkar.
          </p>
        </section>

        {/* Etiketler */}
        <section aria-labelledby="prj-labels" className={cardClass}>
          <h2 id="prj-labels" className="text-base font-semibold">
            Etiketler
          </h2>
          {project.labels.length === 0 ? (
            <p className="text-sm text-muted-foreground">Henüz etiket yok.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {project.labels.map((label) => (
                <li key={label.id} className="flex items-center gap-1 rounded-lg border border-border py-1 pr-1 pl-1.5">
                  <LabelChip label={label} />
                  {editable && (
                    <>
                      <button
                        type="button"
                        aria-label={`${label.name} etiketini düzenle`}
                        disabled={busy}
                        onClick={() => {
                          setEditingLabel(label);
                          setLabelName(label.name);
                          setLabelColor(label.color);
                        }}
                        className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
                      >
                        <Pencil className="size-3" aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label={`${label.name} etiketini sil`}
                        disabled={busy}
                        onClick={() =>
                          setConfirm({
                            title: "Etiketi sil",
                            description: `“${label.name}” etiketi silinecek ve bütün iş paketlerinden kaldırılacak.`,
                            confirmLabel: "Sil",
                            destructive: true,
                            run: () => void act(() => deleteProjectLabel(label.id), "Etiket silindi"),
                          })
                        }
                        className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
                      >
                        <Trash2 className="size-3" aria-hidden />
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}

          {editable && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                saveLabel();
              }}
              className="flex flex-col gap-2 border-t border-border pt-4"
            >
              <span className="text-xs font-medium text-muted-foreground">
                {editingLabel ? `“${editingLabel.name}” düzenleniyor` : "Yeni etiket"}
              </span>
              <div className="flex gap-2">
                <input
                  aria-label="Etiket adı"
                  value={labelName}
                  maxLength={LABEL_NAME_MAX}
                  onChange={(event) => setLabelName(event.target.value)}
                  placeholder="ör. Hata"
                  className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <Button type="submit" size="sm" className="h-9 px-3" disabled={busy || !labelName.trim()}>
                  {editingLabel ? <Check aria-hidden /> : <Plus aria-hidden />}
                  {editingLabel ? "Kaydet" : "Ekle"}
                </Button>
                {editingLabel && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-9"
                    onClick={() => {
                      setEditingLabel(null);
                      setLabelName("");
                    }}
                  >
                    Vazgeç
                  </Button>
                )}
              </div>
              <div role="radiogroup" aria-label="Etiket rengi" className="flex flex-wrap gap-1.5">
                {LABEL_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    role="radio"
                    aria-checked={labelColor === color}
                    aria-label={color}
                    onClick={() => setLabelColor(color)}
                    className={cn(
                      "size-6 rounded-full ring-offset-2 ring-offset-card",
                      LABEL_STYLES[color].swatch,
                      labelColor === color && "ring-2 ring-foreground",
                    )}
                  />
                ))}
              </div>
            </form>
          )}
        </section>

        {/* Proje bilgileri ve arşiv */}
        <section aria-labelledby="prj-info" className={cardClass}>
          <div className="flex items-center justify-between gap-2">
            <h2 id="prj-info" className="text-base font-semibold">
              Proje
            </h2>
            {editable && !editingInfo && (
              <Button variant="ghost" size="sm" className="h-8" onClick={() => setEditingInfo(true)}>
                <Pencil aria-hidden />
                Düzenle
              </Button>
            )}
          </div>

          {editingInfo ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!name.trim()) return;
                void act(
                  () => updateProject(project.id, { name: name.trim(), description: description.trim() }),
                  "Proje güncellendi",
                ).then((ok) => ok && setEditingInfo(false));
              }}
              className="flex flex-col gap-3"
            >
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium">Proje adı</span>
                <input
                  value={name}
                  maxLength={PROJECT_NAME_MAX}
                  onChange={(event) => setName(event.target.value)}
                  className="h-9 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium">Açıklama</span>
                <textarea
                  rows={3}
                  value={description}
                  maxLength={PROJECT_DESCRIPTION_MAX}
                  onChange={(event) => setDescription(event.target.value)}
                  className="resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 px-3"
                  onClick={() => {
                    setEditingInfo(false);
                    setName(project.name);
                    setDescription(project.description ?? "");
                  }}
                >
                  Vazgeç
                </Button>
                <Button type="submit" size="sm" className="h-9 px-3" disabled={busy || !name.trim()}>
                  Kaydet
                </Button>
              </div>
            </form>
          ) : (
            <dl className="flex flex-col gap-2 text-sm">
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 text-muted-foreground">Kod</dt>
                <dd className="font-mono">{project.key}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-24 shrink-0 text-muted-foreground">Oluşturan</dt>
                <dd>{personName(project.createdBy)}</dd>
              </div>
              {project.description && (
                <div className="flex flex-col gap-1">
                  <dt className="text-muted-foreground">Açıklama</dt>
                  <dd className="whitespace-pre-wrap leading-relaxed">{project.description}</dd>
                </div>
              )}
            </dl>
          )}

          {canManage && (
            <div className="border-t border-border pt-4">
              {project.status === "ACTIVE" ? (
                <Button
                  variant="outline"
                  className="h-9 px-3"
                  disabled={busy}
                  onClick={() =>
                    setConfirm({
                      title: "Projeyi arşivle",
                      description:
                        "Proje salt okunur olur: iş paketleri görülür ama değiştirilemez. İstediğiniz zaman arşivden çıkarabilirsiniz.",
                      confirmLabel: "Arşivle",
                      run: () => void act(() => setProjectArchived(project.id, true), "Proje arşivlendi"),
                    })
                  }
                >
                  <Archive aria-hidden />
                  Projeyi arşivle
                </Button>
              ) : (
                <Button
                  variant="outline"
                  className="h-9 px-3"
                  disabled={busy}
                  onClick={() => void act(() => setProjectArchived(project.id, false), "Proje arşivden çıkarıldı")}
                >
                  <ArchiveRestore aria-hidden />
                  Arşivden çıkar
                </Button>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
