"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { CircleAlert, History, PhoneCall, PhoneForwarded } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    callerNameError,
    createCall,
    fetchKnownCallers,
    fetchKnownCompanies,
    fromLocalInput,
    toLocalInput,
    updateCall,
    type CallEmployee,
    type CallOutcome,
    type KnownCaller,
    type KnownCompany,
    type SwitchboardCall,
} from "@/lib/calls";
import { visitDateTime } from "@/lib/visitors";
import { formatPhone, formatPhoneAsYouType, parsePhone, validateCompany } from "@/lib/visitor-validation";
import { cn } from "@/lib/utils";

/** İki seçenek: iş bitti mi, yoksa birinin geri araması mı gerekiyor */
const OUTCOME_CHOICES: { value: CallOutcome; label: string; hint: string; icon: typeof PhoneCall }[] = [
    {
        value: "CONNECTED",
        label: "Aktarıldı",
        hint: "Görüşüldü; kişi boşsa resepsiyon cevapladı",
        icon: PhoneForwarded,
    },
    {
        value: "CALLBACK",
        label: "Geri aranacak",
        hint: "Ulaşılamadı ya da açılamadı; biri geri dönecek",
        icon: PhoneCall,
    },
];

const EMPLOYEE_LABELS: Record<CallOutcome, string> = {
    CONNECTED: "Kime aktarıldı",
    CALLBACK: "Kim geri arayacak",
    HANDLED: "Kime aktarıldı",
};

/**
 * Gelen arama formu (resepsiyon). Panelin içinde (SidePanel) gösterilir.
 * Arayanın adı ya da telefonu yazılınca daha önce arayanlar öneri olarak çıkar;
 * birine basınca ad, telefon ve firma dolar.
 */
