"use client";

import { Info } from "lucide-react";

import { formatShiftMinutes, shiftNetMinutes, type PersonnelProfile } from "@/lib/personnel";
import { Field, FieldGrid, InputField, Section, TextInput, Value } from "../person-card-ui";
import type { EditProps } from "../person-sections";

/**
 * Kişi kartı > İş bilgileri > Mesai / vardiya.
 * Yönetici girer; ÇSYS, başlama saatinden önceki QR girişlerini çalışmaya saymaz.
 */
export function ShiftSection({
    profile,
    editing,
    draft,
    errors = {},
    set,
    ...edit
}: EditProps & { profile: PersonnelProfile }) {
    const shift = profile.shift;
    const computed = shift?.startTime && shift.endTime
        ? shiftNetMinutes(shift.startTime, shift.endTime)
        : null;
    const dailyMinutes = shift?.dailyMinutes ?? computed;
    const draftComputed = draft?.shiftStartTime && draft.shiftEndTime
        ? shiftNetMinutes(draft.shiftStartTime, draft.shiftEndTime)
        : null;
    const hasShift = Boolean(shift?.name || shift?.startTime || shift?.endTime || shift?.dailyMinutes);

    return (
        <Section
            id="pc-shift"
            title="Mesai / vardiya"
            description="Yönetici girer. Başlama saatinden önceki QR girişleri ÇSYS'de çalışmaya sayılmaz. Değişiklik bugünden itibaren geçerlidir."
            editing={editing}
            {...edit}
        >
            {editing && draft ? (
                <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-4">
                    <InputField label="Mesai / vardiya adı">
                        {({ id }) => (
                            <TextInput
                                id={id}
                                maxLength={100}
                                placeholder="Örn. Merkez ofis"
                                value={draft.shiftName}
                                onChange={(v) => set("shiftName", v)}
                            />
                        )}
                    </InputField>
                    <InputField label="Mesai başlama saati">
                        {({ id }) => (
                            <TextInput
                                id={id}
                                type="time"
                                value={draft.shiftStartTime}
                                onChange={(v) => set("shiftStartTime", v)}
                            />
                        )}
                    </InputField>
                    <InputField label="Mesai bitiş saati" error={errors.shiftEndTime}>
                        {({ id, invalid }) => (
                            <TextInput
                                id={id}
                                type="time"
                                invalid={invalid}
                                value={draft.shiftEndTime}
                                onChange={(v) => set("shiftEndTime", v)}
                            />
                        )}
                    </InputField>
                    <InputField
                        label="Günlük toplam çalışma (S:DD)"
                        error={errors.shiftDaily}
                        hint={
                            draftComputed != null
                                ? `Boşsa saatlerden: ${formatShiftMinutes(draftComputed)}`
                                : "Boşsa genel mesaiye göre hesaplanır"
                        }
                    >
                        {({ id, invalid }) => (
                            <TextInput
                                id={id}
                                inputMode="numeric"
                                invalid={invalid}
                                placeholder={draftComputed != null ? `${Math.floor(draftComputed / 60)}:${String(draftComputed % 60).padStart(2, "0")}` : "Örn. 8:00"}
                                value={draft.shiftDaily}
                                onChange={(v) => set("shiftDaily", v)}
                            />
                        )}
                    </InputField>
                    <p className="col-span-full flex items-start gap-1.5 rounded-lg bg-accent/40 px-3 py-2 text-[11px] leading-4 text-muted-foreground">
                        <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
                        Değişiklik bugünden itibaren geçerli olur; geçmiş günler o günkü saatlerle hesaplanmaya devam eder.
                        Günlük süre, planlı molalar (öğle arası ve 5 dakikalık molalar) düşülerek hesaplanır.
                        Giriş/çıkış saati boş bırakılırsa genel mesai (08:45–18:30) geçerlidir;
                        08:45&apos;ten önceki QR girişleri sayılmaz.
                    </p>
                </div>
            ) : hasShift ? (
                <FieldGrid>
                    <Field label="Mesai / vardiya adı">
                        <Value>{shift.name}</Value>
                    </Field>
                    <Field label="Mesai başlama saati">
                        <Value>{shift.startTime}</Value>
                    </Field>
                    <Field label="Mesai bitiş saati">
                        <Value>{shift.endTime}</Value>
                    </Field>
                    <Field
                        label="Günlük toplam çalışma"
                        hint={shift.dailyMinutes == null && computed != null ? "Saatlerden hesaplandı" : undefined}
                    >
                        <Value>{formatShiftMinutes(dailyMinutes)}</Value>
                    </Field>
                </FieldGrid>
            ) : (
                <p className="text-xs text-muted-foreground">
                    Mesai / vardiya bilgisi girilmemiş; genel mesai geçerli: 08:45–18:30, günlük net{" "}
                    {formatShiftMinutes(shiftNetMinutes("08:45", "18:30"))}. 08:45&apos;ten önceki QR girişleri çalışmaya sayılmaz.
                </p>
            )}
        </Section>
    );
}
