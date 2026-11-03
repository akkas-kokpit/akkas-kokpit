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
  "/checkup-raporu": "Check-Up formlarının raporlarını görüntüleyin.",
  "/arac-yaklasanlar": "Yaklaşan sigorta, muayene, vergi ve bakım tarihlerini takip edin.",
  "/arac-kayitlari-onizleme": "Araçların poliçe, vergi, bakım ve muayene kayıtlarını görün.",
  "/satis-ziyaretlerim": "Müşteri ziyaretlerinizi kaydedin ve gönderin.",
  "/satis-ziyaretleri": "Ekibin müşteri ziyaret raporlarını inceleyin.",
  "/yetkilendirme": "Rolleri ve kullanıcı izinlerini yönetin.",
};

const CHECKUP_HREF = "/checkup";

const parentOf = (item: NavigationItem) =>
  "parent" in item && item.parent ? item.parent : null;

type Block = { title: string | null; items: NavigationItem[] };

/**
 * Kartları bloklara ayırır. Sadece alt maddesi olan bölümler başlıklı kutuda
 * durur: Araç Yönetimi (menü grubu) ve Teşvik Check-Up (altında Raporlar).
 * Diğer kartlar başlıksız tek bir ızgarada, en üstte yan yana durur.
 */
function toBlocks(items: NavigationItem[]): Block[] {
  const hasCheckup = items.some((item) => item.href === CHECKUP_HREF);
  const checkupChildren = items.filter(
    (item) => parentOf(item) === CHECKUP_HREF,
  );
  const blocks: Block[] = [];

  for (const section of groupNavigation(items)) {
    if (section.title) {
      blocks.push({ title: section.title, items: section.items });
      continue;
    }
    let flat: NavigationItem[] = [];
    for (const item of section.items) {
      // Check-Up'ın alt maddeleri kendi kutusunda gösterilir
      if (hasCheckup && parentOf(item) === CHECKUP_HREF) continue;

      if (item.href === CHECKUP_HREF && checkupChildren.length > 0) {
        if (flat.length) blocks.push({ title: null, items: flat });
        flat = [];
        blocks.push({ title: item.label, items: [item, ...checkupChildren] });
      } else {
        flat.push(item);
      }
    }
    if (flat.length) blocks.push({ title: null, items: flat });
  }

  // Başlıksız kartların hepsi tek bir ızgarada yan yana dizilir (arada boşluk
  // kalmasın, sayfa kısalsın); başlıklı kutular onların altında gelir.
  const flatItems = blocks.filter((b) => !b.title).flatMap((b) => b.items);
  const titled = blocks.filter((b) => b.title);
  return flatItems.length
    ? [{ title: null, items: flatItems }, ...titled]
    : titled;
}

function InfoCard({ item }: { item: NavigationItem }) {
  const { label, href, icon: Icon } = item;

  return (
    // Kompakt kart: ikon solda, başlık ve açıklama sağda (ekrana daha çok kart sığar)
    <div className="flex items-start gap-3 rounded-[14px] border border-[#d3eaee] bg-white p-4 text-[#12343b]">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#d4f1f5] text-[#0b7285]">
        <Icon aria-hidden="true" className="h-5 w-5" />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[15px] font-bold text-[#0b3f46]">{label}</span>
        {DESCRIPTIONS[href] && (
          <span className="text-sm leading-snug text-[#3d6870]">
            {DESCRIPTIONS[href]}
          </span>
        )}
      </span>
    </div>
  );
}

/** Karşılamada gösterilecek ad soyad ("Betül Gündüz") */
function getFullName(user: unknown): string {
  const u = (user ?? {}) as {
    firstName?: string | null;
    lastName?: string | null;
    name?: string | null;
    fullName?: string | null;
  };
  const raw =
    [u.firstName, u.lastName].filter(Boolean).join(" ") ||
    u.fullName ||
    u.name ||
    "";
  return raw.trim().replace(/\s+/g, " ");
}

export function HomeScreen() {
  const user = useSessionUser();

  const fullName = getFullName(user);
  const today = new Date().toLocaleDateString("tr-TR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  // Sadece kullanıcının izni olan bölümler (ana sayfanın kendisi hariç)
  const allowed = navigationItems.filter(
    (item) =>
      item.href !== "/anasayfa" && hasPermission(user, item.permission),
  );

  return (
    <div className="flex w-full flex-col gap-5">
      {/* Karşılama bandı */}
      <section
        aria-labelledby="welcome-title"
        className="relative flex flex-col items-center gap-1.5 overflow-hidden rounded-[18px] bg-[#0b3f46] px-6 py-5 text-center text-white md:px-10"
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
          className="relative text-2xl font-bold leading-tight md:text-3xl"
        >
          Hoş geldiniz{fullName ? `, Sayın ${fullName}` : ""}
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
        {toBlocks(allowed).map((block, index) =>
          block.title ? (
            // Alt maddeli bölüm (Araç Yönetimi, Teşvik Check-Up): başlıklı açık zeminli alan
            <div
              key={block.title}
              className="flex flex-col gap-3 rounded-[18px] border border-[#d3eaee] bg-[#f1fafb] p-4"
            >
              <h3 className="px-1 text-xs font-bold tracking-[0.08em] text-[#0b7285] uppercase">
                {block.title}
              </h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
                {block.items.map((item) => (
                  <InfoCard key={item.href} item={item} />
                ))}
              </div>
            </div>
          ) : (
            <div
              key={`items-${index}`}
              className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3"
            >
              {block.items.map((item) => (
                <InfoCard key={item.href} item={item} />
              ))}
            </div>
          ),
        )}
      </section>
    </div>
  );
}