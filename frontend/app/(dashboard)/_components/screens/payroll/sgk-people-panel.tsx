"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Save, Search } from "lucide-react";

import { PayrollSidePanel as SidePanel } from "./payroll-side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  fetchSgkPeople,
  saveSgkPerson,
  workplaceLabel,
  type SgkOption,
  type SgkPerson,
  type SgkPersonInput,
  type SgkWorkplace,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { errorText, Notice, selectClass } from "./payroll-shared";

/** İŞKUR meslek kodu: 4 rakam, nokta, 2 rakam */
const PROFESSION_CODE = /^\d{4}\.\d{2}$/;

const inputOf = (p: SgkPerson): SgkPersonInput => ({
  workplaceId: p.workplaceId,
  belgeTuru: p.belgeTuru,
  kanunNo: p.kanunNo,
  professionCode: p.professionCode,
});

/**
 * Personel SGK Bilgileri: e-bildirgeye giren kişi bilgileri (SGK işyeri, belge türü,
 * kanun no, İŞKUR meslek kodu). Personel Kartı'ndan ayrı tutulur. Boş bırakılan alan
 * varsayılan kurala göre dolar (gri yazıyla gösterilir).
 */
export function SgkPeoplePanel({
  workplaces,
  initialFilter = "all",
  onClose,
  onChanged,
}: {
  workplaces: SgkWorkplace[];
  initialFilter?: "all" | "missing";
  onClose: () => void;
  onChanged: () => void;
}) {
  const [people, setPeople] = useState<SgkPerson[] | null>(null);
  const [belgeTurleri, setBelgeTurleri] = useState<SgkOption[]>([]);
  const [kanunlar, setKanunlar] = useState<SgkOption[]>([]);
  const [edits, setEdits] = useState<Record<number, SgkPersonInput>>({});
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(initialFilter);
  const [showPassive, setShowPassive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await fetchSgkPeople();
      setPeople(result.people);
      setBelgeTurleri(result.belgeTurleri);
      setKanunlar(result.kanunlar);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const label = (id: number | null) => {
    const w = workplaces.find((item) => item.id === id);
    return w ? workplaceLabel(w) : null;
  };
  const valueOf = (p: SgkPerson) => edits[p.userId] ?? inputOf(p);
  /** Eksik: KAYITLI değere göre (yazılan ama kaydedilmeyen değer satırı süzgeçten düşürmesin) */
  const missing = (p: SgkPerson) => {
    const v = inputOf(p);
    return !v.professionCode || (v.workplaceId === null && p.defaults.workplaceId === null);
  };

  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr");
    return (people ?? []).filter(
      (p) =>
        (showPassive || p.isActive) &&
        // Düzenlenmekte olan satır süzgeçten bağımsız görünür kalır: Kaydet düğmesi kaybolmasın
        (filter === "all" || missing(p) || Boolean(edits[p.userId])) &&
        (!q || `${p.sicilNo} ${p.firstName} ${p.lastName} ${p.company ?? ""}`.toLocaleLowerCase("tr").includes(q)),
    );
  }, [people, query, filter, showPassive, edits]);

  const change = (p: SgkPerson, patch: Partial<SgkPersonInput>) =>
    setEdits((current) => ({ ...current, [p.userId]: { ...valueOf(p), ...patch } }));

  async function save(p: SgkPerson) {
    const body = edits[p.userId];
    if (!body) return;
    if (body.professionCode && !PROFESSION_CODE.test(body.professionCode)) {
      setError(`${p.firstName} ${p.lastName}: meslek kodu İŞKUR biçiminde olmalı (ör. 7233.07).`);
      return;
    }
    setSaving(p.userId);
    setError(null);
    try {
      await saveSgkPerson(p.userId, body);
      setEdits((current) => {
        const next = { ...current };
        delete next[p.userId];
        return next;
      });
      await load();
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(null);
    }
  }

  const dirtyCount = Object.keys(edits).length;
  const activeWorkplaces = workplaces.filter((w) => w.isActive);

  return (
    <SidePanel label="Personel SGK bilgileri" onClose={onClose}>
      <div className="flex flex-col gap-3 p-5">
        <div>
          <h2 className="text-lg font-semibold">Personel SGK bilgileri</h2>
          <p className="text-sm text-muted-foreground">
            Belgeye giren kişi bilgileri. Boş bırakılan alan gri yazılan varsayılanla dolar: işyeri firmasının tek işyerinden, belge türü
            sigorta grubundan, kanun no ücret kartındaki hazine indiriminden. İlk soyadı Kişi Kartı&apos;ndaki kızlık soyadıdır.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Sicil, ad, firma ara" className="w-56 pl-8" />
          </label>
          <select className={cn(selectClass, "w-auto")} value={filter} onChange={(e) => setFilter(e.target.value as "all" | "missing")}>
            <option value="all">Tüm kişiler</option>
            <option value="missing">Eksiği olanlar (meslek kodu / işyeri)</option>
          </select>
          <label className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" className="size-4 accent-teal-600" checked={showPassive} onChange={(e) => setShowPassive(e.target.checked)} />
            Pasifleri de göster
          </label>
          <span className="ml-auto text-xs text-muted-foreground">{rows.length} kişi</span>
        </div>

        {error && <Notice tone="error">{error}</Notice>}
        {dirtyCount > 0 && <Notice tone="info">{dirtyCount} kişide kaydedilmemiş değişiklik var: satırdaki Kaydet ile kaydedin.</Notice>}

        <div className="max-h-[65vh] overflow-auto rounded-xl border border-border">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="sticky top-0 z-10 bg-muted">
              <tr className="text-left text-xs text-muted-foreground">
                <th className="px-2 py-1.5 font-medium">Sicil</th>
                <th className="px-2 py-1.5 font-medium">Adı Soyadı</th>
                <th className="px-2 py-1.5 font-medium">SGK İşyeri</th>
                <th className="px-2 py-1.5 font-medium">Belge Türü</th>
                <th className="px-2 py-1.5 font-medium">Kanun No</th>
                <th className="px-2 py-1.5 font-medium">Meslek Kodu</th>
                <th className="px-2 py-1.5" />
              </tr>
            </thead>
            <tbody>
              {people === null ? (
                <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">Yükleniyor…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">Bu süzgece uyan kişi yok.</td></tr>
              ) : (
                rows.map((p) => {
                  const v = valueOf(p);
                  const dirty = Boolean(edits[p.userId]);
                  const autoWorkplace = label(p.defaults.workplaceId);
                  const badCode = Boolean(v.professionCode && !PROFESSION_CODE.test(v.professionCode));
                  return (
                    <tr key={p.userId} className={cn("border-b border-border/50 align-top", dirty && "bg-amber-500/5", !p.isActive && "text-muted-foreground")}>
                      <td className="px-2 py-1.5 tabular-nums">{p.sicilNo}</td>
                      <td className="px-2 py-1.5">
                        {p.firstName} {p.lastName}
                        <div className="text-xs text-muted-foreground">
                          {[p.company, p.maidenName ? `ilk soyadı ${p.maidenName}` : null, p.isActive ? null : "pasif"].filter(Boolean).join(" · ")}
                        </div>
                      </td>
                      <td className="px-2 py-1.5">
                        <select
                          className={cn(selectClass, "min-w-40", v.workplaceId === null && !autoWorkplace && "border-amber-500")}
                          value={v.workplaceId ?? ""}
                          onChange={(e) => change(p, { workplaceId: e.target.value ? Number(e.target.value) : null })}
                        >
                          <option value="">{autoWorkplace ? `Otomatik: ${autoWorkplace}` : "Bulunamadı: seçin"}</option>
                          {activeWorkplaces.map((w) => <option key={w.id} value={w.id}>{workplaceLabel(w)}</option>)}
                        </select>
                      </td>
                      <td className="px-2 py-1.5">
                        <select className={cn(selectClass, "min-w-40")} value={v.belgeTuru ?? ""} onChange={(e) => change(p, { belgeTuru: e.target.value || null })}>
                          <option value="">Sigorta grubundan: {p.defaults.belgeTuru}</option>
                          {belgeTurleri.map(({ code, name }) => <option key={code} value={code}>{code} · {name}</option>)}
                        </select>
                      </td>
                      <td className="px-2 py-1.5">
                        <select className={cn(selectClass, "min-w-40")} value={v.kanunNo ?? ""} onChange={(e) => change(p, { kanunNo: e.target.value || null })}>
                          <option value="">Ücret kartından: {p.defaults.kanunNo}</option>
                          {kanunlar.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
                        </select>
                        {v.kanunNo && !["00000", "05510"].includes(v.kanunNo) && (
                          <div className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">Teşvik indirimi hesaplanmaz</div>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          value={v.professionCode ?? ""}
                          onChange={(e) => change(p, { professionCode: e.target.value.trim() || null })}
                          placeholder="____.__"
                          maxLength={7}
                          className={cn("h-8 w-24 font-mono", (badCode || !v.professionCode) && "border-amber-500")}
                        />
                        {badCode && <div className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">ör. 7233.07</div>}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <Button size="sm" disabled={!dirty || saving === p.userId} onClick={() => void save(p)}>
                          <Save aria-hidden />
                          Kaydet
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>Kapat</Button>
        </div>
      </div>
    </SidePanel>
  );
}
