"use client";

import { useMemo, useState, type FormEvent } from "react";
import { CircleAlert, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { addDays } from "@/lib/daily-entries";
import { splitIso, toIso, todayInIstanbul } from "@/lib/assignments";
import { cn } from "@/lib/utils";
import {
    createMyVisit,
    createVisit,
    formatPersonName,
    updateVisit,
    visitTime,
    type OccupiedRoom,
    type Visit,
    type VisitHost,
    type VisitOptions,
} from "@/lib/visitors";

import {
    VISIT_LIMITS,
    formatPhone,
    sanitizeBadgeInput,
    sanitizePhoneInput,
    validateBadgeNo,
    validateCompany,
    validateExpected,
    validateNote,
    validatePersonName,
    validatePhone,
} from "@/lib/visitor-validation";

import { CompanionsInput } from "./companions-input";

/** Ön kayıt en fazla bu kadar gün ileriye yapılabilir */
const MAX_DAYS_AHEAD = 90;

/**
 * Ziyaretçi formu. Üç kullanım:
 * - Resepsiyon, yeni kayıt: "Şimdi giriş" ya da "Ön kayıt"
 * - Resepsiyon, düzenleme: açık kaydın bilgileri
 * - Çalışan (Ziyaretçilerim): her zaman ön kayıt, ziyaret edilen kişi kendisi
 * Panelin içinde (SidePanel) gösterilir.
 */
export function VisitForm({
    mode,
    options,
    hosts = [],
    occupiedRooms = [],
    editing = null,
    defaultLocationId,
    onCancel,
    onSaved,
}: {
    mode: "reception" | "employee";
    options: VisitOptions;
    hosts?: VisitHost[];
    occupiedRooms?: OccupiedRoom[];
    editing?: Visit | null;
    defaultLocationId?: number;
    onCancel: () => void;
    onSaved: (visit: Visit, kind: "checked-in" | "expected" | "updated") => void;
}) {
    const isReception = mode === "reception";
    const today = todayInIstanbul();
    const maxExpectedDate = addDays(today, MAX_DAYS_AHEAD);
    const initialExpected = editing?.expectedAt ? splitIso(editing.expectedAt) : defaultExpected();

    const [checkInNow, setCheckInNow] = useState(isReception && !editing);
    const [visitorName, setVisitorName] = useState(editing?.visitorName ?? "");
    const [company, setCompany] = useState(editing?.company ?? "");
    const [phone, setPhone] = useState(editing?.phone ?? "");
    const [hostId, setHostId] = useState<number | "">(editing?.host.id ?? "");
    const [purposeId, setPurposeId] = useState<number | "">(
        editing?.purpose.id ?? options.purposes[0]?.id ?? "",
    );
    const [locationId, setLocationId] = useState<number | "">(
        editing?.location.id ?? defaultLocationId ?? options.locations[0]?.id ?? "",
    );
    const [roomId, setRoomId] = useState<number | "">(editing?.room?.id ?? "");
    const [companions, setCompanions] = useState<string[]>(editing?.companions ?? []);
    const [badgeNo, setBadgeNo] = useState(editing?.badgeNo ?? "");
    const [note, setNote] = useState(editing?.note ?? "");
    const [noticeShown, setNoticeShown] = useState(editing?.noticeShown ?? false);
    const [expectedDate, setExpectedDate] = useState(initialExpected.date);
    const [expectedTime, setExpectedTime] = useState(initialExpected.time);

    const [triedSubmit, setTriedSubmit] = useState(false);
    const [phoneTouched, setPhoneTouched] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    const isPreRegistration = !checkInNow && (!editing || editing.status === "EXPECTED");
    const location = options.locations.find((item) => item.id === locationId);
    const rooms = location?.rooms ?? [];
    // Düzenlenen kayıttaki oda pasife alınmış olabilir: listede yine görünsün
    const roomChoices =
        editing?.room && editing.location.id === locationId && !rooms.some((r) => r.id === editing.room!.id)
            ? [...rooms, { id: editing.room.id, name: editing.room.name, capacity: null }]
            : rooms;
    const purposeChoices =
        editing && !options.purposes.some((p) => p.id === editing.purpose.id)
            ? [...options.purposes, editing.purpose]
            : options.purposes;

    /** Seçilen odada şu an başka bir ziyaretçi var mı */
    const roomOccupant = useMemo(
        () =>
            roomId === ""
                ? null
                : (occupiedRooms.find(
                    (item) => item.roomId === roomId && item.visitId !== editing?.id,
                ) ?? null),
        [occupiedRooms, roomId, editing?.id],
    );

    const errors = {
        visitorName: validatePersonName(visitorName),
        company: validateCompany(company),
        phone: validatePhone(phone),
        badgeNo: isReception ? validateBadgeNo(badgeNo) : null,
        note: validateNote(note),
        hostId: isReception && hostId === "" ? "Ziyaret edilen kişiyi seçin." : null,
        purposeId: purposeId === "" ? "Ziyaret amacını seçin." : null,
        locationId: locationId === "" ? "Lokasyonu seçin." : null,
        // Düzenlemede tarih/saat değişmediyse kontrol edilmez: geç kalan ziyaretçinin kaydı kilitlenmesin
        expected: !isPreRegistration ||
            (editing && expectedDate === initialExpected.date && expectedTime === initialExpected.time)
            ? null
            : validateExpected(
                expectedDate,
                expectedTime,
                today,
                splitIso(new Date()).time,
                MAX_DAYS_AHEAD,
                maxExpectedDate,
            ),
    };
    const isValid = Object.values(errors).every((value) => value === null);
    const show = (key: keyof typeof errors) => (triedSubmit ? errors[key] : null);
    // Telefon hatası alandan çıkınca hemen gösterilir, kaydetmeyi beklemez
    const phoneError = triedSubmit || phoneTouched ? errors.phone : null;

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setTriedSubmit(true);
        if (!isValid || isSaving || locationId === "" || purposeId === "") return;

        const base = {
            visitorName: formatPersonName(visitorName.trim().replace(/\s+/g, " ")),
            company: company.trim().replace(/\s+/g, " ") || null,
            phone: phone.trim() ? formatPhone(phone) : null,
            companions,
            purposeId,
            locationId,
            roomId: roomId === "" ? null : roomId,
            note: note.trim() || null,
        };
        const expectedAt = isPreRegistration ? toIso(expectedDate, expectedTime) : null;

        setIsSaving(true);
        setError(null);
        try {
            if (!isReception) {
                const visit = await createMyVisit({ ...base, expectedAt: expectedAt! });
                onSaved(visit, "expected");
                return;
            }

            if (editing) {
                const visit = await updateVisit(editing.id, {
                    ...base,
                    hostId: hostId === "" ? undefined : hostId,
                    badgeNo: sanitizeBadgeInput(badgeNo) || null,
                    noticeShown,
                    ...(editing.status === "EXPECTED" ? { expectedAt } : {}),
                });
                onSaved(visit, "updated");
                return;
            }

            const visit = await createVisit({
                ...base,
                hostId: hostId as number,
                expectedAt,
                badgeNo: sanitizeBadgeInput(badgeNo) || null,
                noticeShown,
                checkInNow,
            });
            onSaved(visit, checkInNow ? "checked-in" : "expected");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Kayıt yapılamadı.");
            setIsSaving(false);
        }
    }

    const inputClass =
        "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm placeholder:text-subtle disabled:opacity-50";
    const labelClass = "text-sm font-medium";

    const title = editing
        ? "Ziyareti düzenle"
        : isReception
            ? "Yeni ziyaretçi"
            : "Ziyaretçi bekliyorum";
    const description = editing
        ? `${editing.visitorName} kaydındaki bilgileri değiştir.`
        : isReception
            ? checkInNow
                ? "Giriş saati kaydedince otomatik yazılır. Ziyaret edilen kişinin menüsünde bildirim yanar."
                : "Gelmesi beklenen ziyaretçiyi önceden kaydet. Geldiğinde listeden girişini yaparsın."
            : "Misafirini önceden bildir, resepsiyon hazır karşılasın. Geldiğinde menünde bildirim yanar.";

    return (
        <form
            onSubmit={handleSubmit}
            noValidate
            className="flex min-h-full flex-col bg-card"
            aria-labelledby="visit-form-title"
        >
            <div className="flex flex-col gap-1 border-b border-border px-5 py-4 pr-14">
                <h2 id="visit-form-title" className="text-lg font-semibold">
                    {title}
                </h2>
                <p className="text-sm text-muted-foreground">{description}</p>
            </div>

            <div className="flex flex-1 flex-col gap-4 px-5 py-4">
                {isReception && !editing && (
                    <div
                        role="tablist"
                        aria-label="Kayıt türü"
                        className="grid grid-cols-2 gap-1 rounded-lg bg-secondary/60 p-1"
                    >
                        {(
                            [
                                { value: true, label: "Şimdi giriş" },
                                { value: false, label: "Ön kayıt" },
                            ] as const
                        ).map((item) => (
                            <button
                                key={item.label}
                                type="button"
                                role="tab"
                                aria-selected={checkInNow === item.value}
                                onClick={() => setCheckInNow(item.value)}
                                className={cn(
                                    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                                    checkInNow === item.value
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>
                )}

                <Field id="visit-name" label="Ad soyad" required error={show("visitorName")}>
                    <input
                        id="visit-name"
                        className={cn(inputClass, show("visitorName") && "border-destructive")}
                        maxLength={VISIT_LIMITS.visitorName.max}
                        autoComplete="off"
                        value={visitorName}
                        onChange={(e) => setVisitorName(e.target.value)}
                        onBlur={() => setVisitorName((value) => formatPersonName(value))}
                        aria-invalid={!!show("visitorName")}
                    />
                </Field>

                <div className="grid gap-3 sm:grid-cols-2">
                    <Field id="visit-company" label="Firma / kurum" error={show("company")}>
                        <input
                            id="visit-company"
                            className={cn(inputClass, show("company") && "border-destructive")}
                            maxLength={VISIT_LIMITS.company.max}
                            value={company}
                            onChange={(e) => setCompany(e.target.value)}
                            aria-invalid={!!show("company")}
                        />
                    </Field>
                    <Field id="visit-phone" label="Telefon" error={phoneError}>
                        <input
                            id="visit-phone"
                            type="tel"
                            inputMode="tel"
                            autoComplete="off"
                            placeholder="0532 123 45 67"
                            className={cn(inputClass, phoneError && "border-destructive")}
                            maxLength={VISIT_LIMITS.phoneInput}
                            value={phone}
                            onChange={(e) => setPhone(sanitizePhoneInput(e.target.value))}
                            onBlur={() => {
                                setPhoneTouched(true);
                                setPhone((value) => (value.trim() ? formatPhone(value) : ""));
                            }}
                            aria-invalid={!!phoneError}
                        />
                    </Field>
                </div>

                <Field
                    id="visit-companions"
                    label={companions.length > 0 ? `Yanındakiler (toplam ${companions.length + 1} kişi)` : "Yanındakiler"}
                >
                    <CompanionsInput
                        id="visit-companions"
                        value={companions}
                        onChange={setCompanions}
                        inputClass={inputClass}
                    />
                </Field>

                {isReception && (
                    <Field id="visit-host" label="Ziyaret edilen kişi" required error={show("hostId")}>
                        <select
                            id="visit-host"
                            className={cn(inputClass, show("hostId") && "border-destructive")}
                            value={hostId}
                            onChange={(e) => setHostId(e.target.value ? Number(e.target.value) : "")}
                            aria-invalid={!!show("hostId")}
                        >
                            <option value="">Kişi seçin</option>
                            {hosts.map((host) => (
                                <option key={host.id} value={host.id}>
                                    {host.firstName} {host.lastName}
                                    {host.team ? ` · ${host.team}` : ""}
                                </option>
                            ))}
                        </select>
                    </Field>
                )}

                <fieldset className="flex flex-col gap-2">
                    <legend className={cn(labelClass, "mb-2")}>
                        Ziyaret amacı <span className="text-destructive">*</span>
                    </legend>
                    <div className="flex flex-wrap gap-2">
                        {purposeChoices.map((purpose) => (
                            <button
                                key={purpose.id}
                                type="button"
                                aria-pressed={purposeId === purpose.id}
                                onClick={() => setPurposeId(purpose.id)}
                                className={cn(
                                    "rounded-full border px-3 py-1.5 text-sm transition-colors",
                                    purposeId === purpose.id
                                        ? "border-primary bg-primary/10 font-medium text-foreground"
                                        : "border-border text-muted-foreground hover:border-ring/60 hover:text-foreground",
                                )}
                            >
                                {purpose.name}
                            </button>
                        ))}
                    </div>
                    {show("purposeId") && (
                        <p className="text-xs text-destructive">{errors.purposeId}</p>
                    )}
                </fieldset>

                {isPreRegistration && (
                    <fieldset className="flex flex-col gap-2">
                        <legend className={cn(labelClass, "mb-2")}>
                            Beklenen geliş <span className="text-destructive">*</span>
                        </legend>
                        <div className="flex gap-2">
                            <input
                                type="date"
                                aria-label="Beklenen tarih"
                                min={today}
                                max={maxExpectedDate}
                                value={expectedDate}
                                onChange={(e) => setExpectedDate(e.target.value)}
                                aria-invalid={!!show("expected")}
                                className={cn(inputClass, "min-w-0 flex-1")}
                            />
                            <input
                                type="time"
                                aria-label="Beklenen saat"
                                step={300}
                                value={expectedTime}
                                onChange={(e) => setExpectedTime(e.target.value)}
                                aria-invalid={!!show("expected")}
                                className={cn(inputClass, "w-[120px]")}
                            />
                        </div>
                        {show("expected") && (
                            <p className="text-xs text-destructive">{errors.expected}</p>
                        )}
                    </fieldset>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                    {options.locations.length > 1 || editing ? (
                        <Field id="visit-location" label="Lokasyon" required error={show("locationId")}>
                            <select
                                id="visit-location"
                                className={inputClass}
                                value={locationId}
                                onChange={(e) => {
                                    setLocationId(e.target.value ? Number(e.target.value) : "");
                                    setRoomId("");
                                }}
                            >
                                {options.locations.map((item) => (
                                    <option key={item.id} value={item.id}>
                                        {item.name}
                                    </option>
                                ))}
                                {editing && !options.locations.some((l) => l.id === editing.location.id) && (
                                    <option value={editing.location.id}>{editing.location.name}</option>
                                )}
                            </select>
                        </Field>
                    ) : null}
                    <Field id="visit-room" label="Toplantı yeri">
                        <select
                            id="visit-room"
                            className={inputClass}
                            value={roomId}
                            onChange={(e) => setRoomId(e.target.value ? Number(e.target.value) : "")}
                            disabled={roomChoices.length === 0}
                        >
                            <option value="">
                                {roomChoices.length === 0 ? "Tanımlı yer yok" : "Çalışanın masası / seçilmedi"}
                            </option>
                            {roomChoices.map((room) => (
                                <option key={room.id} value={room.id}>
                                    {room.name}
                                    {room.capacity ? ` · ${room.capacity} kişilik` : ""}
                                </option>
                            ))}
                        </select>
                    </Field>
                </div>

                {roomOccupant && (checkInNow || editing?.status === "CHECKED_IN") && (
                    <p className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-muted px-3 py-2 text-xs text-warning">
                        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                        <span>
                            Bu odada şu an {roomOccupant.visitorName} var
                            {roomOccupant.since ? ` (${visitTime(roomOccupant.since)}'den beri)` : ""}. Yine de
                            seçebilirsin.
                        </span>
                    </p>
                )}

                {isReception && (
                    <Field id="visit-badge" label="Ziyaretçi kartı" error={show("badgeNo")}>
                        <input
                            id="visit-badge"
                            className={cn(inputClass, "sm:max-w-40", show("badgeNo") && "border-destructive")}
                            maxLength={VISIT_LIMITS.badgeNo.max}
                            autoComplete="off"
                            placeholder="Örn. 07"
                            value={badgeNo}
                            onChange={(e) => setBadgeNo(sanitizeBadgeInput(e.target.value))}
                            aria-invalid={!!show("badgeNo")}
                        />
                    </Field>
                )}

                <Field id="visit-note" label={isReception ? "Not" : "Resepsiyona not"} error={show("note")}>
                    <textarea
                        id="visit-note"
                        rows={2}
                        maxLength={VISIT_LIMITS.note.max}
                        className="resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm placeholder:text-subtle"
                        placeholder={isReception ? "Örn. otopark bileti verildi" : "Örn. araçla gelecekler, otopark ayarlansın"}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                    />
                    {note.length > VISIT_LIMITS.note.max - 100 && (
                        <span className="self-end text-xs text-muted-foreground tabular-nums">
                            {note.length}/{VISIT_LIMITS.note.max}
                        </span>
                    )}
                </Field>

                {isReception && (
                    <label className="flex items-start gap-2.5 text-sm">
                        <input
                            type="checkbox"
                            checked={noticeShown}
                            onChange={(e) => setNoticeShown(e.target.checked)}
                            className="mt-0.5 size-4 accent-primary"
                        />
                        <span>Aydınlatma metni ziyaretçiye gösterildi</span>
                    </label>
                )}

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
                    {isSaving
                        ? "Kaydediliyor..."
                        : editing
                            ? "Kaydet"
                            : checkInNow
                                ? "Girişi kaydet"
                                : "Ön kaydı kaydet"}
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
    children: React.ReactNode;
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

/** Bir saat sonrasının tam saati; mesai sonrasıysa yarın 10:00 */
function defaultExpected(): { date: string; time: string } {
    const today = todayInIstanbul();
    const next = splitIso(new Date(Date.now() + 60 * 60 * 1000));
    const hour = Number(next.time.slice(0, 2));
    if (next.date !== today || hour >= 18) return { date: addDays(today, 1), time: "10:00" };
    return { date: today, time: `${String(Math.max(hour, 9)).padStart(2, "0")}:00` };
}