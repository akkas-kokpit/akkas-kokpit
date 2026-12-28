"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { fetchDisabilityStatus, formatAmount, type DisabilityStatus } from "@/lib/payroll";

import { errorText, Notice } from "./payroll-shared";

const DEGREE = ["—", "1. derece (%80+)", "2. derece (%60–79)", "3. derece (%40–59)"];
const trDay = (iso: string | null) => (iso ? iso.split("-").reverse().join(".") : "—");

/**
 * Personel Parametreleri (GENEL tanım) → AGİ, Sakatlık sekmesinin altında: bugünkü
 * engelli çalıştırma durumu. Oran, eşik ve ceza kayıtlı parametreden okunur;
 * parametre değiştirilip kaydedilince tablo yenilenir.
 */
export function EngelliDurumu() {
  const [data, setData] = useState<DisabilityStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchDisabilityStatus()
      .then(setData)
      .catch((err) => setError(errorText(err)));
  }, []);

  const missingTotal = data?.quota.reduce((t, q) => t + q.missing, 0) ?? 0;
  const warned = data?.people.filter((p) => p.warnings.length > 0).length ?? 0;

  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-[13px] font-medium">Engelli çalıştırma durumu (bugün, kayıtlı parametreye göre)</h3>

      {error && <Notice tone="error">{error}</Notice>}
      {data && missingTotal > 0 && (
        <Notice tone="error">
          Kontenjanda {missingTotal} engelli eksik.{" "}
          {data.penaltyPerPerson
            ? `Eksik her kişi ve her ay için ${formatAmount(data.penaltyPerPerson)} TL idari para cezası uygulanır.`
            : "Eksik her kişi ve her ay için idari para cezası uygulanır."}
        </Notice>
      )}
      {data && warned > 0 && <Notice tone="info">{warned} engelli çalışanda kontrol edilmesi gereken bilgi var (aşağıda).</Notice>}

      <section className="flex flex-col gap-2 rounded-md border border-border p-3">
        <h4 className="text-[13px] font-medium">Kontenjan (İş Kanunu md. 30)</h4>
        <p className="text-xs text-muted-foreground">
          Aynı ilde {data?.threshold ?? 50} ve daha fazla işçi çalıştıran özel sektör işvereni, işçilerinin %
          {String(Math.round((data?.rate ?? 0.03) * 10000) / 100).replace(".", ",")} kadar engelli çalıştırır (oran, eşik ve ceza yukarıdaki
          alanlardan; firmaya özel tanım varsa o firmada onunki geçerli). Yarımdan az kesir atılır, yarım ve fazlası tama
          yuvarlanır. İl, kişinin SGK işyeri sicil numarasından bulunur; süreli raporu bitmiş olanlar sayılmaz.
        </p>
        <div className="overflow-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="px-3 py-2 text-left font-medium">Firma</th>
                <th className="px-3 py-2 text-left font-medium">İl</th>
                <th className="px-3 py-2 text-right font-medium">İşçi</th>
                <th className="px-3 py-2 text-right font-medium">Zorunlu engelli</th>
                <th className="px-3 py-2 text-right font-medium">Çalışan engelli</th>
                <th className="px-3 py-2 text-right font-medium">Eksik</th>
                <th className="px-3 py-2 text-right font-medium">Aylık ceza riski</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {!data && !error && (
                <tr>
                  <td colSpan={7} className="px-3 py-4 text-center text-muted-foreground">
                    Yükleniyor…
                  </td>
                </tr>
              )}
              {data?.quota.map((q) => (
                <tr key={`${q.company}-${q.provinceCode}`} className="border-t border-border/60">
                  <td className="px-3 py-1.5">{q.company ?? "Firması girilmemiş"}</td>
                  <td className="px-3 py-1.5">{q.province ?? (q.provinceCode ? `İl ${q.provinceCode}` : "SGK işyeri yok")}</td>
                  <td className="px-3 py-1.5 text-right">{q.workers}</td>
                  <td className="px-3 py-1.5 text-right" title={`%${q.percent}, ${q.threshold}+ işçi`}>{q.workers < q.threshold ? `— (${q.threshold} altı)` : q.required}</td>
                  <td className="px-3 py-1.5 text-right">{q.disabled}</td>
                  <td className={`px-3 py-1.5 text-right ${q.missing > 0 ? "font-semibold text-red-600 dark:text-red-400" : ""}`}>
                    {q.missing || "—"}
                  </td>
                  <td className="px-3 py-1.5 text-right">{q.monthlyPenalty ? `${formatAmount(q.monthlyPenalty)} TL` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-2 rounded-md border border-border p-3">
        <h4 className="text-[13px] font-medium">Engelli çalışanlar</h4>
        <p className="text-xs text-muted-foreground">
          Oran, rapor tarihleri ve yakın bilgisi <b>Personel Kartı</b>&apos;ndan; kanun no <b>Ücret Kartları</b>&apos;ndan girilir. Engellilik
          indirimi gelir vergisi matrahından düşer (2026: 1. derece 12.000, 2. derece 7.000, 3. derece 3.000 TL/ay; Personel
          Parametreleri). Kanun no 14857 seçilirse SGK işveren payı, prime esas kazanç alt sınırı üzerinden teşvikle karşılanır.
        </p>
        <div className="overflow-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="px-3 py-2 text-left font-medium">Sicil</th>
                <th className="px-3 py-2 text-left font-medium">Adı Soyadı</th>
                <th className="px-3 py-2 text-left font-medium">Firma / il</th>
                <th className="px-3 py-2 text-left font-medium">Derece</th>
                <th className="px-3 py-2 text-left font-medium">Rapor</th>
                <th className="px-3 py-2 text-left font-medium">İndirim</th>
                <th className="px-3 py-2 text-left font-medium">Kanun</th>
                <th className="px-3 py-2 text-left font-medium">Kontrol</th>
              </tr>
            </thead>
            <tbody>
              {data && data.people.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-4 text-center text-muted-foreground">
                    Engelli olarak girilmiş çalışan yok.
                  </td>
                </tr>
              )}
              {data?.people.map((p) => (
                <tr key={p.userId} className="border-t border-border/60 align-top">
                  <td className="px-3 py-1.5 font-mono text-xs">{p.sicilNo}</td>
                  <td className="px-3 py-1.5">
                    <Link href={`/bordrolama/personel/${p.userId}`} className="underline-offset-2 hover:underline">
                      {p.name}
                    </Link>
                  </td>
                  <td className="px-3 py-1.5 text-xs">{[p.company, p.province].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="px-3 py-1.5 text-xs">
                    {DEGREE[p.degree]}
                    {p.rate != null ? ` · %${p.rate}` : ""}
                  </td>
                  <td className="px-3 py-1.5 text-xs">
                    {trDay(p.reportDate)}
                    {p.reportUntil ? ` → ${trDay(p.reportUntil)}` : p.reportDate ? " · süresiz" : ""}
                  </td>
                  <td className="px-3 py-1.5 text-xs">{p.applyDeduction ? "Uygulanıyor" : "Kapalı"}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{p.kanunNo ?? "—"}</td>
                  <td className="px-3 py-1.5 text-xs">
                    {p.warnings.length === 0 ? (
                      <span className="text-emerald-700 dark:text-emerald-300">Tamam</span>
                    ) : (
                      <ul className="list-disc pl-4 text-amber-700 dark:text-amber-300">
                        {p.warnings.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {data && data.dependents.length > 0 && (
        <section className="flex flex-col gap-2 rounded-md border border-border p-3">
          <h4 className="text-[13px] font-medium">Engelli yakını için indirim alanlar</h4>
          <p className="text-xs text-muted-foreground">
            Bakmakla yükümlü olduğu engelli yakını bulunan çalışanın ücretinden de o yakının derecesine göre engellilik indirimi
            düşülür. Belge (sağlık kurulu raporu ve bakmakla yükümlülük) çalışanın dosyasında bulunmalı.
          </p>
          <ul className="text-sm">
            {data.dependents.map((d) => (
              <li key={d.userId} className="flex gap-3 border-t border-border/60 py-1.5">
                <span className="font-mono text-xs">{d.sicilNo}</span>
                <span>{d.name}</span>
                <span className="text-xs text-muted-foreground">{DEGREE[d.degree]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data && data.childCare.length > 0 && (
        <section className="flex flex-col gap-2 rounded-md border border-border p-3">
          <h4 className="text-[13px] font-medium">Engelli / süreğen hastalıklı çocuk izni ({new Date().getFullYear()})</h4>
          <p className="text-xs text-muted-foreground">
            En az %70 engelli ya da süreğen hastalığı olan çocuğun tedavisi için, hastalık raporuyla yılda {data.childCareLimit} güne kadar
            ücretli izin (İş K. ek md. 2). Hak Personel Kartı&apos;ndan işaretlenir; kullanılan gün puantajlardan sayılır.
          </p>
          <ul className="text-sm">
            {data.childCare.map((c) => (
              <li key={c.userId} className="flex flex-wrap gap-x-3 border-t border-border/60 py-1.5">
                <span className="font-mono text-xs">{c.sicilNo}</span>
                <Link href={`/bordrolama/personel/${c.userId}`} className="underline-offset-2 hover:underline">
                  {c.name}
                </Link>
                <span className="text-xs tabular-nums text-muted-foreground">
                  kullanılan {c.used.toLocaleString("tr-TR")} · kalan {c.remaining.toLocaleString("tr-TR")} gün
                </span>
                {c.warnings.map((w) => (
                  <span key={w} className="text-xs text-amber-700 dark:text-amber-300">{w}</span>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-1 rounded-md border border-border p-3 text-xs text-muted-foreground">
        <h4 className="text-[13px] font-medium text-foreground">Çalışma koşulları</h4>
        <p>
          Engelli çalışanlar için İş Kanunu&apos;nda ayrı bir çalışma süresi yoktur; günlük ve haftalık süreler diğer çalışanlarla aynıdır.
          İşe alım, ücret, çalışma süreleri ve koşullarında engelliliğe dayalı ayrımcılık yapılamaz; işe ve işyerine uygun düzenleme
          yapılmalıdır. Sağlık durumuna uygun olmayan fazla çalışma ve gece çalışması yaptırılmamalı; puantajda bu kişilerin fazla
          mesaisini kontrol edin.
        </p>
      </section>
    </div>
  );
}
