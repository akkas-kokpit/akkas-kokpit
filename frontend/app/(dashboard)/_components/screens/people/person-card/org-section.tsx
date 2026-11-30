"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ROLE_LABELS, type Person } from "@/lib/users";
import {
    createGroupCompany,
    createJobTitle,
    renameJobTitle,
    EMPLOYMENT_STATUS_LABELS,
    type EmploymentStatus,
    type GroupCompany,
    type JobTitle,
    type PersonnelProfile,
} from "@/lib/personnel";
import {
    Field,
    FieldGrid,
    InputField,
    orNull,
    Section,
    SelectInput,
    TextInput,
    Value,
} from "../person-card-ui";
import type { EditProps, Notify } from "../person-sections";

const options = <T extends string>(labels: Record<T, string>) =>
    (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

const errMsg = (err: unknown, fallback: string) =>
    err instanceof Error && err.message ? err.message : fallback;

/* ------------------------------ Kurum ------------------------------ */

export function OrgSection({
    person,
    profile,
    companies,
    jobTitles,
    onCompanyCreated,
    onJobTitleCreated,
    onJobTitleRenamed,
    editing,
    draft,
    set,
    onNotify,
    ...edit
}: EditProps & {
    person: Person;
    profile: PersonnelProfile;
    companies: GroupCompany[];
    jobTitles: JobTitle[];
    onCompanyCreated: (c: GroupCompany) => void;
    onJobTitleCreated: (t: JobTitle) => void;
    /** Unvan listede düzeltildi: kart yeniden yüklensin */
    onJobTitleRenamed?: (t: JobTitle) => void;
    onNotify: Notify;
}) {
    const [newCompany, setNewCompany] = useState<string | null>(null);
    /**
     * Unvan taslağı: "new" = Yeni ile ekleme, "edit" = seçili unvanın yazımını düzeltme.
     * enEdited: İngilizce elle yazıldı.
     */
    const [newTitle, setNewTitle] = useState<{
        mode: "new" | "edit";
        id?: number;
        tr: string;
        en: string;
        enEdited: boolean;
    } | null>(null);
    /** Bu ekranda düzeltilen unvanlar: liste kart yeniden yüklenene kadar bunları gösterir */
    const [renamed, setRenamed] = useState<Record<number, JobTitle & { userCount?: number }>>({});
    const titleList = jobTitles.map((t) => renamed[t.id] ?? t) as (JobTitle & { userCount?: number })[];
    const selectedTitle = draft ? titleList.find((t) => String(t.id) === draft.jobTitleId) ?? null : null;
    const [adding, setAdding] = useState(false);

    async function addCompany() {
        const name = newCompany?.trim();
        if (!name) return;
        setAdding(true);
        try {
            const c = await createGroupCompany(name);
            onCompanyCreated(c);
            set("companyId", String(c.id));
            setNewCompany(null);
        } catch (err) {
            onNotify({ kind: "error", title: "Firma eklenemedi.", description: errMsg(err, "") });
        } finally {
            setAdding(false);
        }
    }

    async function addTitle() {
        const tr = newTitle?.tr.trim();
        if (!tr) return;
        setAdding(true);
        try {
            const t = await createJobTitle(tr, orNull(newTitle?.en ?? ""));
            onJobTitleCreated(t);
            set("jobTitleId", String(t.id));
            setNewTitle(null);
        } catch (err) {
            onNotify({ kind: "error", title: "Unvan eklenemedi.", description: errMsg(err, "") });
        } finally {
            setAdding(false);
        }
    }

    /** Seçili unvanın yazımını düzeltir: unvanı kullanan herkese yansır */
    async function fixTitle() {
        const tr = newTitle?.tr.trim();
        const id = newTitle?.id;
        if (!tr || !id) return;
        setAdding(true);
        try {
            const t = await renameJobTitle(id, tr, orNull(newTitle?.en ?? ""));
            setRenamed((r) => ({ ...r, [t.id]: t }));
            setNewTitle(null);
            onNotify({
                kind: "success",
                title: "Unvan düzeltildi",
                description: "Bu unvanı kullanan herkesin kartına ve imzasına yansıdı.",
            });
            onJobTitleRenamed?.(t);
        } catch (err) {
            onNotify({ kind: "error", title: "Unvan düzeltilemedi.", description: errMsg(err, "") });
        } finally {
            setAdding(false);
        }
    }

    /** Unvan alanının altındaki açıklama */
    const titleHint = (() => {
        if (newTitle?.mode === "edit") {
            const n = titleList.find((t) => t.id === newTitle.id)?.userCount;
            return n && n > 1
                ? `Bu unvan ${n} kişide kullanılıyor; düzeltme hepsinin kartına ve imzasına yansır. Yalnızca bu kişinin unvanı yanlışsa doğru unvanı seçin.`
                : "Unvanın yazımı düzeltilir; yeni unvan oluşmaz. İngilizcesi boş bırakılabilir.";
        }
        if (newTitle) {
            return "İngilizcesi boş bırakılabilir.";
        }
        return undefined;
    })();

    return (
        <Section
            id="pc-org"
            title="Kurum"
            editing={editing}
            {...edit}
            onCancel={() => {
                setNewCompany(null);
                setNewTitle(null);
                edit.onCancel();
            }}
        >
            {editing && draft ? (
                <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    <InputField label="Firma">
                        {({ id }) =>
                            newCompany === null ? (
                                <div className="flex gap-1.5">
                                    <SelectInput
                                        id={id}
                                        value={draft.companyId}
                                        onChange={(v) => set("companyId", v)}
                                        options={companies.map((c) => ({ value: String(c.id), label: c.name }))}
                                    />
                                    <Button type="button" variant="outline" size="sm" className="h-8 shrink-0" onClick={() => setNewCompany("")}>
                                        Yeni
                                    </Button>
                                </div>
                            ) : (
                                <div className="flex gap-1.5">
                                    <TextInput id={id} autoFocus placeholder="Firma adı" value={newCompany} onChange={setNewCompany} />
                                    <Button type="button" size="sm" className="h-8 shrink-0" onClick={addCompany} disabled={adding || !newCompany.trim()}>
                                        Ekle
                                    </Button>
                                    <Button type="button" variant="ghost" size="sm" className="h-8 shrink-0" onClick={() => setNewCompany(null)}>
                                        Vazgeç
                                    </Button>
                                </div>
                            )
                        }
                    </InputField>

                    <InputField label="Çalışma durumu" hint="Sisteme giriş izni (Aktif/Pasif) bundan ayrıdır.">
                        {({ id }) => (
                            <SelectInput
                                id={id}
                                allowEmpty={false}
                                value={draft.employmentStatus}
                                onChange={(v) => set("employmentStatus", (v || "WORKING") as EmploymentStatus)}
                                options={options(EMPLOYMENT_STATUS_LABELS)}
                            />
                        )}
                    </InputField>

                    <InputField label="Unvan" wide hint={titleHint}>
                        {({ id }) =>
                            newTitle === null ? (
                                <div className="flex gap-1.5">
                                    <SelectInput
                                        id={id}
                                        value={draft.jobTitleId}
                                        onChange={(v) => set("jobTitleId", v)}
                                        options={titleList.map((t) => ({ value: String(t.id), label: t.nameTr }))}
                                    />
                                    <Button type="button" variant="outline" size="sm" className="h-8 shrink-0" onClick={() => setNewTitle({ mode: "new", tr: "", en: "", enEdited: false })}>
                                        Yeni
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-8 shrink-0"
                                        disabled={!selectedTitle}
                                        title="Seçili unvanın yazımını düzelt"
                                        onClick={() =>
                                            selectedTitle &&
                                            setNewTitle({
                                                mode: "edit",
                                                id: selectedTitle.id,
                                                tr: selectedTitle.nameTr,
                                                en: selectedTitle.nameEn ?? "",
                                                enEdited: Boolean(selectedTitle.nameEn),
                                            })
                                        }
                                    >
                                        Düzenle
                                    </Button>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-1.5 sm:flex-row">
                                    <TextInput
                                        id={id}
                                        autoFocus
                                        placeholder="Unvan (Türkçe)"
                                        value={newTitle.tr}
                                        onChange={(v) =>
                                            setNewTitle((t) => t && { ...t, tr: v })
                                        }
                                    />
                                    <TextInput
                                        placeholder="Title (English)"
                                        value={newTitle.en}
                                        onChange={(v) => setNewTitle((t) => t && { ...t, en: v, enEdited: true })}
                                    />
                                    <div className="flex gap-1.5">
                                        <Button
                                            type="button"
                                            size="sm"
                                            className="h-8"
                                            onClick={() => void (newTitle.mode === "edit" ? fixTitle() : addTitle())}
                                            disabled={adding || !newTitle.tr.trim()}
                                        >
                                            {newTitle.mode === "edit" ? "Düzelt" : "Ekle"}
                                        </Button>
                                        <Button type="button" variant="ghost" size="sm" className="h-8" onClick={() => setNewTitle(null)}>
                                            Vazgeç
                                        </Button>
                                    </div>
                                </div>
                            )
                        }
                    </InputField>
                </div>
            ) : (
                <FieldGrid>
                    <Field label="Firma">
                        <Value>{profile.company?.name}</Value>
                    </Field>
                    <Field label="Çalışma durumu">
                        {EMPLOYMENT_STATUS_LABELS[profile.employmentStatus]}
                    </Field>
                    <Field label="Unvan">
                        <Value>{profile.jobTitle?.nameTr}</Value>
                    </Field>
                    <Field label="Title (EN)">
                        <Value>{profile.jobTitle?.nameEn}</Value>
                    </Field>
                    <Field label="Sistem rolü" hint="Hesap bilgileri panelinden değişir.">
                        {ROLE_LABELS[person.role]}
                    </Field>
                </FieldGrid>
            )}
        </Section>
    );
}

