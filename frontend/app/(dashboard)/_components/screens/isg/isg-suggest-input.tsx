"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";

import { Check, ChevronDown, Plus } from "lucide-react";

import { cn } from "@/lib/utils";

export type SuggestOption = {
  /** Aynı ad iki kez olabilir; ayırt eden budur */
  id: string | number;
  /** Kutuya yazılacak ad */
  label: string;
  /** Sağda küçük gri yazı: ilçe */
  side?: string;
  /** Unvan: aramaya girer; aynı adlı iki kayıt varsa altında yazar */
  hint?: string;
  /** Seçilemez; sağda nedeni yazar ("bu günde var") */
  blocked?: string;
  /** Üst başlık ("Hekimler"); aynı gruptakiler art arda gelmeli */
  group?: string;
};

const lower = (text: string) => text.trim().toLocaleLowerCase("tr-TR");
const LIST_WIDTH = 256;
/** Küçük ekranda sığmazsa kutunun içinde kayar */
const LIST_HEIGHT = 280;

/**
 * Yazılana uyan öneriler. Kelimesi yazılanla başlayanlar önce ("et" → EGE ET);
 * ortasında geçenler ("METAL") ancak üç harften sonra gelir.
 */
function matching(options: SuggestOption[], text: string): SuggestOption[] {
  const query = lower(text);
  if (!query) return options;
  const groups = [...new Set(options.map((option) => option.group))];
  const rank = (option: SuggestOption) => {
    const name = lower(option.label);
    const hint = lower(option.hint ?? "");
    const starts = (value: string) =>
      value.split(/[\s().,/·-]+/).some((word) => word.startsWith(query)) ||
      ` ${value}`.includes(` ${query}`);
    if (name.startsWith(query)) return 0;
    if (starts(name)) return 1;
    if (starts(hint)) return 2;
    if (query.length > 2 && `${name} ${hint}`.includes(query)) return 3;
    return 9;
  };
  return (
    options
      .map((option) => ({ option, order: rank(option) }))
      .filter(({ order }) => order < 9)
      // Gruplar karışmaz; her grubun içinde en uygun olan üstte
      .sort(
        (a, b) =>
          groups.indexOf(a.option.group) - groups.indexOf(b.option.group) ||
          a.order - b.order,
      )
      .map(({ option }) => option)
  );
}

/** Uyan kısım kalın */
function Highlighted({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLocaleLowerCase("tr-TR").indexOf(query) : -1;
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <strong className="font-bold text-teal-700 dark:text-teal-300">
        {text.slice(at, at + query.length)}
      </strong>
      {text.slice(at + query.length)}
    </>
  );
}

/**
 * Önerili yazı kutusu. Tarayıcının kendi listesi (datalist) yerine: Kokpit
 * görünümünde, kutunun altında açılır. Listede olmayan da yazılabilir.
 * Liste sayfanın ölçeğinden bağımsız, hep okunur boydadır ve yan panellerin
 * üstünde de görünür (popover).
 */
