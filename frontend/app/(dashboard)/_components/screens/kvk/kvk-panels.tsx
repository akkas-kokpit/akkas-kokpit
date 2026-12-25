"use client";

import { useState } from "react";
import { FileUp, LoaderCircle } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createKvkExpert,
  createKvkFirm,
  importKvkExcel,
  updateKvkExpert,
  type KvkExpert,
  type KvkFirm,
  type KvkImportResult,
} from "@/lib/kvk";

import { KvkCustomerPicker } from "./kvk-customer-picker";
import { errorText } from "./kvk-shared";

function ErrorLine({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className="text-sm font-medium text-destructive">
      {children}
    </p>
  ) : null;
}

/* ---------- Firma ekle ---------- */

export function KvkFirmPanel({
  experts,
  initialExpertId,
  onClose,
  onImport,
  onCreated,
}: {
  experts: KvkExpert[];
  /** Tablodan eklenince uzman seçili gelir */
  initialExpertId: number | null;
  onClose: () => void;
  onImport: () => void;
  onCreated: (id: number) => void;
}) {
  const [customer, setCustomer] = useState<{ id: number; name: string } | null>(
    null,
  );
  const [name, setName] = useState("");
  const [shortName, setShortName] = useState("");
  const [expertId, setExpertId] = useState(
    initialExpertId ? String(initialExpertId) : "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const firm = await createKvkFirm({
        name,
        shortName: shortName.trim() || null,
        expertId: expertId ? Number(expertId) : null,
        customerId: customer?.id ?? null,
      });
      onCreated(firm.id);
    } catch (reason) {
      setError(errorText(reason));
      setBusy(false);
    }
  };

  return (
    <SidePanel label="Firma ekle" onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-5 p-5">
        <div>
          <h2 className="text-lg font-semibold">Firma ekle</h2>
          <p className="text-sm text-muted-foreground">
            Ekleyince bilgi formu açılır, diğer bilgileri orada yazarsınız.
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-3"
            onClick={onImport}
          >
            <FileUp aria-hidden />
            Excel&apos;den toplu yükle
          </Button>
        </div>
        <div className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Kokpit&apos;teki firma</span>
          <KvkCustomerPicker
            value={customer}
            onChange={(next) => {
              setCustomer(next);
              if (next) setName(next.name);
            }}
          />
          <span className="text-xs text-muted-foreground">
            Kokpit&apos;te yoksa boş bırakıp unvanı elle yazın.
          </span>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Resmi unvan
          <Input
            required
            minLength={2}
            maxLength={250}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Tabloda görünecek kısa ad
          <Input
            maxLength={80}
            value={shortName}
            onChange={(event) => setShortName(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          KVK uzmanı
          <select
            value={expertId}
            onChange={(event) => setExpertId(event.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm font-normal"
          >
            <option value="">Atanmamış</option>
            {experts
              .filter((expert) => expert.isActive)
              .map((expert) => (
                <option key={expert.id} value={expert.id}>
                  {expert.name}
                </option>
              ))}
          </select>
        </label>
        <ErrorLine>{error}</ErrorLine>
        <Button type="submit" size="lg" disabled={busy}>
          {busy && <LoaderCircle className="animate-spin" aria-hidden />}
          Firmayı ekle
        </Button>
      </form>
    </SidePanel>
  );
}

/* ---------- Uzmanlar ---------- */

export function KvkExpertsPanel({
  experts,
  firms,
  onClose,
  onChanged,
}: {
  experts: KvkExpert[];
  firms: KvkFirm[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>, after: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
      after();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SidePanel label="KVK uzmanları" onClose={onClose}>
      <div className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">KVK uzmanları</h2>
          <p className="text-sm text-muted-foreground">
            Uzmanlar bu sayfayı görmez; ad yalnız firmanın kimde olduğunu
            gösterir.
          </p>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () => createKvkExpert(name),
              () => setName(""),
            );
          }}
          className="flex gap-2"
        >
          <Input
            required
            minLength={2}
            maxLength={80}
            aria-label="Yeni uzman adı"
            placeholder="Yeni uzman adı"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Button type="submit" disabled={busy}>
            Ekle
          </Button>
        </form>
        <ErrorLine>{error}</ErrorLine>
        <ul>
          {experts.map((expert) => (
            <li
              key={expert.id}
              className="flex min-h-11 items-center gap-2 border-t border-border py-1 text-sm"
            >
              {editing?.id === expert.id ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run(
                      () => updateKvkExpert(expert.id, { name: editing.name }),
                      () => setEditing(null),
                    );
                  }}
                  className="flex flex-1 gap-2"
                >
                  <Input
                    required
                    minLength={2}
                    maxLength={80}
                    aria-label="Uzman adı"
                    value={editing.name}
                    onChange={(event) =>
                      setEditing({ id: expert.id, name: event.target.value })
                    }
                  />
                  <Button type="submit" disabled={busy}>
                    Kaydet
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setEditing(null)}
                  >
                    Vazgeç
                  </Button>
                </form>
              ) : (
                <>
                  <span
                    className={
                      expert.isActive
                        ? "flex-1 font-medium"
                        : "flex-1 text-muted-foreground"
                    }
                  >
                    {expert.name}
                    {!expert.isActive && " (kaldırıldı)"}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {firms.filter((firm) => firm.expertId === expert.id).length}{" "}
                    firma
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setEditing({ id: expert.id, name: expert.name })
                    }
                  >
                    Adı değiştir
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () =>
                          updateKvkExpert(expert.id, {
                            isActive: !expert.isActive,
                          }),
                        () => undefined,
                      )
                    }
                  >
                    {expert.isActive ? "Kaldır" : "Geri al"}
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
    </SidePanel>
  );
}

