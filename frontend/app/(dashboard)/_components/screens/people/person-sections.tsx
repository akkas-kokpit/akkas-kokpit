"use client";

// Eski import yollarını koruyan giriş dosyası.
// Bölümlerin gerçek uygulamaları person-card/ klasöründedir.

import type { Person } from "@/lib/users";
import { fullName } from "@/lib/users";
import type { PersonnelProfile } from "@/lib/personnel";
import { IdentityCard } from "./person-card/identity-section";
import { DocumentsSection, NO_DOCUMENTS } from "./person-card/documents-section";
import type { EditProps } from "./person-card/use-person-profile";

export { GeneralSection } from "./person-card/general-section";
export { OrgSection } from "./person-card/org-section";
export { ContactSection } from "./person-card/contact-section";
export { WorkSection } from "./person-card/work-section";
export { ShiftSection } from "./person-card/shift-section";
export { FamilySection } from "./person-card/family-section";
export { EmergencySection } from "./person-card/emergency-section";
export { LogsSection } from "./person-card/logs-section";
export { DocumentsSection, StatusChip } from "./person-card/documents-section";
export { usePersonProfile, sortBy, errMsg } from "./person-card/use-person-profile";
export type { EditProps } from "./person-card/use-person-profile";
export type { Notify, SectionKey } from "./person-card/profile-form";

export function initials(person: Person): string {
    return fullName(person)
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]!.toLocaleUpperCase("tr-TR"))
        .join("");
}

// Özlük kartı ve evrak listesi aynı düzen içinde kalır.
export function IdentitySection(props: EditProps & { userId: number; profile: PersonnelProfile }) {
    return (
        <div className="flex flex-col gap-3">
            <IdentityCard {...props} />
            <DocumentsSection
                userId={props.userId}
                documents={props.profile.sensitive?.documents ?? NO_DOCUMENTS}
            />
        </div>
    );
}
