"use client";

import { useCallback, useEffect, useState } from "react";
import {
    fetchGroupCompanies,
    fetchJobTitles,
    fetchProfile,
    setOutlookPassword,
    updateProfile,
    type GroupCompany,
    type JobTitle,
    type PersonnelProfile,
} from "@/lib/personnel";
import {
    buildPayload,
    toDraft,
    validate,
    type Draft,
    type Errors,
    type Notify,
    type SectionKey,
} from "./profile-form";

export const errMsg = (err: unknown, fallback: string) =>
    err instanceof Error && err.message ? err.message : fallback;

/* ------------------------------------------------------------------ */
/* Profil verisi + bölüm düzenleme durumu (sayfa bunu kullanır)        */
/* ------------------------------------------------------------------ */

export function usePersonProfile(userId: number, onNotify: Notify) {
    const [profile, setProfile] = useState<PersonnelProfile | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [companies, setCompanies] = useState<GroupCompany[]>([]);
    const [jobTitles, setJobTitles] = useState<JobTitle[]>([]);

    const [editing, setEditing] = useState<SectionKey | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [errors, setErrors] = useState<Errors>({});
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        try {
            const [p, c, t] = await Promise.all([
                fetchProfile(userId),
                fetchGroupCompanies(),
                fetchJobTitles(),
            ]);
            setProfile(p);
            setCompanies(c);
            setJobTitles(t);
            setLoadError(null);
        } catch (err) {
            setLoadError(errMsg(err, "Kişi kartı yüklenemedi."));
        }
    }, [userId]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);

    function startEdit(section: SectionKey) {
        if (!profile) return;
        setEditing(section);
        setDraft(toDraft(profile));
        setErrors({});
    }

    function cancelEdit() {
        setEditing(null);
        setDraft(null);
        setErrors({});
    }

    function set<K extends keyof Draft>(key: K, value: Draft[K]) {
        setDraft((d) => (d ? { ...d, [key]: value } : d));
        setErrors((e) => ({ ...e, [key]: undefined }));
    }

    async function save() {
        if (!editing || !draft) return;
        const found = validate(editing, draft);
        if (Object.values(found).some(Boolean)) {
            setErrors(found);
            return;
        }

        // Hiçbir şey değişmediyse kaydetme, "güncellendi" de deme: sessizce kapat
        const unchanged =
            profile !== null &&
            JSON.stringify(buildPayload(editing, draft)) ===
            JSON.stringify(buildPayload(editing, toDraft(profile))) &&
            !draft.outlookPassword &&
            !draft.clearOutlookPassword;
        if (unchanged) {
            cancelEdit();
            return;
        }

        setSaving(true);
        try {
            let next = await updateProfile(userId, buildPayload(editing, draft));

            if (editing === "contact") {
                if (draft.clearOutlookPassword) {
                    await setOutlookPassword(userId, null);
                    next = await fetchProfile(userId);
                } else if (draft.outlookPassword) {
                    await setOutlookPassword(userId, draft.outlookPassword);
                    next = await fetchProfile(userId);
                }
            }

            setProfile(next);
            cancelEdit();
            onNotify({ kind: "success", title: "Kişi kartı güncellendi." });
        } catch (err) {
            onNotify({
                kind: "error",
                title: "Kaydedilemedi.",
                description: errMsg(err, "Bilinmeyen hata."),
            });
        } finally {
            setSaving(false);
        }
    }

    /** Bir bölüme verilecek ortak düzenleme özellikleri */
    function editProps(section: SectionKey, canEdit: boolean): EditProps {
        return {
            editing: editing === section,
            draft,
            errors,
            set,
            canEdit: canEdit && !editing,
            saving,
            onEdit: () => startEdit(section),
            onCancel: cancelEdit,
            onSave: save,
        };
    }

    return {
        profile,
        setProfile,
        loadError,
        load,
        companies,
        jobTitles,
        addCompany: (c: GroupCompany) =>
            setCompanies((l) => sortBy([...l, c], (x) => x.name)),
        addJobTitle: (t: JobTitle) =>
            setJobTitles((l) => sortBy([...l, t], (x) => x.nameTr)),
        editing,
        cancelEdit,
        editProps,
    };
}

export function sortBy<T>(list: T[], key: (x: T) => string): T[] {
    return list.sort((a, b) => key(a).localeCompare(key(b), "tr-TR"));
}

/* ------------------------------------------------------------------ */
/* Bölümler                                                            */
/* ------------------------------------------------------------------ */

export type EditProps = {
    editing: boolean;
    draft: Draft | null;
    errors?: Errors;
    set: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
    canEdit: boolean;
    saving: boolean;
    onEdit: () => void;
    onCancel: () => void;
    onSave: () => void;
};

