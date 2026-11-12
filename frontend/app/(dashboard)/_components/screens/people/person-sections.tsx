"use client";

import { DateField, todayIso } from "./person-card/date-field";
import { IdentityCard } from "./person-card/identity-section";
import { DocumentsSection, NO_DOCUMENTS } from "./person-card/documents-section";
export { DocumentsSection, StatusChip } from "./person-card/documents-section";
export { GeneralSection } from "./person-card/general-section";
export { OrgSection } from "./person-card/org-section";
export { ContactSection } from "./person-card/contact-section";
export { WorkSection } from "./person-card/work-section";
export { FamilySection } from "./person-card/family-section";
export { EmergencySection } from "./person-card/emergency-section";
export { LogsSection } from "./person-card/logs-section";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fullName, type Person } from "@/lib/users";
import {
    BLOOD_TYPE_LABELS,
    GENDER_LABELS,
    MARITAL_STATUS_LABELS,
    revealSensitive,
    type PersonnelProfile,
} from "@/lib/personnel";

import {
    Field,
    FieldGrid,
    formatDate,
    orNull,
    SensitiveValue,
    SubHeading,
    Value,
} from "./person-card-ui";

export type { Notify, SectionKey } from "./person-card/profile-form";

/** "Kayıtlı: 1********34" — okunaklı */
function Saved({ value }: { value: string }) {
    return (
        <>
            Kayıtlı:{" "}
            <span className="font-mono font-medium tracking-wide text-foreground">{value}</span>
        </>
    );
}

function Ok({ children }: { children: React.ReactNode }) {
    return <span className="text-emerald-700 dark:text-emerald-400">✓ {children}</span>;
}

export function initials(person: Person) {
    return fullName(person)
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]!.toLocaleUpperCase("tr-TR"))
        .join("");
}

export { usePersonProfile, sortBy, errMsg } from "./person-card/use-person-profile";
export type { EditProps } from "./person-card/use-person-profile";
import type { EditProps } from "./person-card/use-person-profile";

const options = <T extends string>(labels: Record<T, string>) =>
    (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

/* ----------------------------- İletişim ---------------------------- */

/* --------------------------- İş bilgileri -------------------------- */

/* ------------------------------ Özlük ------------------------------ */

export function IdentitySection(props: EditProps & { userId: number; profile: PersonnelProfile }) {
    return (
        <div className="flex flex-col gap-3">
            <IdentityCard {...props} />
            <DocumentsSection userId={props.userId} documents={props.profile.sensitive?.documents ?? NO_DOCUMENTS} />
        </div>
    );
}

/** IBAN: "TR" sabit, sadece 24 rakam; "TR00 0000 …" gruplarıyla gösterir */
function IbanInput({
    id,
    value,
    onChange,
    invalid,
    disabled,
}: {
    id?: string;
    value: string;
    onChange: (value: string) => void;
    invalid?: boolean;
    disabled?: boolean;
}) {
    const n = value.replace(/^TR/i, "").replace(/\D/g, "").slice(0, 24);
    const shown = n.length > 2 ? `${n.slice(0, 2)} ${n.slice(2).replace(/(\d{4})(?=\d)/g, "$1 ")}` : n;
    return (
        <div
            className={cn(
                "flex h-8 w-full min-w-0 items-center overflow-hidden rounded-md border border-input bg-popover text-[13px] transition-colors focus-within:border-ring",
                invalid && "border-red-500 focus-within:border-red-500",
                disabled && "opacity-50",
            )}
        >
            <span className="flex h-full select-none items-center border-r border-input bg-secondary/60 px-2 font-mono font-semibold text-muted-foreground">
                TR
            </span>
            <input
                id={id}
                inputMode="numeric"
                autoComplete="off"
                disabled={disabled}
                aria-invalid={invalid || undefined}
                placeholder="00 0000 0000 0000 0000 0000 00"
                value={shown}
                onChange={(e) => {
                    const d = e.target.value.replace(/\D/g, "").slice(0, 24);
                    onChange(d ? `TR${d}` : "");
                }}
                className="h-full min-w-0 flex-1 bg-transparent px-2 font-mono tracking-wide tabular-nums outline-none placeholder:text-subtle disabled:cursor-not-allowed"
            />
        </div>
    );
}

function ClearToggle({ active, onToggle }: { active: boolean; onToggle: () => void }) {
    return (
        <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn("h-8 shrink-0", active && "border-red-500 text-red-600")}
            onClick={onToggle}
        >
            {active ? "Vazgeç" : "Sil"}
        </Button>
    );
}