export function CallForm({
    employees,
    editing = null,
    onCancel,
    onSaved,
}: {
    employees: CallEmployee[];
    editing?: SwitchboardCall | null;
    onCancel: () => void;
    onSaved: (call: SwitchboardCall, kind: "created" | "updated") => void;
}) {
    // Tarih her zaman bugün (düzenlemede kaydın kendi günü); yalnızca saat seçilir
    const [callDate] = useState(() => toLocalInput(editing?.calledAt ?? new Date()).slice(0, 10));
    const [callTime, setCallTime] = useState(() => toLocalInput(editing?.calledAt ?? new Date()).slice(11, 16));
    const [companyName, setCompanyName] = useState(editing?.companyName ?? "");
    const [callerName, setCallerName] = useState(editing?.callerName ?? "");
    const [callerPhone, setCallerPhone] = useState(editing?.callerPhone ?? "");
    // Eski "Resepsiyon cevapladı" kayıtları Aktarıldı olarak açılır
    const [outcome, setOutcome] = useState<CallOutcome>(
        editing?.outcome === "CALLBACK" ? "CALLBACK" : "CONNECTED",
    );
    const [employeeId, setEmployeeId] = useState<number | "">(editing?.employee?.id ?? "");
    const [note, setNote] = useState(editing?.note ?? "");

    const [triedSubmit, setTriedSubmit] = useState(false);
    // Kutudan çıkılan alanların hatası hemen görünür, diğerleri kaydet'e basınca
    const [touched, setTouched] = useState<Record<string, boolean>>({});
    const touch = (key: string) => setTouched((current) => (current[key] ? current : { ...current, [key]: true }));
    const [error, setError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    // Formun açıldığı an: ileri tarih kontrolü için (sunucu da ayrıca kontrol eder)
    const [openedAt] = useState(() => Date.now());

    // Daha önce arayanlar: ad ya da telefon kutusuna yazılanla aranır
    const [lookup, setLookup] = useState("");
    const [known, setKnown] = useState<KnownCaller[]>([]);

    useEffect(() => {
        const q = lookup.trim();
        if (editing || q.length < 2) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setKnown([]);
            return;
        }
        let cancelled = false;
        const timer = window.setTimeout(() => {
            fetchKnownCallers(q)
                .then((list) => {
                    // Yalnız firma adı olan kayıtta doldurulacak kişi bilgisi yok
                    if (!cancelled) setKnown(list.filter((caller) => caller.callerName || caller.callerPhone));
                })
                .catch(() => {
                    // Öneri yalnızca kolaylık; hata gösterilmez
                });
        }, 250);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [lookup, editing]);

    // Daha önce yazılan firmalar: "Nereden aradı" kutusuna yazılanla aranır
    const [companyLookup, setCompanyLookup] = useState("");
    const [companies, setCompanies] = useState<KnownCompany[]>([]);
    const [companyFocused, setCompanyFocused] = useState(false);

    useEffect(() => {
        const q = companyLookup.trim();
        if (q.length < 2) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setCompanies([]);
            return;
        }
        let cancelled = false;
        const timer = window.setTimeout(() => {
            fetchKnownCompanies(q)
                .then((list) => {
                    if (!cancelled) setCompanies(list);
                })
                .catch(() => {
                    // Öneri yalnızca kolaylık; hata gösterilmez
                });
        }, 200);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [companyLookup]);

    function applyKnown(caller: KnownCaller) {
        if (caller.callerName) setCallerName(caller.callerName);
        if (caller.callerPhone) setCallerPhone(caller.callerPhone);
        if (caller.companyName) setCompanyName(caller.companyName);
        setKnown([]);
        setLookup("");
    }

    const calledAtIso = fromLocalInput(`${callDate}T${callTime}`);
    const isToday = callDate === toLocalInput(new Date(openedAt)).slice(0, 10);
    const latestAllowed = openedAt + 30 * 60_000;

    // Telefon ve firma: ziyaretçi formuyla aynı kurallar (boş bırakılabilir)
    const phone = callerPhone.trim() ? parsePhone(callerPhone) : null;

    const errors = {
        companyName: companyName.trim() ? validateCompany(companyName) : null,
        callerName: callerNameError(callerName),
        callerPhone: phone && !phone.ok ? phone.error : null,
        note: !note.trim() ? "Görüşme notunu yazın." : null,
        calledAt: !calledAtIso
            ? "Saati girin."
            : Date.parse(calledAtIso) > latestAllowed
                ? "Aramanın saati ileri bir zaman olamaz."
                : null,
        caller:
            !companyName.trim() && !callerName.trim() && !callerPhone.trim()
                ? "Arayanın firmasını, adını ya da telefonunu yazın."
                : null,
    };
    const isValid = Object.values(errors).every((value) => value === null);
    const show = (key: keyof typeof errors) => (triedSubmit || touched[key] ? errors[key] : null);

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setTriedSubmit(true);
        if (!isValid || isSaving) return;

        const body = {
            calledAt: calledAtIso,
            companyName: companyName.trim() || null,
            customerId: null,
            callerName: callerName.trim() || null,
            callerPhone: phone?.ok ? phone.display : null,
            outcome,
            employeeId: employeeId === "" ? null : employeeId,
            note: note.trim() || null,
        };

        setIsSaving(true);
        setError(null);
        try {
            const saved = editing ? await updateCall(editing.id, body) : await createCall(body);
            onSaved(saved, editing ? "updated" : "created");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Kayıt yapılamadı.");
            setIsSaving(false);
        }
    }

    const inputClass =
        "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm placeholder:text-subtle disabled:opacity-50";

    return (
        <form
            onSubmit={handleSubmit}
            noValidate
            className="flex min-h-full flex-col bg-card"
            aria-labelledby="call-form-title"
        >
            <div className="flex flex-col gap-1 border-b border-border px-5 py-4 pr-14">
                <h2 id="call-form-title" className="text-lg font-semibold">
                    {editing ? "Aramayı düzenle" : "Yeni gelen arama"}
                </h2>
                <p className="text-sm text-muted-foreground">
                    {editing
                        ? "Arama kaydındaki bilgileri değiştir."
                        : "Gelen aramayı kaydet. Ulaşılamayan kişinin menüsünde “geri dön” bildirimi yanar."}
                </p>
            </div>

            <div className="flex flex-1 flex-col gap-4 px-5 py-4">
                <Field id="call-company" label="Nereden aradı" error={show("companyName") ?? show("caller")}>
                    <div className="relative">
                        <input
                            id="call-company"
                            className={cn(inputClass, (show("companyName") || show("caller")) && "border-destructive")}
                            maxLength={150}
                            autoComplete="off"
                            placeholder="Firma ya da kurum (örn. Kariyer.net, ABC Firma)"
                            value={companyName}
                            onChange={(e) => {
                                setCompanyName(e.target.value);
                                setCompanyLookup(e.target.value);
                                // Bu firmadan daha önce arayanlar altta çıkar
                                setLookup(e.target.value);
                            }}
                            onFocus={() => setCompanyFocused(true)}
                            onBlur={() => {
                                // Öneriye basılabilsin diye liste biraz sonra kapanır
                                window.setTimeout(() => setCompanyFocused(false), 150);
                                touch("companyName");
                            }}
                            aria-invalid={!!(show("companyName") || show("caller"))}
                            aria-autocomplete="list"
                        />
                        {companyFocused && companies.length > 0 && (
                            <ul
                                role="listbox"
                                aria-label="Daha önce yazılan firmalar"
                                className="absolute inset-x-0 top-full z-20 mt-1 flex max-h-60 flex-col overflow-auto rounded-lg border border-border bg-popover p-1 shadow-lg"
                            >
                                {companies.map((company) => (
                                    <li key={company.name}>
                                        <button
                                            type="button"
                                            role="option"
                                            aria-selected={false}
                                            // Kutu odağı kaybetmeden seçilsin
                                            onMouseDown={(e) => e.preventDefault()}
                                            onClick={() => {
                                                setCompanyName(company.name);
                                                setLookup(company.name);
                                                setCompanies([]);
                                                setCompanyFocused(false);
                                            }}
                                            className="flex w-full items-baseline justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-secondary"
                                        >
                                            <span className="font-medium">{company.name}</span>
                                            <span className="shrink-0 text-xs text-muted-foreground">
                                                {company.callCount > 1 ? `${company.callCount} arama · ` : ""}son {visitDateTime(company.lastCalledAt)}
                                            </span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </Field>

                <div className="grid gap-3 sm:grid-cols-2">
                    <Field id="call-caller" label="Kim aradı" error={show("callerName")}>
                        <input
                            id="call-caller"
                            className={cn(inputClass, show("callerName") && "border-destructive")}
                            onBlur={() => touch("callerName")}
                            aria-invalid={!!show("callerName")}
                            maxLength={120}
                            autoComplete="off"
                            placeholder="Ad soyad"
                            value={callerName}
                            onChange={(e) => {
                                setCallerName(e.target.value);
                                setLookup(e.target.value);
                            }}
                        />
                    </Field>
                    <Field id="call-phone" label="Telefon no" error={show("callerPhone")}>
                        <input
                            id="call-phone"
                            type="tel"
                            inputMode="tel"
                            autoComplete="off"
                            className={cn(inputClass, "tabular-nums", show("callerPhone") && "border-destructive")}
                            onBlur={() => {
                                touch("callerPhone");
                                setCallerPhone((value) => (value.trim() ? formatPhone(value) : ""));
                            }}
                            aria-invalid={!!show("callerPhone")}
                            placeholder="0 532 123 45 67"
                            value={callerPhone}
                            onChange={(e) => {
                                // Ziyaretçi formundaki gibi yazarken gruplanır (0 532 123 45 67), en fazla 11 hane.
                                // Boşluk silinmek istendiyse önündeki rakam silinir (biçim boşluğu geri koyar)
                                const raw = e.target.value;
                                const digitsOf = (value: string) => value.replace(/\D/g, "");
                                const next =
                                    raw.length < callerPhone.length && digitsOf(raw) === digitsOf(callerPhone)
                                        ? digitsOf(raw).slice(0, -1)
                                        : raw;
                                const formatted = formatPhoneAsYouType(next);
                                setCallerPhone(formatted);
                                setLookup(formatted);
                            }}
                        />
                    </Field>
                </div>

                {known.length > 0 && (
                    <div className="-mt-1 flex flex-col gap-1.5 rounded-lg border border-border bg-secondary/40 p-2">
                        <span className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground">
                            <History className="size-3.5" aria-hidden />
                            Daha önce arayanlar: seçince bilgiler dolar
                        </span>
                        <ul className="flex flex-col gap-1">
                            {known.map((caller, index) => (
                                <li key={index}>
                                    <button
                                        type="button"
                                        onClick={() => applyKnown(caller)}
                                        className="flex w-full flex-wrap items-baseline gap-x-2 rounded-md bg-card px-2.5 py-1.5 text-left text-sm hover:bg-secondary"
                                    >
                                        <span className="font-medium">
                                            {caller.callerName ?? caller.companyName ?? formatPhone(caller.callerPhone ?? "")}
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                            {[
                                                caller.callerName ? caller.companyName : null,
                                                caller.callerPhone ? formatPhone(caller.callerPhone) : null,
                                                `${caller.callCount > 1 ? `${caller.callCount} arama, ` : ""}son ${visitDateTime(caller.lastCalledAt)}`,
                                            ]
                                                .filter(Boolean)
                                                .join(" · ")}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 text-sm font-medium">
                        Sonuç <span className="text-destructive">*</span>
                    </legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                        {OUTCOME_CHOICES.map((item) => (
                            <button
                                key={item.value}
                                type="button"
                                aria-pressed={outcome === item.value}
                                onClick={() => setOutcome(item.value)}
                                className={cn(
                                    "flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors",
                                    outcome === item.value
                                        ? item.value === "CALLBACK"
                                            ? "border-amber-500 bg-amber-500/10"
                                            : "border-primary bg-primary/10"
                                        : "border-border hover:border-ring/60",
                                )}
                            >
                                <span className="flex items-center gap-1.5 text-sm font-medium">
                                    <item.icon className="size-4" aria-hidden />
                                    {item.label}
                                </span>
                                <span className="text-xs text-muted-foreground">{item.hint}</span>
                            </button>
                        ))}
                    </div>
                </fieldset>

                <Field
                    id="call-employee"
                    label={EMPLOYEE_LABELS[outcome]}
                >
                    <select
                        id="call-employee"
                        className={inputClass}
                        value={employeeId}
                        onChange={(e) => setEmployeeId(e.target.value ? Number(e.target.value) : "")}
                    >
                        <option value="">
                            {outcome === "CALLBACK" ? "Resepsiyon geri arayacak" : "Aktarılmadı (resepsiyon cevapladı)"}
                        </option>
                        {employees.map((person) => (
                            <option key={person.id} value={person.id}>
                                {person.firstName} {person.lastName}
                                {person.team ? ` · ${person.team}` : ""}
                            </option>
                        ))}
                        {editing?.employee && !employees.some((p) => p.id === editing.employee!.id) && (
                            <option value={editing.employee.id}>
                                {editing.employee.firstName} {editing.employee.lastName}
                            </option>
                        )}
                    </select>
                </Field>
                {outcome === "CALLBACK" && (
                    <p className="-mt-2 text-xs text-muted-foreground">
                        {employeeId === ""
                            ? "Kişi seçilmezse resepsiyon geri arar. Arama, geri dönülene kadar listenin üstünde bekler."
                            : "Seçilen kişinin “Aramalarım” sayfasında bildirim yanar; geri dönünce kendisi ya da resepsiyon kapatır."}
                    </p>
                )}

                <Field id="call-note" label="Görüşme notu" required error={show("note")}>
                    <textarea
                        id="call-note"
                        rows={4}
                        maxLength={1000}
                        onBlur={() => touch("note")}
                        aria-invalid={!!show("note")}
                        className={cn(
                            "resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm placeholder:text-subtle",
                            show("note") && "border-destructive",
                        )}
                        placeholder={
                            outcome === "CALLBACK"
                                ? "Örn. teklif hakkında görüşmek istiyor, öğleden sonra aranmasını rica etti"
                                : "Örn. iş ilanı hakkında bilgi istedi"
                        }
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                    />
                </Field>

                <Field
                    id="call-time"
                    label={isToday ? "Arama saati (bugün)" : `Arama saati (${visitDateTime(editing!.calledAt).split(" ").slice(0, -1).join(" ")})`}
                    required
                    error={show("calledAt")}
                >
                    <div className="flex gap-2">
                        <input
                            id="call-time"
                            type="time"
                            step={60}
                            className={cn(inputClass, "tabular-nums sm:max-w-40", show("calledAt") && "border-destructive")}
                            value={callTime}
                            onChange={(e) => setCallTime(e.target.value)}
                            aria-invalid={!!show("calledAt")}
                        />
                        {isToday && (
                            <Button
                                type="button"
                                variant="outline"
                                size="lg"
                                onClick={() => setCallTime(toLocalInput(new Date()).slice(11, 16))}
                            >
                                Şimdi
                            </Button>
                        )}
                    </div>
                </Field>

                {error && (
                    <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-muted px-3 py-2.5 text-[13px] text-warning"
                    >
                        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                        <span>{error}</span>
                    </div>
                )}
            </div>

            <div className="sticky bottom-0 flex justify-end gap-2 border-t border-border bg-card px-5 py-3">
                <Button type="button" variant="outline" size="lg" onClick={onCancel} disabled={isSaving}>
                    Vazgeç
                </Button>
                <Button type="submit" size="lg" disabled={isSaving}>
                    {isSaving ? "Kaydediliyor..." : editing ? "Kaydet" : "Aramayı kaydet"}
                </Button>
            </div>
        </form>
    );
}

function Field({
    id,
    label,
    required = false,
    error,
    children,
}: {
    id: string;
    label: string;
    required?: boolean;
    error?: string | null;
    children: ReactNode;
}) {
    return (
        <div className="flex flex-col gap-1.5">
            <label htmlFor={id} className="text-sm font-medium">
                {label} {required && <span className="text-destructive">*</span>}
            </label>
            {children}
            {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
    );
}