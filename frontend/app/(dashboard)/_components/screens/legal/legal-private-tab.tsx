"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Lock, Plus, Search } from "lucide-react";

import {
  fetchLegalCases,
  fetchLegalPrivateOptions,
  ownerName,
  type LegalCase,
  type LegalPrivateOptions,
  typedNames,
} from "@/lib/legal";
import { cn } from "@/lib/utils";

import { buttonClass, inputClass, primaryButtonClass } from "@/app/(dashboard)/_components/assets/asset-ui";

import { LegalCaseDialog } from "./legal-case-dialog";
import { LegalCasesTable } from "./legal-cases-table";
import { readableError, type NotifyFn } from "./legal-ui";

/**
 * Özel Dosyalar: müşterilerin özel dosyaları (miras davası gibi). Backend yalnızca
 * avukatı (eski kayıtta muhatabı) olunan dosyaları gönderir; "herkesinkini gör ve yönet" izni
 * olan hepsini görür. Dosyayı davanın avukatı ekler.
 */
export function LegalPrivateTab({
  canManage,
  canSeeAll,
  notify,
}: {
  canManage: boolean;
  canSeeAll: boolean;
  notify: NotifyFn;
}) {
  const router = useRouter();
  const [cases, setCases] = useState<LegalCase[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  /** Doluysa ekleme penceresi açık */
  const [options, setOptions] = useState<LegalPrivateOptions | null>(null);
  const [opening, setOpening] = useState(false);

  const load = useCallback(async () => {
    try {
      setCases(await fetchLegalCases(true));
      setLoadError(null);
    } catch (error) {
      setLoadError(readableError(error));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function openAdd() {
    setOpening(true);
    try {
      const loaded = await fetchLegalPrivateOptions();
      if (loaded.canChooseLawyer || loaded.ownLawyerId !== null) setOptions(loaded);
      else notify("error", "Özel dosyayı davanın avukatı ekler. Avukat listesinde kaydınız görünmüyor.");
    } catch (error) {
      notify("error", readableError(error));
    } finally {
      setOpening(false);
    }
  }

  if (!cases) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-4 py-12 text-sm">
        {loadError ? (
          <>
            <p className="text-destructive">{loadError}</p>
            <button type="button" className={buttonClass} onClick={() => void load()}>
              Yeniden dene
            </button>
          </>
        ) : (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Yükleniyor…
          </p>
        )}
      </div>
    );
  }

  const query = search.trim().toLocaleLowerCase("tr");
  const matching = cases.filter(
    (item) =>
      !query ||
      [ownerName(item), item.subject, item.counterparty, item.court, item.fileNo, item.lawyer?.name]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("tr")
        .includes(query),
  );
  /** Pasife düşenler en altta */
  const rows = [...matching.filter((item) => !item.isPassive), ...matching.filter((item) => item.isPassive)];

  return (
    <section className="flex flex-col gap-4">
      <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
        <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
        {canSeeAll
          ? "Bütün kişilerin özel dosyalarını görüyorsunuz. Diğer kişiler yalnızca kendi dosyasını görür."
          : "Burada yalnızca avukatı olduğunuz özel dosyalar görünür."}
      </p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="relative min-w-56 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            className={cn(inputClass, "pl-8")}
            placeholder="Muhatap, konu, karşı taraf, dosya no ara"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <span className="text-sm text-muted-foreground">{rows.length} dosya</span>
        {canManage && (
          <button type="button" className={cn(primaryButtonClass, "ml-auto")} disabled={opening} onClick={() => void openAdd()}>
            {opening ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
            Özel dosya ekle
          </button>
        )}
      </div>

      <LegalCasesTable
        isPrivate
        cases={rows}
        emptyText={cases.length > 0 ? "Bu aramaya uyan dosya yok." : "Görebileceğiniz özel dosya yok."}
      />

      {options && (
        <LegalCaseDialog
          item={null}
          privateOptions={options}
          typed={typedNames(cases)}
          onClose={() => setOptions(null)}
          onSaved={(saved) => {
            // Next bu sayfayı arkada açık tutar: geri dönünce pencere açık kalmasın
            setOptions(null);
            void load();
            router.push(`/hukuk/ozel/${saved.id}`);
          }}
        />
      )}
    </section>
  );
}
