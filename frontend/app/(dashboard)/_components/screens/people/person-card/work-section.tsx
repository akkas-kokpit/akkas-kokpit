"use client";

import {
    formatShiftMinutes, shiftNetMinutes, WORK_TYPE_LABELS, type PersonnelProfile, type WorkType,
} from "@/lib/personnel";
import {
    Field, FieldGrid, formatDate, InputField, Section, SelectInput, seniority,
    SubHeading, TextInput, TriState, TriStateText, Value,
} from "../person-card-ui";

const WORK_TYPE_OPTIONS = (Object.keys(WORK_TYPE_LABELS) as WorkType[]).map((value) => ({
    value,
    label: WORK_TYPE_LABELS[value],
}));
import { DateField } from "./date-field";
import type { EditProps } from "../person-sections";

export function WorkSection({
    profile,
    editing,
    draft,
    errors = {},
    set,
    ...edit
}: EditProps & { profile: PersonnelProfile }) {
    const s = profile.sensitive!;
    const tenure = seniority(s.officialStartDate, s.leaveDate);
    const shift = profile.shift;
    const shiftDailyMinutes = shift?.dailyMinutes ??
        (shift?.startTime && shift.endTime ? shiftNetMinutes(shift.startTime, shift.endTime) : null);
    const draftComputedMinutes = draft?.shiftStartTime && draft.shiftEndTime
        ? shiftNetMinutes(draft.shiftStartTime, draft.shiftEndTime)
        : null;

    return (
        <Section id="pc-work" title="İş bilgileri" editing={editing} {...edit}>
            {editing && draft ? (
                <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    <InputField label="Çalışma şekli" >
                        {({ id }) => (
                            <SelectInput
                                id={id}
                                value={draft.workType}
                                onChange={(v) => set("workType", v)}
                                options={WORK_TYPE_OPTIONS}
                            />
                        )}
                    </InputField>

                    <SubHeading>Tarihler</SubHeading>
                    <InputField label="İşe başlama (resmi)">
                        {({ id }) => (
                            <DateField id={id} value={draft.officialStartDate} onChange={(v) => set("officialStartDate", v)} />
                        )}
                    </InputField>
                    <InputField label="İşten ayrılış" error={errors.leaveDate}>
                        {({ id, invalid }) => (
                            <DateField
                                id={id}
                                invalid={invalid}
                                min={draft.officialStartDate || undefined}
                                value={draft.leaveDate}
                                onChange={(v) => set("leaveDate", v)}
                            />
                        )}
                    </InputField>
                    <div className="col-span-full">
                        <InputField
                            label="Ayrılış nedeni"
                            hint={
                                draft.leaveDate
                                    ? "Ayrılış tarihi girildiği için çalışma durumu 'Ayrıldı' olacak. Sisteme giriş izni ayrıca kapatılmalı."
                                    : "Önce ayrılış tarihini girin."
                            }
                        >
                            {({ id }) => (
                                <TextInput
                                    id={id}
                                    disabled={!draft.leaveDate}
                                    placeholder={draft.leaveDate ? "Örn. İstifa, emeklilik" : ""}
                                    value={draft.leaveReason}
                                    onChange={(v) => set("leaveReason", v)}
                                />
                            )}
                        </InputField>
                    </div>

                    <SubHeading>Mesai / vardiya bilgisi</SubHeading>
                    <InputField label="Mesai / vardiya adı">
                        {({ id }) => (
                            <TextInput
                                id={id}
                                maxLength={100}
                                placeholder="Örn. Merkez ofis, Sabah vardiyası"
                                value={draft.shiftName}
                                onChange={(v) => set("shiftName", v)}
                            />
                        )}
                    </InputField>
                    <InputField
                        label="Mesai başlama saati"
                        hint="Bu saatten önce QR okutulsa bile ÇSYS'de çalışma sayılmaz."
                    >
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
                            draftComputedMinutes != null
                                ? `Boş bırakılırsa saatlerden hesaplanır: ${formatShiftMinutes(draftComputedMinutes)} (molalar düşülerek)`
                                : "Boş bırakılırsa genel günlük hedef kullanılır."
                        }
                    >
                        {({ id, invalid }) => (
                            <TextInput
                                id={id}
                                inputMode="numeric"
                                invalid={invalid}
                                placeholder="Örn. 8:00"
                                value={draft.shiftDaily}
                                onChange={(v) => set("shiftDaily", v)}
                            />
                        )}
                    </InputField>

                    <SubHeading>Haklar</SubHeading>
                    {(
                        [
                            { key: "hasBes", label: "BES" },
                            { key: "hasIep", label: "İEP" },
                        ] as const
                    ).map(({ key, label }) => (
                        <div key={key} className="flex min-w-0 flex-col gap-0.5">
                            <span className="text-[11px] text-muted-foreground">{label}</span>
                            <TriState label={label} value={draft[key]} onChange={(v) => set(key, v)} />
                        </div>
                    ))}
                </div>
            ) : (
                <FieldGrid>
                    <Field label="Çalışma şekli">
                        <Value>{profile.workType ? WORK_TYPE_LABELS[profile.workType] : null}</Value>
                    </Field>
                    <Field label="İşe başlama (resmi)" hint={tenure ? `Kıdem: ${tenure}` : undefined}>
                        <Value>{formatDate(s.officialStartDate)}</Value>
                    </Field>
                    <Field label="İşten ayrılış tarihi">
                        <Value>{formatDate(s.leaveDate)}</Value>
                    </Field>
                    <Field label="Ayrılış nedeni">
                        <Value>{s.leaveReason}</Value>
                    </Field>
                    <Field label="Mesai / vardiya">
                        <Value>{shift?.name}</Value>
                    </Field>
                    <Field
                        label="Mesai saatleri"
                        hint={shift?.startTime ? "Başlangıçtan önceki QR girişleri çalışmaya sayılmaz." : undefined}
                    >
                        <Value>
                            {shift?.startTime || shift?.endTime
                                ? `${shift.startTime ?? "—"} – ${shift.endTime ?? "—"}`
                                : null}
                        </Value>
                    </Field>
                    <Field
                        label="Günlük toplam çalışma"
                        hint={shift?.dailyMinutes == null && shiftDailyMinutes != null ? "Saatlerden hesaplandı" : undefined}
                    >
                        <Value>{formatShiftMinutes(shiftDailyMinutes)}</Value>
                    </Field>
                    <div className="contents">
                        <Field label="BES">
                            <TriStateText value={s.hasBes} />
                        </Field>
                        <Field label="İEP">
                            <TriStateText value={s.hasIep} />
                        </Field>
                    </div>
                </FieldGrid>
            )}
        </Section>
    );
}

