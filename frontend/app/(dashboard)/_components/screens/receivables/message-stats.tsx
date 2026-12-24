"use client";

import { AlertTriangle, ChevronDown, MessageCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { fetchMessageStats, type MessageStats } from "@/lib/receivables";
import { cn } from "@/lib/utils";

import { useReceivablesLive } from "./live";

/**
 * WhatsApp gönderim sayıları (Genel durum): bugün / bu hafta / bu ay / toplam kaç mesaj gitti,
 * son 30 günde iletilme, okunma ve cevap oranı, son 14 gün gün gün, kim gönderdi, hata nedenleri.
 * "Hatırlatma" = bakiye şablonu; "cevap / dosya" = elle yazılan mesajlar.
 */

const n = (v: number) => v.toLocaleString("tr-TR");
const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

function dayLabel(iso: string) {
  const d = new Date(`${iso}T12:00:00`);
  return {
    short: d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" }),
    week: d.toLocaleDateString("tr-TR", { weekday: "short" }),
    long: d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" }),
  };
}

export function MessageStatsCard({ live }: { live: boolean }) {
  const [stats, setStats] = useState<MessageStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  const load = useCallback(() => {
    fetchMessageStats()
      .then((s) => {
        setStats(s);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Sayılar yüklenemedi."));
  }, []);
  useEffect(load, [load]);
  // Gönderim ya da durum (iletildi / okundu) değişince kendiliğinden yenilenir
  useReceivablesLive(live, (c) => {
    if (c.chat || c.newReply) load();
  });

  if (error) return <p className="rounded-xl border border-border bg-card px-4 py-3 text-xs text-red-700">{error}</p>;
  if (!stats) return <div className="h-10 animate-pulse rounded-xl border border-border bg-card" aria-label="Yükleniyor" />;

  const { periods: p, last30: l, daily } = stats;
  const max = Math.max(1, ...daily.map((d) => d.template + d.manual));
  const today = p.today.template;
  const extra = (v: { manual: number }) => (v.manual > 0 ? ` (+${n(v.manual)} cevap)` : "");

  return (
    <section className="rounded-xl border border-border bg-card px-4 py-2.5 text-xs" aria-label="WhatsApp gönderimleri">
      {/* Tek satır özet: kaç hatırlatma gitti, son 30 günde ne oldu */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="flex items-center gap-1.5 font-semibold">
          <MessageCircle className="size-4 text-emerald-700" aria-hidden />
          WhatsApp
        </span>
        <span title={`Bugün giden bakiye hatırlatması · günlük sınır ${n(stats.dailyLimit)} kişi`}>
          Bugün <b className="tabular-nums">{n(today)}</b>
          <span className="text-muted-foreground"> / {n(stats.dailyLimit)}</span>
          {extra(p.today)}
        </span>
        <span>
          Bu hafta <b className="tabular-nums">{n(p.week.template)}</b>
          {extra(p.week)}
        </span>
        <span>
          Bu ay <b className="tabular-nums">{n(p.month.template)}</b>
          {extra(p.month)}
        </span>
        <span>
          Toplam <b className="tabular-nums">{n(p.total.template)}</b>
          {extra(p.total)}
        </span>
        <span className="hidden h-4 w-px bg-border md:inline-block" aria-hidden />
        <span className="text-muted-foreground" title="Son 30 günde giden bakiye hatırlatmaları">
          Son 30 gün:
        </span>
        <span title="Müşterinin telefonuna ulaştı (okunanlar dahil)">
          iletildi <b>%{pct(l.delivered, l.template)}</b>
        </span>
        <span title="Mavi tik: müşteri mesajı açtı">
          okundu <b>%{pct(l.read, l.template)}</b>
        </span>
        <span title="Hatırlatma giden kişilerden kaçı sonraki 7 gün içinde yazdı (emoji tepkisi hariç)">
          cevap verdi <b>%{pct(l.replied, l.phones)}</b>
        </span>
        {l.failed > 0 && (
          <span className="flex items-center gap-1 font-medium text-amber-800">
            <AlertTriangle className="size-3.5" aria-hidden />
            {n(l.failed)} iletilemedi
          </span>
        )}
        <button
          type="button"
          onClick={() => setMore((v) => !v)}
          aria-expanded={more}
          className="ml-auto flex items-center gap-1 font-medium text-primary hover:underline"
        >
          {more ? "Kısalt" : "Ayrıntılar"}
          <ChevronDown className={cn("size-3.5 transition-transform", more && "rotate-180")} aria-hidden />
        </button>
      </div>

      {more && (
        <div className="mt-3 grid gap-4 border-t border-border pt-3 lg:grid-cols-[1fr_minmax(240px,300px)_minmax(240px,320px)]">
          {/* Son 14 gün */}
          <figure className="flex flex-col gap-1">
            <figcaption className="font-medium">Son 14 gün · günlük gönderim</figcaption>
            <div className="flex h-20 items-end gap-1 border-b border-border pt-3" role="list">
              {daily.map((d) => {
                const total = d.template + d.manual;
                const lab = dayLabel(d.day);
                return (
                  <div
                    key={d.day}
                    role="listitem"
                    className="group flex h-full flex-1 flex-col items-center justify-end"
                    title={`${lab.long}: ${n(d.template)} hatırlatma${d.manual ? `, ${n(d.manual)} cevap / dosya` : ""}${d.failed ? `, ${n(d.failed)} iletilemedi` : ""}`}
                    aria-label={`${lab.long}: ${n(total)} mesaj`}
                  >
                    {total > 0 && <span className="text-[9px] tabular-nums text-muted-foreground group-hover:text-foreground">{n(total)}</span>}
                    <div
                      className="w-full max-w-5 rounded-t bg-emerald-600 group-hover:bg-emerald-700"
                      style={{ height: total ? `${Math.max(4, (total / max) * 80)}%` : 0 }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex gap-1">
              {daily.map((d) => (
                <span key={d.day} className="flex-1 text-center text-[9px] text-muted-foreground">
                  {dayLabel(d.day).short}
                </span>
              ))}
            </div>
          </figure>

          <table className="w-full self-start">
            <caption className="mb-1 text-left font-medium">Son 30 gün · kim gönderdi</caption>
            <thead>
              <tr className="text-[11px] text-muted-foreground">
                <th className="py-0.5 text-left font-normal">Kişi</th>
                <th className="py-0.5 text-right font-normal">Hatırlatma</th>
                <th className="py-0.5 text-right font-normal">Cevap</th>
              </tr>
            </thead>
            <tbody>
              {stats.byUser.length === 0 && (
                <tr>
                  <td colSpan={3} className="py-1 text-muted-foreground">
                    Gönderim yok.
                  </td>
                </tr>
              )}
              {stats.byUser.map((u) => (
                <tr key={u.name} className="border-t border-border">
                  <td className="py-0.5">{u.name}</td>
                  <td className="py-0.5 text-right tabular-nums">{n(u.template)}</td>
                  <td className="py-0.5 text-right tabular-nums">{n(u.manual)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="self-start">
            <p className="mb-1 font-medium">Son 30 gün · iletilemeyenler</p>
            {stats.failures.length === 0 ? (
              <p className="text-muted-foreground">İletilemeyen mesaj yok.</p>
            ) : (
              <ul className="flex flex-col gap-0.5">
                {stats.failures.map((f) => (
                  <li key={f.error} className="flex items-start justify-between gap-2 border-t border-border pt-0.5">
                    <span className="text-muted-foreground">{f.error}</span>
                    <b className="shrink-0 tabular-nums">{n(f.count)}</b>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