/* ---------- Excel'den yükle ---------- */

export function KvkImportPanel({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (result: KvkImportResult) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<KvkImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (target: File, isPreview: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const result = await importKvkExcel(target, isPreview);
      if (isPreview) setPreview(result);
      else onImported(result);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const unlinked = preview?.firms.filter((firm) => !firm.customer) ?? [];

  return (
    <SidePanel label="Excel'den yükle" onClose={onClose}>
      <div className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">Excel&apos;den yükle</h2>
          <p className="text-sm text-muted-foreground">
            TABLO ve SÖZLEŞME sayfaları olan KVK Yönetim Excel&apos;i. Önce ne
            olacağı gösterilir, siz onaylamadan kayıt yapılmaz.
          </p>
        </div>
        <input
          type="file"
          accept=".xlsx"
          aria-label="Excel dosyası"
          disabled={busy}
          onChange={(event) => {
            const next = event.target.files?.[0] ?? null;
            setFile(next);
            setPreview(null);
            if (next) void run(next, true);
          }}
          className="text-sm file:mr-3 file:h-9 file:cursor-pointer file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:font-medium"
        />
        <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
          VERBİS kullanıcı adı ve parolaları Kokpit&apos;e alınmaz, yalnız
          kaydın olup olmadığı yazılır.
        </p>
        {busy && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" aria-hidden />
            {preview ? "Yükleniyor…" : "Dosya okunuyor…"}
          </p>
        )}
        <ErrorLine>{error}</ErrorLine>

        {preview && (
          <>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              <li>
                <strong>{preview.created}</strong> yeni firma eklenecek
              </li>
              {preview.skipped > 0 && (
                <li>
                  {preview.skipped} firma zaten listede, onlara dokunulmayacak
                </li>
              )}
              {preview.invoiceMarks > 0 && (
                <li>
                  {preview.invoiceMarks} firmanın yalnız fatura işaretleri (sarı
                  hücreler) tamamlanacak
                </li>
              )}
              <li>
                {preview.linked} firma Kokpit kaydına bağlanacak
                {unlinked.length > 0 &&
                  `, ${unlinked.length} firmayı sonra elle bağlarsınız`}
              </li>
              {preview.newExperts.length > 0 && (
                <li>Eklenecek uzmanlar: {preview.newExperts.join(", ")}</li>
              )}
            </ul>
            <Details
              title={`Kontrol edilmesi gerekenler (${preview.warnings.length})`}
              items={preview.warnings}
              open
            />
            <Details
              title={`Kokpit'te eşleşmeyen firmalar (${unlinked.length})`}
              items={unlinked.map((firm) => firm.name)}
            />
            <Button
              size="lg"
              disabled={
                busy || (preview.created === 0 && preview.invoiceMarks === 0)
              }
              onClick={() => file && void run(file, false)}
            >
              {preview.created > 0
                ? `${preview.created} firmayı ekle`
                : preview.invoiceMarks > 0
                  ? "Fatura işaretlerini tamamla"
                  : "Eklenecek yeni firma yok"}
            </Button>
          </>
        )}
      </div>
    </SidePanel>
  );
}

function Details({
  title,
  items,
  open = false,
}: {
  title: string;
  items: string[];
  open?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <details
      open={open}
      className="rounded-lg border border-border px-3 py-2 text-sm"
    >
      <summary className="cursor-pointer font-medium">{title}</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </details>
  );
}
