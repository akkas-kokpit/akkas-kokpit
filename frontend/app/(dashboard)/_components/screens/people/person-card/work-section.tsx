"use client";

import {
    WORK_LOCATION_LABELS, WORK_TYPE_LABELS,
    type PersonnelProfile, type WorkLocation, type WorkType,
} from "@/lib/personnel";
import {
    Field, FieldGrid, formatDate, InputField, Section, SelectInput, seniority,
    SubHeading, TextInput, TriState, TriStateText, Value,
} from "../person-card-ui";

const WORK_TYPE_OPTIONS = (Object.keys(WORK_TYPE_LABELS) as WorkType[]).map((value) => ({
    value,
    label: WORK_TYPE_LABELS[value],
}));

const WORK_LOCATION_OPTIONS = (Object.keys(WORK_LOCATION_LABELS) as WorkLocation[]).map((value) => ({
    value,
    label: WORK_LOCATION_LABELS[value],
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
                    <InputField label="Çalışma modeli">
                        {({ id }) => (
                            <SelectInput
                                id={id}
                                value={draft.workLocation}
                                onChange={(v) => set("workLocation", v)}
                                options={WORK_LOCATION_OPTIONS}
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
                    <Field label="Çalışma modeli">
                        <Value>{profile.workLocation ? WORK_LOCATION_LABELS[profile.workLocation] : null}</Value>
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