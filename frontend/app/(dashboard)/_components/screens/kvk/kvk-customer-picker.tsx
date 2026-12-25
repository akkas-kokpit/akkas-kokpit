"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { searchKvkCustomers, type KvkCustomer } from "@/lib/kvk";

import { errorText } from "./kvk-shared";

/** Kokpit cari kaydı seçme: yazdıkça arar, KVK biriminin firmaları önce gelir */
export function KvkCustomerPicker({
  value,
  initialQuery = "",
  onChange,
}: {
  value: { id: number; name: string } | null;
  initialQuery?: string;
  onChange: (customer: KvkCustomer | null) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [result, setResult] = useState<{
    query: string;
    customers: KvkCustomer[];
    error?: string;
  } | null>(null);
  const text = query.trim();
  const enabled = value === null && text.length >= 2;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchKvkCustomers(text)
        .then(
          (customers) => !cancelled && setResult({ query: text, customers }),
        )
        .catch(
          (error) =>
            !cancelled &&
            setResult({ query: text, customers: [], error: errorText(error) }),
        );
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, text]);

  if (value) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-input bg-background py-1 pl-2.5 pr-1 text-sm">
        <span className="min-w-0 flex-1">{value.name}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Kokpit kaydını kaldır"
          onClick={() => onChange(null)}
        >
          <X aria-hidden />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <Input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Kokpit'teki firma adını yazın"
        aria-label="Kokpit firması ara"
      />
      {enabled && result?.query !== text && (
        <p className="text-xs text-muted-foreground">Aranıyor…</p>
      )}
      {enabled && result?.query === text && (
        <ul className="max-h-56 overflow-y-auto rounded-lg border border-border bg-background">
          {result.customers.map((customer) => (
            <li
              key={customer.id}
              className="border-b border-border last:border-b-0"
            >
              <button
                type="button"
                disabled={customer.inList}
                onClick={() => onChange(customer)}
                className="w-full cursor-pointer px-2.5 py-1.5 text-left text-sm hover:bg-muted disabled:cursor-default disabled:opacity-60"
              >
                <span className="block font-medium">{customer.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {[customer.units.join(", "), customer.district, customer.city]
                    .filter(Boolean)
                    .join(" · ") || "Birim yok"}
                  {customer.inList && " · başka KVK firmasına bağlı"}
                </span>
              </button>
            </li>
          ))}
          {result.customers.length === 0 && (
            <li className="px-2.5 py-2 text-sm text-muted-foreground">
              {result.error ?? "Kokpit'te bu adla firma yok."}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
