"use client";

import { fullName, type Person } from "@/lib/users";
import {
    BLOOD_TYPE_LABELS,
    GENDER_LABELS,
    MARITAL_STATUS_LABELS,
    type PersonnelProfile,
} from "@/lib/personnel";
import {
    Field,
    FieldGrid,
    ReadonlyField,
    formatDate,
    InputField,
    Section,
    SelectInput,
    TextInput,
    Value,
} from "../person-card-ui";
import { DateField, todayIso } from "./date-field";
import type { EditProps } from "../person-sections";

const lettersOnly = (v: string) => v.replace(/[^\p{L}\s'.-]/gu, "");
const options = <T extends string>(labels: Record<T, string>) =>
    (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

export function GeneralSection({
    person,
    profile,
    editing,
    draft,
    errors = {},
    set,
    ...edit
}: EditProps & { person: Person; profile: PersonnelProfile }) {
    const s = profile.sensitive;
    const showSensitive = s !== null;

    return (
        <Section id="pc-general" title="Genel" editing={editing} {...edit}>
            {editing && draft ? (
                <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    <ReadonlyField label="Ad Soyad" note="Hesap bilgileri panelinden değişir.">
                        {fullName(person)}
                    </ReadonlyField>
                    {showSensitive && (
                        <InputField label="Kızlık soyadı">
                            {({ id }) => (
                                <TextInput
                                    id={id}
                                    autoComplete="off"
                                    value={draft.maidenName}
                                    onChange={(v) => set("maidenName", lettersOnly(v))}
                                />
                            )}
                        </InputField>
                    )}
                    <InputField label="Doğum tarihi" error={errors.birthDate}>
                        {({ id, invalid }) => (
                            <DateField
                                id={id}
                                invalid={invalid}
                                max={todayIso()}
                                value={draft.birthDate}
                                onChange={(v) => set("birthDate", v)}
                            />
                        )}
                    </InputField>
                    <InputField label="Cinsiyet">
                        {({ id }) => (
                            <SelectInput id={id} value={draft.gender} onChange={(v) => set("gender", v)} options={options(GENDER_LABELS)} />
                        )}
                    </InputField>
                    {showSensitive && (
                        <>
                            <InputField label="Medeni durum">
                                {({ id }) => (
                                    <SelectInput id={id} value={draft.maritalStatus} onChange={(v) => set("maritalStatus", v)} options={options(MARITAL_STATUS_LABELS)} />
                                )}
                            </InputField>
                            <InputField label="Kan grubu">
                                {({ id }) => (
                                    <SelectInput id={id} value={draft.bloodType} onChange={(v) => set("bloodType", v)} options={options(BLOOD_TYPE_LABELS)} />
                                )}
                            </InputField>
                        </>
                    )}
                </div>
            ) : (
                <FieldGrid>
                    <Field label="Ad Soyad">{fullName(person)}</Field>
                    {showSensitive && (
                        <Field label="Kızlık soyadı">
                            <Value>{s.maidenName}</Value>
                        </Field>
                    )}
                    <Field label="Doğum tarihi">
                        <Value>{formatDate(profile.birthDate)}</Value>
                    </Field>
                    <Field label="Cinsiyet">
                        <Value>{profile.gender && GENDER_LABELS[profile.gender]}</Value>
                    </Field>
                    {showSensitive && (
                        <>
                            <Field label="Medeni durum">
                                <Value>{s.maritalStatus && MARITAL_STATUS_LABELS[s.maritalStatus]}</Value>
                            </Field>
                            <Field label="Kan grubu">
                                <Value>{s.bloodType && BLOOD_TYPE_LABELS[s.bloodType]}</Value>
                            </Field>
                        </>
                    )}
                </FieldGrid>
            )}
        </Section>
    );
}
