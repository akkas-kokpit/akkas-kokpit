"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { CircleAlert } from "lucide-react";

import { fetchCheckup, type CheckupData } from "@/lib/checkups";

import { CheckupForm, EMPTY_CHECKUP } from "./checkup/checkup-form";

/**
 * /checkup/yeni  → boş form
 * /checkup/[id]  → kayıtlı firmanın formu
 *
 * Next.js ziyaret edilen sayfaların durumunu hafızada tutabildiği için
 * form her açılışta sıfırdan kurulur (formKey). Böylece "Yeni firma" hep boş,
 * kayıtlı firma da hep veritabanındaki güncel haliyle gelir.
 */
export function CheckupFormScreen() {
  const params = useParams<{ id?: string }>();
  const id = params.id ? Number(params.id) : null;
  const isInvalidId = id !== null && (!Number.isInteger(id) || id <= 0);

  const [values, setValues] = useState<CheckupData | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Yeni firma kaydedilince adres /checkup/yeni → /checkup/12 olur.
  // Bu değişiklik formun kendisinden geldiği için formu yeniden yüklemeyiz.
  const createdIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (isInvalidId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError("Geçersiz kayıt numarası.");
      return;
    }

    if (id !== null && id === createdIdRef.current) return;

    setError(null);

    if (id === null) {
      createdIdRef.current = null;
      setValues(EMPTY_CHECKUP);
      setFormKey((key) => key + 1);
      return;
    }

    let isCancelled = false;
    setValues(null);

    fetchCheckup(id)
      .then((checkup) => {
        if (isCancelled) return;
        // Sadece form alanlarını al (id, tarih ve kişi bilgileri hariç)
        const data = Object.fromEntries(
          Object.keys(EMPTY_CHECKUP).map((key) => [
            key,
            checkup[key as keyof CheckupData],
          ]),
        ) as CheckupData;
        setValues(data);
        setFormKey((key) => key + 1);
      })
      .catch((err: unknown) => {
        if (isCancelled) return;
        setError(err instanceof Error ? err.message : "Firma yüklenemedi.");
      });

    return () => {
      isCancelled = true;
    };
  }, [id, isInvalidId]);

  if (error) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
      >
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>{error}</span>
      </div>
    );
  }

  if (!values) {
    return <p className="py-10 text-center text-muted-foreground">Firma yükleniyor...</p>;
  }

  return (
    <CheckupForm
      key={formKey}
      initialId={id}
      initialValues={values}
      onCreated={(createdId) => {
        createdIdRef.current = createdId;
      }}
    />
  );
}
