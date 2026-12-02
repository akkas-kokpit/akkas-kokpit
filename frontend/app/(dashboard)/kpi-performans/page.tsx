import {
  ClipboardList,
  Users,
  Timer,
  FileText,
  CalendarDays,
  Handshake,
  FileSpreadsheet,
  Building2,
} from "lucide-react";

const stats = [
  { label: "Genel Performans", value: "86,4", icon: ClipboardList },
  { label: "Personel Sayisi", value: "42", icon: Users },
  { label: "Mesai Tamamlama", value: "%94", icon: Timer },
  { label: "Gunluk Rapor Orani", value: "%88", icon: FileText },
];

const modules = [
  { name: "ÇSYS / Mesai Takibi", value: 94 },
  { name: "Günlük Rapor", value: 88 },
  { name: "Teşvik Check-Up", value: 85 },
  { name: "Müşteri Ziyaretleri", value: 82 },
  { name: "Teklifler", value: 83 },
];

const sections = [
  { name: "Performansım", icon: ClipboardList },
  { name: "Personel Performansı", icon: Users },
  { name: "Departman Performansı", icon: Building2 },
  { name: "Hedef ve KPI Yönetimi", icon: Handshake },
  { name: "Performans Takvimi", icon: CalendarDays },
  { name: "Performans Raporları", icon: FileSpreadsheet },
];

export default function KpiPerformancePage() {
  return (
    <div className="space-y-5 p-4 md:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">
            KPI ve Performans
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Personel performans değerlendirme sistemi
          </p>
        </div>
        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700">
          DEMO
        </span>
      </div>

      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
        Bu modül geliştirme aşamasındadır.
        Gösterilen tüm veriler örnek amaçlıdır.
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map((item) => (
          <div key={item.label} className="rounded-xl border bg-card p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                {item.label}
              </p>
              <item.icon className="h-5 w-5 text-teal-600" />
            </div>
            <p className="mt-3 text-3xl font-semibold">
              {item.value}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Örnek veri
            </p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="mb-5 text-base font-semibold">
          Modül Bazlı Performans
        </h2>

        <div className="space-y-5">
          {modules.map((item) => (
            <div key={item.name}>
              <div className="mb-2 flex justify-between text-sm">
                <span>{item.name}</span>
                <span className="font-medium">%{item.value}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-teal-600"
                  style={{ width: `${item.value}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <h2 className="text-base font-semibold">
        Performans Yönetimi
      </h2>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {sections.map((item) => (
          <div
            key={item.name}
            className="flex items-center gap-3 rounded-xl border bg-card p-4 shadow-sm"
          >
            <div className="rounded-lg bg-teal-50 p-3 text-teal-700">
              <item.icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-medium">{item.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Geliştirme aşamasında
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}