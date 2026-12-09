"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Sprout, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  bandOf,
  createGoal,
  deleteGoal,
  fetchGoals,
  updateGoal,
  type DevelopmentGoal,
  type Period,
} from "@/lib/performance";
import { cn } from "@/lib/utils";

import { cardClass } from "./score-ui";

type Notify = (kind: "success" | "error", title: string) => void;

const inputClass =
  "w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

const message = (reason: unknown, fallback: string) =>
  reason instanceof ApiError ? reason.message : fallback;

/**
 * Kişisel gelişim hedefi. Çalışan ya da yöneticisi koyar (dönem açıkken);
 * çalışan ilerleme notu yazar, yönetici dönem sonunda 0-100 puanlar.
 * Genel puana girmez. Kurallar: backend/src/services/development-goal.service.ts
 */
export function GoalsCard({
  period,
  userId,
  bare = false,
  notify,
}: {
  period: Period;
  /** Boşsa kişinin kendisi */
  userId?: number;
  /** Yan panelde kartsız gösterim */
  bare?: boolean;
  notify: Notify;
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchGoals>> | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");

  const load = useCallback(() => {
    fetchGoals(period.id, userId)
      .then(setData)
      .catch(() => setData(null));
  }, [period.id, userId]);

  useEffect(load, [load]);

  if (!data) return null;
  const open = period.status === "OPEN";

  const add = async () => {
    try {
      await createGoal(period.id, { userId, title: title.trim(), description: description.trim() || null });
      setAdding(false);
      setTitle("");
      setDescription("");
      load();
    } catch (reason) {
      notify("error", message(reason, "Hedef eklenemedi."));
    }
  };

  const patch = async (goal: DevelopmentGoal, input: Parameters<typeof updateGoal>[1], toast?: string) => {
    try {
      await updateGoal(goal.id, input);
      if (toast) notify("success", toast);
      load();
    } catch (reason) {
      notify("error", message(reason, "Kaydedilemedi."));
    }
  };

  const body = (
    <>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h2 className={cn("font-semibold", bare ? "text-sm" : "text-base")}>
            <Sprout className="mr-1.5 inline h-4 w-4 text-emerald-600" />
            Kişisel gelişim hedefi
          </h2>
          <p className="text-xs text-muted-foreground">
            Ör. yeni bir teknoloji öğrenmek, müşteri kazanma yetkinliğini geliştirmek, dönüşüm oranını artırmak.
            Genel puana girmez; yönetici dönem sonunda puanlar.
          </p>
        </div>
        {data.canAdd && open && !adding && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus /> Hedef ekle
          </Button>
        )}
      </div>

      {adding && (
        <div className="mb-3 space-y-2 rounded-lg border bg-muted/30 p-3">
          <input
            className={inputClass}
            placeholder="Hedef (ör. React Native ile ilk mobil ekranı yayına almak)"
            maxLength={200}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <textarea
            className={inputClass}
            rows={2}
            placeholder="Nasıl ölçülecek? (isteğe bağlı)"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
              Vazgeç
            </Button>
            <Button size="sm" disabled={!title.trim()} onClick={add}>
              Ekle
            </Button>
          </div>
        </div>
      )}

      {data.goals.length === 0 && !adding && (
        <p className="text-sm text-muted-foreground">
          {open ? "Bu dönem için gelişim hedefi konmadı." : "Bu dönemde gelişim hedefi yoktu."}
        </p>
      )}

      <ul className="space-y-3">
        {data.goals.map((goal) => (
          <GoalItem
            key={`${goal.id}-${goal.updatedAt}`}
            goal={goal}
            canScore={data.canScore && period.status !== "LOCKED"}
            canEditNote={!data.canScore && period.status !== "LOCKED"}
            canDelete={open && goal.score === null}
            onPatch={(input, toast) => patch(goal, input, toast)}
            onDelete={async () => {
              try {
                await deleteGoal(goal.id);
                load();
              } catch (reason) {
                notify("error", message(reason, "Silinemedi."));
              }
            }}
          />
        ))}
      </ul>
    </>
  );

  return bare ? <section className="rounded-xl border p-4">{body}</section> : <div className={cardClass}>{body}</div>;
}

function GoalItem({
  goal,
  canScore,
  canEditNote,
  canDelete,
  onPatch,
  onDelete,
}: {
  goal: DevelopmentGoal;
  canScore: boolean;
  canEditNote: boolean;
  canDelete: boolean;
  onPatch: (input: Parameters<typeof updateGoal>[1], toast?: string) => void;
  onDelete: () => void;
}) {
  const [note, setNote] = useState(goal.employeeNote ?? "");
  const [score, setScore] = useState(goal.score === null ? "" : String(goal.score));
  const [comment, setComment] = useState(goal.managerComment ?? "");
  const band = goal.score === null ? null : bandOf(goal.score);

  return (
    <li className="rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">{goal.title}</p>
          {goal.description && <p className="text-xs text-muted-foreground">{goal.description}</p>}
          <p className="mt-0.5 text-[11px] text-muted-foreground">Koyan: {goal.createdBy}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {band && (
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", band.chip)}>
              {goal.score} · {band.label}
            </span>
          )}
          {canDelete && (
            <Button size="icon-sm" variant="ghost" aria-label="Hedefi sil" onClick={onDelete}>
              <Trash2 />
            </Button>
          )}
        </div>
      </div>

      {canEditNote ? (
        <div className="mt-2 flex gap-2">
          <input
            className={cn(inputClass, "h-9 py-1")}
            placeholder="İlerleme notu (ne yaptınız?)"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={note === (goal.employeeNote ?? "")}
            onClick={() => onPatch({ employeeNote: note }, "İlerleme notu kaydedildi.")}
          >
            Kaydet
          </Button>
        </div>
      ) : (
        goal.employeeNote && (
          <p className="mt-2 rounded-md bg-muted/50 px-2.5 py-1.5 text-xs">
            <span className="font-medium">Çalışanın notu:</span> {goal.employeeNote}
          </p>
        )
      )}

      {canScore ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-[96px_1fr_auto]">
          <input
            type="number"
            min={0}
            max={100}
            className={cn(inputClass, "h-9 py-1 text-right")}
            placeholder="Puan"
            aria-label="Gelişim hedefi puanı (0-100)"
            value={score}
            onChange={(event) => setScore(event.target.value)}
          />
          <input
            className={cn(inputClass, "h-9 py-1")}
            placeholder="Yönetici yorumu"
            value={comment}
            onChange={(event) => setComment(event.target.value)}
          />
          <Button
            size="sm"
            onClick={() =>
              onPatch(
                {
                  score: score === "" ? null : Math.max(0, Math.min(100, Math.round(Number(score)))),
                  managerComment: comment,
                },
                "Gelişim hedefi puanlandı.",
              )
            }
          >
            Puanla
          </Button>
        </div>
      ) : (
        goal.managerComment && (
          <p className="mt-2 rounded-md bg-emerald-50 px-2.5 py-1.5 text-xs dark:bg-emerald-950/30">
            <span className="font-medium">Yönetici:</span> {goal.managerComment}
          </p>
        )
      )}
    </li>
  );
}
