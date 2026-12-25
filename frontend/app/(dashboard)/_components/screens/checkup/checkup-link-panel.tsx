"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Link2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  createFormLink,
  fetchFormLinks,
  revokeFormLink,
  type CheckupFormLink,
} from "@/lib/checkup-links";

const date = (value: string) => new Date(value).toLocaleDateString("tr-TR");

function statusOf(link: CheckupFormLink): { label: string; isOpen: boolean } {
  if (link.usedAt) return { label: `Dolduruldu · ${date(link.usedAt)}`, isOpen: false };
  if (link.revokedAt) return { label: "İptal edildi", isOpen: false };
  return { label: `Bekliyor · ${date(link.createdAt)}`, isOpen: true };
}

/** Müşteriye gönderilecek tek kullanımlık form linki: oluştur, kopyala, iptal et */
export function CheckupLinkPanel() {
  const [companyName, setCompanyName] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState<CheckupFormLink[]>([]);

  useEffect(() => {
    fetchFormLinks()
      .then(setLinks)
      .catch(() => setError("Linkler yüklenemedi."));
  }, []);

  async function run(action: () => Promise<void>) {
    setIsBusy(true);
    setError(null);
    try {
      await action();
      setLinks(await fetchFormLinks());
    } catch (err) {
      setError(err instanceof Error ? err.message : "İşlem yapılamadı.");
    } finally {
      setIsBusy(false);
    }
  }

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setIsCopied(true);
    } catch {
      setError("Kopyalanamadı. Linki seçip elle kopyalayın.");
    }
  }

  return (
    <section className="mb-6 flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div>
        <h2 className="font-semibold">Formu müşteriye gönder</h2>
        <p className="text-sm text-muted-foreground">
          Müşteri giriş yapmadan sadece bu formu açar. Linkin süresi dolmaz; form
          gönderilince ya da siz iptal edince kapanır.
        </p>
      </div>

      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            setUrl(await createFormLink(companyName));
            setIsCopied(false);
            setCompanyName("");
          });
        }}
      >
        <input
          value={companyName}
          onChange={(event) => setCompanyName(event.target.value)}
          maxLength={200}
          aria-label="Firma adı"
          placeholder="Firma adı (isteğe bağlı, formda dolu gelir)"
          className="h-10 min-w-0 flex-[1_1_260px] rounded-lg border border-input bg-background px-3 text-sm"
        />
        <Button type="submit" disabled={isBusy} className="h-10 gap-2">
          <Link2 className="size-4" aria-hidden />
          Link oluştur
        </Button>
      </form>

      {url && (
        <div className="flex flex-col gap-1.5">
          <div className="flex gap-2">
            <input
              readOnly
              value={url}
              aria-label="Müşteri linki"
              onFocus={(event) => event.target.select()}
              className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-secondary px-3 text-sm"
            />
            <Button type="button" variant="outline" onClick={() => void copy()} className="h-10 gap-2">
              {isCopied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
              {isCopied ? "Kopyalandı" : "Kopyala"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Linki şimdi kopyalayın, sayfadan çıkınca tekrar gösterilmez.
          </p>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {links.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Gönderilen linkler ({links.length})
          </summary>
          <ul className="mt-2 divide-y divide-border">
            {links.map((link) => {
              const status = statusOf(link);
              return (
                <li key={link.id} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
                  <span className="min-w-0 break-words">
                    {link.companyName ?? `Link #${link.id}`}
                    <span className="ml-2 text-muted-foreground">{status.label}</span>
                  </span>
                  {status.isOpen && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => void run(() => revokeFormLink(link.id))}
                    >
                      İptal et
                    </Button>
                  )}
                  {link.checkupId !== null && (
                    <a href={`/checkup/${link.checkupId}`} className="underline">
                      Formu aç
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </section>
  );
}
