"use client";

// Konum: frontend/app/(dashboard)/_components/screens/home-screen.tsx

import { useSessionUser } from "@/components/auth/route-guard";

import {
  groupNavigation,
  navigationItems,
  type NavigationItem,
} from "../../_lib/navigation";
import { hasPermission } from "../../_lib/permissions";

// Kartlarda görünecek kısa açıklamalar (kartlar bilgi amaçlı, tıklanmaz)
const DESCRIPTIONS: Record<string, string> = {
  "/admin": "Seçili günün kayıtlarını ve kayıt girmeyenleri görün.",
  "/kisiler": "Çalışanları ekleyin, düzenleyin ve listeleyin.",
  "/araclar": "Araç ve plaka kayıtlarını yönetin.",
  "/atamalar": "Kişilere araç atayın ve atamaları güncelleyin.",
  "/car-reports/daily": "Araçların günlük kullanım raporunu alın.",
  "/car-reports/weekly": "Haftalık araç kullanımını özetleyin.",
  "/panel": "Günlük araç kayıtlarınızı girin ve görüntüleyin.",
  "/my-report": "Günlük çalışma raporunuzu yazın.",
  "/reports": "Çalışan bazlı raporları inceleyin.",
  "/checkup": "Firma bilgi formlarını doldurun ve eksikleri tespit edin.",
};

function InfoCard({ item }: { item: NavigationItem }) {
  const { label, href, icon: Icon } = item;

  return (
    <div className="flex flex-col gap-2 rounded-[14px] border border-[#d3eaee] bg-white p-5 text-[#12343b]">
      <span className="mb-1 flex h-10 w-10 items-center justify-center rounded-xl bg-[#d4f1f5] text-[#0b7285]">
        <Icon aria-hidden="true" className="h-5 w-5" />
      </span>
      <span className="text-base font-bold text-[#0b3f46]">{label}</span>
      {DESCRIPTIONS[href] && (
        <span className="text-sm leading-relaxed text-[#3d6870]">
          {DESCRIPTIONS[href]}
        </span>
      )}
    </div>
  );
}

function getFirstName(user: unknown): string {
  const u = (user ?? {}) as {
    firstName?: string | null;
    name?: string | null;
    fullName?: string | null;
  };
  const raw = u.firstName ?? u.name ?? u.fullName ?? "";
  return raw.trim().split(/\s+/)[0] ?? "";
}

export function HomeScreen() {
  const user = useSessionUser();

  const firstName = getFirstName(user);
  const today = new Date().toLocaleDateString("tr-TR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  // Sadece kullanıcının izni olan bölümler (ana sayfanın kendisi hariç)
  const allowed = navigationItems.filter(
    (item) =>
      item.href !== "/anasayfa" && hasPermission(user.role, item.permission),
  );

  return (
    <div className="flex w-full flex-col gap-6">
      {/* Karşılama bandı */}
      <section
        aria-labelledby="welcome-title"
        className="relative flex flex-col items-center gap-2 overflow-hidden rounded-[18px] bg-[#0b3f46] px-6 py-9 text-center text-white md:px-10"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 420 420"
          fill="none"
          className="pointer-events-none absolute -right-24 -top-36 h-[420px] w-[420px] opacity-[0.18]"
        >
          {[200, 150, 100, 50].map((r) => (
            <circle
              key={r}
              cx="210"
              cy="210"
              r={r}
              stroke="#5fd3e3"
              strokeWidth="2"
            />
          ))}
        </svg>

        <p className="relative text-[15px] font-semibold tracking-wide text-[#8fe3ee]">
          {today}
        </p>
        <h1
          id="welcome-title"
          className="relative text-3xl font-bold leading-tight md:text-4xl"
        >
          Hoş geldiniz{firstName ? `, ${firstName}` : ""}
        </h1>
        <p className="relative text-base text-[#cdeef2]">
          Bugün ne yapmak istersiniz?
        </p>
      </section>

      {/* Bölümler (bilgi kartları) */}
      <section aria-labelledby="quick-access" className="flex flex-col gap-3">
        <h2 id="quick-access" className="text-lg font-bold text-[#0b3f46]">
          Kokpit&apos;te neler var?
        </h2>
        {groupNavigation(allowed).map((section, index) =>
          section.title ? (
            // Grup ("Araç Yönetimi"): başlığıyla birlikte açık zeminli bir alan
            <div
              key={section.title}
              className="flex flex-col gap-3 rounded-[18px] border border-[#d3eaee] bg-[#f1fafb] p-4"
            >
              <h3 className="px-1 text-xs font-bold tracking-[0.08em] text-[#0b7285] uppercase">
                {section.title}
              </h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
                {section.items.map((item) => (
                  <InfoCard key={item.href} item={item} />
                ))}
              </div>
            </div>
          ) : (
            <div
              key={`items-${index}`}
              className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4"
            >
              {section.items.map((item) => (
                <InfoCard key={item.href} item={item} />
              ))}
            </div>
          ),
        )}
      </section>
    </div>
  );
}
