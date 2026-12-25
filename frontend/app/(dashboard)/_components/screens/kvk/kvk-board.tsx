"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { KvkExpert, KvkFirm } from "@/lib/kvk";
import { cn } from "@/lib/utils";

import {
  daysText,
  firmPrefix,
  KVK_DOCUMENTS,
  KVK_TONES,
  kvkTone,
  type KvkTone,
} from "./kvk-shared";

type Hover = { firm: KvkFirm; left: number; top: number; above: boolean };

/** Bir sırada en çok bu kadar uzman; fazlası ikinci sıraya geçer ki adlar okunsun */
const EXPERTS_PER_BAND = 10;
/** Az uzman varken kalan yer Excel'deki gibi boş sütunlarla dolar */
const MIN_COLUMNS = 5;

type Column = { id: number | null; name: string };

/**
 * İlk sayfa: Excel'deki TABLO. Uzmanlar yan yana, her birinin altında firma adı,
 * ProKVK ve S sütunları; renkler aynı anlamda. 15-20 uzman iki sıraya bölünür.
 * Firma sürüklenip başka uzmana bırakılır; tıklanınca yan sekmede açılır.
 */
export function KvkBoard({
  experts,
  firms,
  dimmed,
  onOpen,
  onMove,
  onAdd,
}: {
  experts: KvkExpert[];
  firms: KvkFirm[];
  /** Aramaya ya da seçili renge uymayan firma soluk görünür */
  dimmed: (firm: KvkFirm) => boolean;
  onOpen: (id: number) => void;
  onMove: (firm: KvkFirm, expertId: number | null) => void;
  /** Uzmanın altındaki "+ Firma ekle" satırı */
  onAdd: (expertId: number | null) => void;
}) {
  const [hover, setHover] = useState<Hover | null>(null);
  const [dragging, setDragging] = useState<KvkFirm | null>(null);
  const [target, setTarget] = useState<number | null | undefined>(undefined);

  const columns: Column[] = [
    ...(firms.some((firm) => firm.expertId === null)
      ? [{ id: null, name: "Atanmamış" }]
      : []),
    ...experts.filter(
      (expert) =>
        expert.isActive || firms.some((firm) => firm.expertId === expert.id),
    ),
  ];

  const bandCount = Math.ceil(columns.length / EXPERTS_PER_BAND) || 1;
  const perBand = Math.max(MIN_COLUMNS, Math.ceil(columns.length / bandCount));
  const bands = Array.from({ length: bandCount }, (_, index) =>
    columns.slice(index * perBand, (index + 1) * perBand),
  );

  const showHover = (firm: KvkFirm, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const above = rect.bottom + 170 > window.innerHeight;
    setHover({
      firm,
      left: Math.max(8, Math.min(rect.left + 8, window.innerWidth - 288)),
      top: above ? rect.top - 6 : rect.bottom + 6,
      above,
    });
  };

  const cell = (firm: KvkFirm) => (
    <FirmCell
      key={firm.id}
      firm={firm}
      dimmed={dimmed(firm)}
      onOpen={() => {
        setHover(null);
        onOpen(firm.id);
      }}
      onHover={(element) =>
        element && !dragging ? showHover(firm, element) : setHover(null)
      }
      onDrag={(active) => {
        setHover(null);
        setDragging(active ? firm : null);
        if (!active) setTarget(undefined);
      }}
    />
  );

  const column = (item: Column, rows: number) => {
    const own = firms.filter((firm) => firm.expertId === item.id);
    const audit = own.filter((firm) => firm.inAudit);
    const used = own.length + 1 + (audit.length > 0 ? 1 : 0);
    return (
      <div
        key={item.id ?? "none"}
        onDragOver={(event) => {
          if (!dragging || dragging.expertId === item.id) return;
          event.preventDefault();
          setTarget(item.id);
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (dragging && dragging.expertId !== item.id)
            onMove(dragging, item.id);
          setDragging(null);
          setTarget(undefined);
        }}
        className={cn(
          "min-w-0 border-r-2 border-[#5f7a83]",
          dragging && target === item.id && "bg-accent",
        )}
      >
        <HeadRow name={item.name} count={own.length} />
        {own.filter((firm) => !firm.inAudit).map(cell)}
        <AddRow expert={item.name} onClick={() => onAdd(item.id)} />
        {audit.length > 0 && (
          <>
            <HeadRow name="DENETİM SÜRECİNDE" />
            {audit.map(cell)}
          </>
        )}
        {Array.from({ length: Math.max(0, rows - used) }, (_, index) => (
          <EmptyRow key={index} />
        ))}
      </div>
    );
  };

  return (
    <section
      aria-label="Uzmanlar ve firmaları"
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card"
    >
      <div
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-2"
        onScroll={() => setHover(null)}
      >
        {bands.map((band, index) => {
          const rows =
            1 +
            Math.max(
              ...band.map((item) => {
                const own = firms.filter((firm) => firm.expertId === item.id);
                return own.length + (own.some((firm) => firm.inAudit) ? 2 : 0);
              }),
            );
          return (
            <div
              key={index}
              style={{
                gridTemplateColumns: `repeat(${perBand}, minmax(0, 1fr))`,
              }}
              className="grid shrink-0 border-t-2 border-l-2 border-[#5f7a83]"
            >
              {band.map((item) => column(item, rows))}
              {Array.from({ length: perBand - band.length }, (_, blank) => (
                <div
                  key={`blank-${blank}`}
                  className="border-r-2 border-[#5f7a83]"
                >
                  {Array.from({ length: rows + 1 }, (_, row) => (
                    <EmptyRow key={row} />
                  ))}
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-0.5 border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground">
        <span>
          <Swatch className="bg-[#7030a0]" /> ProKVK sözleşmesi alındı
        </span>
        <span>
          <Swatch className="bg-[#e97132]" /> ProKVK taranmışı var, aslı yok
        </span>
        <span>
          <b>X</b> Danışmanlık sözleşmesi geldi
        </span>
        <span>
          <b>*</b> Her ay gidilmeli
        </span>
        <span>
          <b>3, 4, 6</b> 2023, 2024, 2026&apos;da başladı
        </span>
        <span>
          <b>6T</b> Eski müşteri, 2026&apos;da yeniden başladı
        </span>
      </p>
      {hover && createPortal(<HoverCard {...hover} />, document.body)}
    </section>
  );
}

/** Başlık ve firma satırları aynı sütunlara hizalanır: ad, ProKVK, S */
const ROW = "grid h-[19px] grid-cols-[minmax(0,1fr)_20px_14px] text-[11px]";
const LINE = "border-b border-[#5f7a83]/45";

function HeadRow({ name, count }: { name: string; count?: number }) {
  return (
    <div
      className={cn(ROW, "border-b border-[#5f7a83] bg-muted font-semibold")}
    >
      <h2 className="truncate px-1 leading-[18px]" title={name}>
        {name}
        {count !== undefined && (
          <span className="ml-1 font-normal text-muted-foreground">
            ({count})
          </span>
        )}
      </h2>
      <span className="border-l border-[#5f7a83]/45 text-center text-[8px] leading-[18px]">
        PRO
      </span>
      <span className="border-l border-[#5f7a83]/45 text-center text-[10px] leading-[18px]">
        S
      </span>
    </div>
  );
}

/** Firmaların altındaki ilk boş satır: tıklayınca o uzmana firma eklenir */
function AddRow({ expert, onClick }: { expert: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`${expert} için firma ekle`}
      onClick={onClick}
      className={cn(
        ROW,
        LINE,
        "w-full cursor-pointer text-left text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:relative focus-visible:outline-2 focus-visible:outline-foreground",
      )}
    >
      <span className="truncate px-1 leading-[18px]">+ Firma ekle</span>
      <span className="border-l border-[#5f7a83]/45" />
      <span className="border-l border-[#5f7a83]/45" />
    </button>
  );
}

function EmptyRow() {
  return (
    <div aria-hidden className={cn(ROW, LINE)}>
      <span />
      <span className="border-l border-[#5f7a83]/45" />
      <span className="border-l border-[#5f7a83]/45" />
    </div>
  );
}

function Swatch({ className }: { className: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2.5 align-[-1px]", className)}
    />
  );
}

function FirmCell({
  firm,
  dimmed,
  onOpen,
  onHover,
  onDrag,
}: {
  firm: KvkFirm;
  dimmed: boolean;
  onOpen: () => void;
  onHover: (element: HTMLElement | null) => void;
  onDrag: (active: boolean) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);

  return (
    <button
      ref={ref}
      type="button"
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData("text/plain", String(firm.id));
        event.dataTransfer.effectAllowed = "move";
        onDrag(true);
      }}
      onDragEnd={() => onDrag(false)}
      onClick={onOpen}
      onMouseEnter={() => onHover(ref.current)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(ref.current)}
      onBlur={() => onHover(null)}
      className={cn(
        ROW,
        LINE,
        "w-full cursor-pointer text-left hover:brightness-95 focus-visible:relative focus-visible:outline-2 focus-visible:outline-foreground active:cursor-grabbing",
        dimmed && "opacity-20",
      )}
    >
      <span
        className={cn(
          "truncate px-1 leading-[18px] font-medium",
          KVK_TONES[kvkTone(firm)].cell,
        )}
      >
        {[firmPrefix(firm), firm.displayName].filter(Boolean).join(" ")}
      </span>
      <span
        className={cn(
          "border-l border-[#5f7a83]/45 text-center text-[10px] leading-[18px] font-semibold",
          {
            NONE: "",
            COPY: "bg-[#e97132] text-[#0b2a33]",
            ORIGINAL: "bg-[#7030a0] text-white",
          }[firm.prokvkDocument],
        )}
      >
        {{ NONE: "", COPY: "F", ORIGINAL: "A" }[firm.prokvkDocument]}
      </span>
      <span className="border-l border-[#5f7a83]/45 text-center leading-[18px] font-semibold">
        {firm.consultingDocument !== "NONE" && "X"}
      </span>
    </button>
  );
}

function HoverCard({ firm, left, top, above }: Hover) {
  const start = firm.startYear
    ? `Başlangıç: ${firm.startYear}${firm.returning ? " (yeniden başladı)" : ""}`
    : null;
  return (
    <div
      role="tooltip"
      style={{ left, top }}
      className={cn(
        "pointer-events-none fixed z-[110] w-70 rounded-lg bg-[#0b2a33] p-3 text-[13px] leading-snug text-white shadow-lg",
        above && "-translate-y-full",
      )}
    >
      <p className="font-semibold">{firm.displayName}</p>
      <p className="mt-1">{KVK_TONES[kvkTone(firm)].meaning}</p>
      {firm.mustVisitMonthly && <p>Her ay gidilmezse sorun çıkarıyor</p>}
      <p className="mt-1 text-[#d4f1f8]">
        ProKVK sözleşmesi: {KVK_DOCUMENTS[firm.prokvkDocument]}
      </p>
      <p className="text-[#d4f1f8]">
        Danışmanlık sözleşmesi: {KVK_DOCUMENTS[firm.consultingDocument]}
      </p>
      {start && <p className="text-[#d4f1f8]">{start}</p>}
      <p className="mt-1 font-semibold">
        Sözleşme: {daysText(firm.renewal.daysLeft)}
      </p>
    </div>
  );
}

/** Renk süzgeci; aynı zamanda renklerin açıklaması */
export function KvkPill({
  active,
  dot,
  label,
  count,
  title,
  onClick,
}: {
  active: boolean;
  dot: string;
  label: string;
  count: number;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={title}
      onClick={onClick}
      className={cn(
        "flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2 text-xs font-medium transition-colors",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card hover:bg-muted",
        count === 0 && !active && "text-muted-foreground",
      )}
    >
      <span
        aria-hidden
        className={cn("size-2.5 rounded-full border border-foreground/40", dot)}
      />
      {label}
      <span className="tabular-nums opacity-75">{count}</span>
    </button>
  );
}

export type KvkToneFilter = KvkTone | null;
