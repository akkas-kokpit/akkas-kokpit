"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Takvimde yapılan bir işlem ve tersi. Fonksiyonlar yalnız sunucuya yazar;
 * ekran iş bitince yeniden okunur.
 */
export type IsgHistoryInput = {
  /** Düğmenin ipucunda ve bildirimde: "SEÇ taşındı: 5 Ocak → 8 Ocak" */
  label: string;
  /** İşlemden önceki ve sonraki kaydın ayı: geri / ileri alınca o ay açılır */
  months: { before: string; after: string };
  undo: () => Promise<unknown>;
  /** null: yeniden yapılamaz (Excel yüklemesi) */
  redo: (() => Promise<unknown>) | null;
  /** Aya toplu eklenen kayıtlar (kopya / Excel) */
  bulk?: boolean;
};

export type IsgHistoryStep = IsgHistoryInput & { id: number; expertId: number };

type Stacks = { past: IsgHistoryStep[]; future: IsgHistoryStep[] };

const LIMIT = 50;

/**
 * Takvimin geri / ileri alma geçmişi. Her uzmanın geçmişi ayrıdır; sayfa
 * yenilenince boşalır.
 */
export function useIsgHistory(
  expertId: number | null,
  handlers: {
    onDone: (step: IsgHistoryStep, direction: "undo" | "redo") => void;
    onError: (error: unknown) => void;
  },
) {
  const stacks = useRef<Stacks>({ past: [], future: [] });
  const [view, setView] = useState<Stacks>({ past: [], future: [] });
  const [busy, setBusy] = useState(false);
  const nextId = useRef(0);
  // Arka arkaya basılan Ctrl+Z'ler sırayla işlensin
  const queue = useRef<Promise<void>>(Promise.resolve());
  // Silinip geri gelen kaydın numarası değişir: eski numara yenisine bağlanır
  const aliases = useRef(new Map<string, number>());
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });

  const commit = useCallback((next: Stacks) => {
    stacks.current = next;
    setView(next);
  }, []);

  const resolveId = useCallback((kind: "entry" | "note", id: number) => {
    let current = id;
    for (;;) {
      const next = aliases.current.get(`${kind}:${current}`);
      if (next === undefined) return current;
      current = next;
    }
  }, []);

  const replaceId = useCallback(
    (kind: "entry" | "note", id: number, created: number) => {
      const current = resolveId(kind, id);
      if (current !== created)
        aliases.current.set(`${kind}:${current}`, created);
    },
    [resolveId],
  );

  const record = useCallback(
    (owner: number, input: IsgHistoryInput) => {
      const id = ++nextId.current;
      const { past, future } = stacks.current;
      commit({
        past: [...past, { ...input, id, expertId: owner }].slice(-LIMIT),
        future: future.filter((step) => step.expertId !== owner),
      });
      return id;
    },
    [commit],
  );

  const run = useCallback(
    (direction: "undo" | "redo", owner: number | null, stepId?: number) => {
      queue.current = queue.current.then(async () => {
        const from = stacks.current[direction === "undo" ? "past" : "future"];
        const step = from.findLast((item) =>
          stepId ? item.id === stepId : item.expertId === owner,
        );
        const action = step && (direction === "undo" ? step.undo : step.redo);
        if (!step || !action) return;
        // Bildirimdeki "Geri al" ortadan bir adımı da geri alabilir
        const last =
          from.findLast((item) => item.expertId === step.expertId) === step;
        setBusy(true);
        let done = false;
        try {
          await action();
          done = true;
        } catch (error) {
          latest.current.onError(error);
        }
        const without = (list: IsgHistoryStep[]) =>
          list.filter((item) => item.id !== step.id);
        const { past, future } = stacks.current;
        if (direction === "undo") {
          commit({
            past: without(past),
            future:
              done && last && step.redo
                ? [...future, step]
                : future.filter((item) => item.expertId !== step.expertId),
          });
        } else {
          commit({
            past: done ? [...past, step] : past,
            future: done
              ? without(future)
              : future.filter((item) => item.expertId !== step.expertId),
          });
        }
        setBusy(false);
        if (done) latest.current.onDone(step, direction);
      });
      return queue.current;
    },
    [commit],
  );

  /** Başka yoldan geri alınan toplu işlem geçmişten düşer */
  const dropBulk = useCallback(
    (owner: number, month: string) =>
      commit({
        past: stacks.current.past.filter(
          (step) =>
            !(
              step.bulk &&
              step.expertId === owner &&
              step.months.after === month
            ),
        ),
        future: stacks.current.future.filter((step) => step.expertId !== owner),
      }),
    [commit],
  );

  const lastOf = (list: IsgHistoryStep[]) =>
    list.findLast((step) => step.expertId === expertId) ?? null;

  return {
    busy,
    lastDone: lastOf(view.past),
    lastUndone: lastOf(view.future),
    record,
    dropBulk,
    resolveId,
    replaceId,
    undo: () => run("undo", expertId),
    redo: () => run("redo", expertId),
    undoStep: (id: number) => run("undo", null, id),
  };
}
