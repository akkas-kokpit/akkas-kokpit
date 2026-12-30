"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { ClipboardPaste, Copy, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { KvkCell } from "@/lib/kvk-calendar";
import { cn } from "@/lib/utils";

import { isgCalendarZoom } from "../isg/isg-shared";

/**
 * Tarih bandının sağındaki düğme (Akkaş İSG'deki gibi): günün firmaları seçilip
 * kopyalanır ya da taşınır; başka günde aynı düğme "yapıştır" olur.
 */
export function KvkDayMenu({
  cells,
  source,
  onTake,
  onPaste,
  onRelease,
}: {
  /** Günün yazılı hücreleri */
  cells: KvkCell[];
  /** Kopyalanan ya da taşınacak gün bu */
  source: boolean;
  onTake: (cells: KvkCell[], move: boolean) => void;
  /** Yapıştırılmayı bekleyen gün varsa */
  onPaste?: () => void;
  onRelease: () => void;
}) {
  const [picker, setPicker] = useState<{
    top?: number;
    bottom?: number;
    right: number;
  } | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const close = () => setPicker(null);

  if (!source && !onPaste && cells.length === 0) return null;

  const label = source
    ? "Vazgeç"
    : onPaste
      ? "Buraya yapıştır"
      : "Günü kopyala ya da taşı";
  const Icon = source ? X : onPaste ? ClipboardPaste : Copy;
  const take = (move: boolean) => {
    onTake(
      cells.filter((cell) => chosen.has(cell.row)),
      move,
    );
    close();
  };

  return (
    <>
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={(event) => {
          if (source) return onRelease();
          if (onPaste) return onPaste();
          const rect = event.currentTarget.getBoundingClientRect();
          const zoom = isgCalendarZoom();
          setChosen(new Set(cells.map((cell) => cell.row)));
          setPicker({
            // Gün ekranın altındaysa liste yukarı doğru açılır
            ...(rect.bottom > window.innerHeight * 0.55
              ? { bottom: (window.innerHeight - rect.top + 2) / zoom }
              : { top: (rect.bottom + 2) / zoom }),
            right: Math.max(8, (window.innerWidth - rect.right) / zoom),
          });
        }}
        className={cn(
          "absolute inset-y-0 right-0 flex cursor-pointer items-center px-2 text-white",
          source
            ? "bg-red-700 hover:bg-red-600"
            : onPaste
              ? "bg-teal-500 hover:bg-teal-400"
              : "text-white/85 hover:bg-white/20 hover:text-white",
        )}
      >
        <Icon className="size-4" aria-hidden />
      </button>
      {picker &&
        createPortal(
          <div style={{ zoom: isgCalendarZoom() }}>
            <div className="fixed inset-0 z-40" onClick={close} aria-hidden />
            <div
              role="dialog"
              aria-label="Günü kopyala ya da taşı"
              style={picker}
              onKeyDown={(event) => event.key === "Escape" && close()}
              className="fixed z-50 flex w-64 flex-col gap-1 rounded-md border border-border bg-card p-2 text-sm text-foreground shadow-lg"
            >
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="font-semibold">Firmaları seçin</span>
                <button
                  type="button"
                  className="cursor-pointer text-muted-foreground hover:text-foreground hover:underline"
                  onClick={() =>
                    setChosen(
                      chosen.size === cells.length
                        ? new Set()
                        : new Set(cells.map((cell) => cell.row)),
                    )
                  }
                >
                  {chosen.size === cells.length ? "Hiçbiri" : "Tümü"}
                </button>
              </div>
              <ul className="flex max-h-[min(16rem,40dvh)] flex-col overflow-y-auto">
                {cells.map((cell) => (
                  <li key={cell.row}>
                    <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 hover:bg-muted pointer-coarse:py-2.5">
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-teal-700"
                        checked={chosen.has(cell.row)}
                        onChange={() => {
                          const next = new Set(chosen);
                          if (!next.delete(cell.row)) next.add(cell.row);
                          setChosen(next);
                        }}
                      />
                      <span className="truncate">{cell.text}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="flex gap-1 pt-1">
                <Button
                  size="sm"
                  className="flex-1"
                  autoFocus
                  disabled={chosen.size === 0}
                  onClick={() => take(false)}
                >
                  Kopyala ({chosen.size})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1"
                  title="Yapıştırınca bu günden kalkar"
                  disabled={chosen.size === 0}
                  onClick={() => take(true)}
                >
                  Taşı ({chosen.size})
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
