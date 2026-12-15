"use client";

import { useState } from "react";
import { Pencil, StickyNote, Trash2 } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import { formatDateTime, type FirmNote } from "@/lib/receivables";

import { ConfirmDialog } from "../../confirm-dialog";

/**
 * Firmaya serbest not: görüşme özeti, ödeme planı… En yeni üstte. Yazan düzeltir;
 * yazan ya da "Tüm tahsilatları gör" yetkisi olan siler.
 */
export function NotesSection({
  notes,
  busy,
  canDeleteAll,
  onAdd,
  onUpdate,
  onDelete,
}: {
  notes: FirmNote[];
  busy: boolean;
  canDeleteAll: boolean;
  onAdd: (text: string) => Promise<boolean>;
  onUpdate: (id: number, text: string) => Promise<boolean>;
  onDelete: (id: number) => Promise<boolean>;
}) {
  const user = useSessionUser() as { id?: number };
  const meId = typeof user.id === "number" ? user.id : null;
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);

  return (
    <section className="flex flex-col gap-3" aria-labelledby="notes-title">
      <h3 id="notes-title" className="flex items-center gap-1.5 text-xs font-semibold">
        <StickyNote className="size-3.5" aria-hidden />
        Notlar
      </h3>
      <form
        className="flex flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (text.trim() && (await onAdd(text))) setText("");
        }}
      >
        <label className="sr-only" htmlFor="firm-note">
          Yeni not
        </label>
        <textarea
          id="firm-note"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={4000}
          rows={3}
          placeholder="ör. Muhasebeden Elif Hanım'la görüşüldü, ay sonunda iki taksitle ödeyecek."
          className="w-full resize-y rounded-md border border-input bg-background px-2.5 py-2 text-xs"
        />
        <Button type="submit" className="h-8 w-fit px-3 text-xs" disabled={busy || !text.trim()}>
          Not ekle
        </Button>
      </form>

      {notes.length === 0 ? (
        <p className="text-xs text-muted-foreground">Henüz not yazılmadı.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {notes.map((n) => {
            const mine = meId !== null && n.userId === meId;
            return (
              <li key={n.id} className="rounded-lg border border-border bg-amber-50/40 px-3 py-2 text-xs">
                {editing?.id === n.id ? (
                  <form
                    className="flex flex-col gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (editing.text.trim() && (await onUpdate(n.id, editing.text))) setEditing(null);
                    }}
                  >
                    <label className="sr-only" htmlFor={`note-${n.id}`}>
                      Notu düzelt
                    </label>
                    <textarea
                      id={`note-${n.id}`}
                      value={editing.text}
                      onChange={(e) => setEditing({ id: n.id, text: e.target.value })}
                      maxLength={4000}
                      rows={3}
                      autoFocus
                      className="w-full resize-y rounded-md border border-input bg-background px-2.5 py-2 text-xs"
                    />
                    <div className="flex gap-1.5">
                      <Button type="submit" className="h-7 px-3 text-xs" disabled={busy}>
                        Kaydet
                      </Button>
                      <Button type="button" variant="outline" className="h-7 px-3 text-xs" onClick={() => setEditing(null)}>
                        Vazgeç
                      </Button>
                    </div>
                  </form>
                ) : (
                  <>
                    <p className="whitespace-pre-wrap break-words">{n.text}</p>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>
                        {n.user ?? "—"} · {formatDateTime(n.createdAt)}
                        {n.edited && " · düzeltildi"}
                      </span>
                      <span className="ml-auto flex gap-1">
                        {mine && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setEditing({ id: n.id, text: n.text })}
                            aria-label="Notu düzelt"
                            className="rounded p-1 hover:bg-muted hover:text-foreground"
                          >
                            <Pencil className="size-3.5" aria-hidden />
                          </button>
                        )}
                        {(mine || canDeleteAll) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setDeleting(n.id)}
                            aria-label="Notu sil"
                            className="rounded p-1 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="size-3.5" aria-hidden />
                          </button>
                        )}
                      </span>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={deleting !== null}
        title="Not silinsin mi?"
        confirmLabel="Sil"
        tone="danger"
        isBusy={busy}
        onConfirm={async () => {
          if (deleting !== null && (await onDelete(deleting))) setDeleting(null);
        }}
        onCancel={() => setDeleting(null)}
      >
        Not firmadan kaldırılır.
      </ConfirmDialog>
    </section>
  );
}