export function SuggestInput({
  value,
  onValueChange,
  options,
  onPick,
  minChars = 0,
  limit,
  busy = false,
  onCreate,
  createLabel,
  arrowClassName,
  wrapperClassName,
  className,
  onKeyDown,
  onFocus,
  onBlur,
  onClick,
  ...props
}: Omit<ComponentProps<"input">, "value" | "onChange" | "list"> & {
  value: string;
  onValueChange: (value: string) => void;
  options: SuggestOption[];
  /** Listeden seçilince; verilmezse yalnız kutuya yazılır */
  onPick?: (option: SuggestOption) => void;
  /** Liste kaç harften sonra açılır (0: kutuya gelince) */
  minChars?: number;
  /** En fazla kaç sonuç görünür; kalanı sayı olarak yazar */
  limit?: number;
  /** Arama sürüyor */
  busy?: boolean;
  /**
   * Verilirse kayıt yalnız bilerek açılır: altta ayrı satır çıkar, Enter
   * seçim yapılmamışsa ilk satırı seçer, kendiliğinden kayıt açmaz.
   */
  onCreate?: (text: string) => void;
  createLabel?: string;
  /** Verilirse sağda listeyi açan ok görünür */
  arrowClassName?: string;
  wrapperClassName?: string;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // Kutuya gelince hepsi, yazmaya başlayınca uyanlar
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(-1);

  const query = typed ? value : "";
  const enough = lower(value).length >= minChars;
  const all = open && enough ? matching(options, query) : [];
  const rows = limit ? all.slice(0, limit) : all;
  const more = all.length - rows.length;
  // Yeni kayıt satırı yalnız hiçbir sonuç yokken çıkar; önerilerle karışmaz
  const canCreate =
    open &&
    enough &&
    !!onCreate &&
    !busy &&
    lower(value).length > 1 &&
    all.length === 0;
  const count = rows.length + (canCreate ? 1 : 0);
  const visible = count > 0 || (open && enough && busy);
  // Unvan yalnız ad tek başına yetmiyorsa yazılır: aynı adlı ikinci firma
  // varsa ya da yazılan adda değil unvanda geçiyorsa
  const seen = new Map<string, number>();
  for (const { label } of rows)
    seen.set(lower(label), (seen.get(lower(label)) ?? 0) + 1);
  const needsHint = ({ label }: SuggestOption) =>
    seen.get(lower(label))! > 1 || !lower(label).includes(lower(query));

  const place = useCallback(() => {
    const input = inputRef.current;
    const list = listRef.current;
    if (!input || !list) return;
    const box = input.getBoundingClientRect();
    if (box.bottom < 0 || box.top > window.innerHeight) {
      setOpen(false);
      return;
    }
    // Sayfa küçültülmüş olsa da liste gerçek boyda
    const scale = input.offsetWidth ? box.width / input.offsetWidth : 1;
    const width = Math.min(
      Math.max(box.width, LIST_WIDTH),
      window.innerWidth - 16,
    );
    const below = window.innerHeight - box.bottom - 12;
    const above = box.top - 12;
    const up =
      below < Math.min(LIST_HEIGHT, list.scrollHeight) && above > below;
    list.style.setProperty("zoom", String(1 / scale));
    list.style.width = `${width}px`;
    list.style.maxHeight = `${Math.min(LIST_HEIGHT, up ? above : below)}px`;
    list.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - width - 8))}px`;
    list.style.top = up ? "auto" : `${box.bottom + 4}px`;
    list.style.bottom = up ? `${window.innerHeight - box.top + 4}px` : "auto";
  }, []);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!visible || !list) return;
    if (!list.matches(":popover-open")) list.showPopover();
    place();
  }, [visible, count, busy, place]);

  useEffect(() => {
    if (!visible) return;
    const move = (event: Event) => {
      if (event.target !== listRef.current) place();
    };
    window.addEventListener("scroll", move, true);
    window.addEventListener("resize", move);
    return () => {
      window.removeEventListener("scroll", move, true);
      window.removeEventListener("resize", move);
    };
  }, [visible, place]);

  const show = () => {
    setTyped(false);
    setActive(-1);
    setOpen(true);
  };
  const create = () => {
    setOpen(false);
    setActive(-1);
    onCreate?.(value.trim());
  };
  const pick = (option: SuggestOption) => {
    if (option.blocked) return;
    onValueChange(option.label);
    setOpen(false);
    setActive(-1);
    onPick?.(option);
  };
  const go = (step: number) => {
    const next =
      active < 0 && step < 0 ? count - 1 : (active + step + count) % count;
    setActive(next);
    listRef.current
      ?.querySelector(`[data-index="${next}"]`)
      ?.scrollIntoView({ block: "nearest" });
  };

  return (
    <span className={cn("relative flex w-full min-w-0", wrapperClassName)}>
      <input
        {...props}
        ref={inputRef}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={visible}
        aria-controls={visible ? id : undefined}
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        value={value}
        className={className}
        onChange={(event) => {
          setTyped(true);
          setActive(-1);
          setOpen(true);
          onValueChange(event.target.value);
        }}
        onFocus={(event) => {
          show();
          onFocus?.(event);
        }}
        onClick={(event) => {
          if (!open) show();
          onClick?.(event);
        }}
        onBlur={(event) => {
          setOpen(false);
          onBlur?.(event);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (count) go(event.key === "ArrowDown" ? 1 : -1);
            else show();
            return;
          }
          if (event.key === "Enter" && count && active >= 0) {
            event.preventDefault();
            if (rows[active]) pick(rows[active]);
            else create();
            return;
          }
          if (event.key === "Enter" && onCreate) {
            event.preventDefault();
            const same = all.filter(
              (option) => lower(option.label) === lower(value),
            );
            if (same.length === 1 && !busy) pick(same[0]);
            else if (count) go(1);
            return;
          }
          if (event.key === "Escape" && visible) {
            // İlk Esc yalnız listeyi kapatır; panel açık kalır
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            return;
          }
          onKeyDown?.(event);
        }}
      />
      {arrowClassName !== undefined && (
        <button
          type="button"
          tabIndex={-1}
          aria-label={`${props["aria-label"] ?? "Seçenek"} listesi`}
          title="Listeden seç"
          disabled={props.disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.stopPropagation();
            if (open) setOpen(false);
            else if (document.activeElement === inputRef.current) show();
            else inputRef.current?.focus();
          }}
          className={cn(
            "absolute inset-y-0 right-0 flex w-8 items-center justify-center text-muted-foreground hover:text-foreground",
            arrowClassName,
          )}
        >
          <ChevronDown className="size-3.5" aria-hidden />
        </button>
      )}
      {visible && (
        <div
          ref={listRef}
          id={id}
          popover="manual"
          role="listbox"
          // Tıklayınca kutu kapanmasın, altındaki güne de basılmasın
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => event.stopPropagation()}
          className="fixed inset-auto m-0 overflow-y-auto overscroll-contain rounded-md border border-border bg-card p-0.5 [scrollbar-width:thin] text-left font-normal text-foreground normal-case shadow-lg"
        >
          {rows.map((option, index) => (
            <div key={option.id}>
              {option.group && option.group !== rows[index - 1]?.group && (
                <p className="px-2 pt-1.5 pb-0.5 text-[11px] font-semibold text-muted-foreground">
                  {option.group}
                </p>
              )}
              <div
                id={`${id}-${index}`}
                data-index={index}
                role="option"
                title={option.hint}
                aria-selected={index === active}
                onMouseMove={() => index !== active && setActive(index)}
                onClick={() => pick(option)}
                aria-disabled={!!option.blocked}
                className={cn(
                  "flex min-h-7 items-center gap-2 rounded px-2 py-1 pointer-coarse:py-2.5",
                  option.blocked ? "opacity-50" : "cursor-pointer",
                  index === active && "bg-teal-50 dark:bg-teal-950",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] leading-tight font-medium">
                    <Highlighted text={option.label} query={lower(query)} />
                  </span>
                  {option.hint && needsHint(option) && (
                    <span className="block truncate text-[11px] leading-tight text-muted-foreground">
                      {option.hint}
                    </span>
                  )}
                </span>
                {(option.blocked ?? option.side) && (
                  <span className="max-w-24 shrink-0 truncate text-[11px] text-muted-foreground">
                    {option.blocked ?? option.side}
                  </span>
                )}
                {!typed && lower(option.label) === lower(value) && (
                  <Check
                    className="size-3.5 shrink-0 text-teal-600"
                    aria-hidden
                  />
                )}
              </div>
            </div>
          ))}
          {busy && (
            <p className="px-2 py-1 text-[11px] text-muted-foreground">
              Aranıyor…
            </p>
          )}
          {!busy && rows.length === 0 && (
            <p className="px-2 py-1 text-[11px] text-muted-foreground">
              Bu adla kayıt bulunamadı.
            </p>
          )}
          {more > 0 && (
            <p className="px-2 py-1 text-[11px] text-muted-foreground">
              {more} sonuç daha var, yazmaya devam edin.
            </p>
          )}
          {canCreate && (
            <div
              id={`${id}-${rows.length}`}
              data-index={rows.length}
              role="option"
              aria-selected={active === rows.length}
              onMouseMove={() =>
                active !== rows.length && setActive(rows.length)
              }
              onClick={create}
              className={cn(
                "mt-0.5 flex cursor-pointer items-center gap-1.5 rounded-b border-t border-border px-2 py-1.5 text-[12px] font-medium text-teal-700 pointer-coarse:py-2.5 dark:text-teal-300",
                active === rows.length && "bg-teal-50 dark:bg-teal-950",
              )}
            >
              <Plus className="size-3 shrink-0" aria-hidden />
              <span className="truncate">
                “{value.trim()}” {createLabel ?? "ekle"}
              </span>
            </div>
          )}
        </div>
      )}
    </span>
  );
}
