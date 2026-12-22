import { orNull } from "../person-card-ui";
import type {
    EmploymentStatus,
    Gender,
    MaritalStatus,
    PersonnelProfile,
    PersonnelProfileInput,
    WorkType,
} from "@/lib/personnel";
import { PERSONAL_EMAIL_MAX, PLATE_RE } from "@/lib/personnel";
import { PDKS_DEFAULT_END_TIME, PDKS_DEFAULT_START_TIME } from "@/lib/pdks-lunch";

/* ------------------------------------------------------------------ */
/* Tipler                                                              */
/* ------------------------------------------------------------------ */

export type Notify = (input: {
    kind: "success" | "error";
    title: string;
    description?: string;
}) => void;

export type SectionKey = "general" | "org" | "contact" | "work" | "shift" | "identity";

/** Düzenleme formu: tüm alanlar metin; boş metin = temizle */
export type Draft = {
    birthDate: string;
    gender: Gender | "";
    maritalStatus: MaritalStatus | "";

    companyId: string;
    jobTitleId: string;
    employmentStatus: EmploymentStatus;

    extension: string;
    /** Her satır bir kutu; boş satırlar kaydederken atılır */
    personalEmails: string[];
    personalPhone: string;
    personalVehiclePlate: string;
    personalVehicleModel: string;
    outlookPassword: string; // boş = değiştirme
    clearOutlookPassword: boolean;

    officialStartDate: string;
    leaveDate: string;
    leaveReason: string;
    workType: WorkType | "";
    hasBes: boolean | null;
    hasIep: boolean | null;

    // Mesai / vardiya bilgisi
    shiftName: string;
    shiftStartTime: string; // "SS:DD"
    shiftEndTime: string;
    /** Günlük net çalışma süresi "S:DD"; boş = saatlerden hesapla */
    shiftDaily: string;

    tcNo: string; // boş = değiştirme
    clearTcNo: boolean;
    iban: string; // boş = değiştirme
    clearIban: boolean;
    address: string;
};

export type Errors = Partial<Record<keyof Draft, string>>;

/* ------------------------------------------------------------------ */
/* Doğrulama (backend de aynı kontrolü yapar; bu sadece hızlı uyarı)   */
/* ------------------------------------------------------------------ */

export function isValidTcNo(value: string): boolean {
    if (!/^[1-9]\d{10}$/.test(value)) return false;
    const d = value.split("").map(Number);
    const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
    const even = d[1]! + d[3]! + d[5]! + d[7]!;
    const d10 = (((odd * 7 - even) % 10) + 10) % 10;
    const d11 = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
    return d[9] === d10 && d[10] === d11;
}

export function isValidIban(value: string): boolean {
    if (!/^TR\d{24}$/.test(value)) return false;
    const r = (value.slice(4) + value.slice(0, 4)).replace(/[A-Z]/g, (c) =>
        String(c.charCodeAt(0) - 55),
    );
    let rem = 0;
    for (const ch of r) rem = (rem * 10 + Number(ch)) % 97;
    return rem === 1;
}

/** "8:30" / "8" → 510 dk; boş veya geçersiz → null */
export function durationToMinutes(value: string): number | null {
    const m = /^(\d{1,2})(?::([0-5]\d))?$/.exec(value.trim());
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2] ?? 0);
}

/** 510 → "8:30" */
export function minutesToDuration(minutes: number | null): string {
    if (minutes == null) return "";
    return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
/** Boş satırları atar, küçük harfe çevirir, tekrarları bir kez tutar */
export const cleanEmails = (list: string[]) => [
    ...new Set(list.map((v) => v.trim().toLocaleLowerCase("tr-TR")).filter(Boolean)),
];
export const digits = (v: string) => v.replace(/\D/g, "");
export const ibanClean = (v: string) => v.replace(/\s+/g, "").toUpperCase();

/** Ad/soyad alanları: harf, boşluk, kesme, tire ve nokta dışındakileri atar */
/** 0 ile başlayan 11 hane (cep veya sabit hat) */
const isPhone = (v: string) => /^0\d{10}$/.test(digits(v));

/* ------------------------------------------------------------------ */
/* Profil ↔ form                                                       */
/* ------------------------------------------------------------------ */

export function toDraft(p: PersonnelProfile): Draft {
    const s = p.sensitive;
    return {
        birthDate: p.birthDate ?? "",
        gender: p.gender ?? "",
        maritalStatus: s?.maritalStatus ?? "",

        companyId: p.company ? String(p.company.id) : "",
        jobTitleId: p.jobTitle ? String(p.jobTitle.id) : "",
        employmentStatus: p.employmentStatus,

        extension: p.extension ?? "",
        personalEmails: s?.personalEmails.length ? [...s.personalEmails] : [""],
        personalPhone: s?.personalPhone ?? "",
        personalVehiclePlate: s?.personalVehiclePlate ?? "",
        personalVehicleModel: s?.personalVehicleModel ?? "",
        outlookPassword: "",
        clearOutlookPassword: false,

        officialStartDate: s?.officialStartDate ?? "",
        leaveDate: s?.leaveDate ?? "",
        leaveReason: s?.leaveReason ?? "",
        workType: p.workType ?? "",
        hasBes: s?.hasBes ?? null,
        hasIep: s?.hasIep ?? null,

        shiftName: p.shift?.name ?? "",
        // Girilmemişse genel mesai hazır gelir (08:45–18:30); kaydedince kişiye yazılır
        shiftStartTime: p.shift?.startTime ?? PDKS_DEFAULT_START_TIME,
        shiftEndTime: p.shift?.endTime ?? PDKS_DEFAULT_END_TIME,
        shiftDaily: minutesToDuration(p.shift?.dailyMinutes ?? null),

        tcNo: "",
        clearTcNo: false,
        iban: "",
        clearIban: false,
        address: s?.address ?? "",
    };
}

/** Sadece düzenlenen bölümün alanlarını gönderir. */
export function buildPayload(section: SectionKey, d: Draft): PersonnelProfileInput {
    switch (section) {
        case "general":
            return {
                birthDate: d.birthDate || null,
                gender: d.gender || null,
                maritalStatus: d.maritalStatus || null,
            };
        case "org":
            return {
                companyId: d.companyId ? Number(d.companyId) : null,
                jobTitleId: d.jobTitleId ? Number(d.jobTitleId) : null,
                employmentStatus: d.employmentStatus,
            };
        case "contact":
            return {
                extension: orNull(d.extension),
                personalEmails: cleanEmails(d.personalEmails),
                personalPhone: orNull(d.personalPhone),
                personalVehiclePlate: orNull(d.personalVehiclePlate),
                personalVehicleModel: orNull(d.personalVehicleModel),
            };
        case "work":
            return {
                officialStartDate: d.officialStartDate || null,
                leaveDate: d.leaveDate || null,
                leaveReason: orNull(d.leaveReason),
                workType: d.workType || null,
                hasBes: d.hasBes,
                hasIep: d.hasIep,
                // Ayrılış tarihi silinirse tekrar "Çalışıyor"
                ...(d.leaveDate ? {} : { employmentStatus: "WORKING" as const }),
            };
        case "shift":
            return {
                shiftName: orNull(d.shiftName),
                shiftStartTime: d.shiftStartTime || null,
                shiftEndTime: d.shiftEndTime || null,
                shiftDailyMinutes: durationToMinutes(d.shiftDaily),
            };
        case "identity": {
            const payload: PersonnelProfileInput = { address: orNull(d.address) };
            if (d.clearTcNo) payload.tcNo = null;
            else if (d.tcNo.trim()) payload.tcNo = digits(d.tcNo);
            if (d.clearIban) payload.iban = null;
            else if (d.iban.trim()) payload.iban = ibanClean(d.iban);
            return payload;
        }
    }
}

/** Tek bir alanın hatası (yazarken/çıkarken ve kaydederken aynı kural) */
export function fieldError(key: keyof Draft, d: Draft): string | undefined {
    switch (key) {
        case "personalEmails": {
            const list = cleanEmails(d.personalEmails);
            if (list.some((v) => /[^\x21-\x7E]/.test(v))) return "E-posta adresinde Türkçe karakter olamaz.";
            const bad = list.find((v) => !isEmail(v));
            if (bad) return `Geçerli bir e-posta girin: ${bad}`;
            return list.length > PERSONAL_EMAIL_MAX
                ? `En fazla ${PERSONAL_EMAIL_MAX} şahsi e-posta eklenebilir.`
                : undefined;
        }
        case "personalPhone": {
            const v = d.personalPhone.trim();
            return v && !isPhone(v) ? "0 ile başlayan 11 haneli bir numara girin." : undefined;
        }
        case "personalVehiclePlate": {
            const v = d.personalVehiclePlate.replace(/\s/g, "").toLocaleUpperCase("en-US");
            return v && !PLATE_RE.test(v) ? "Plaka 34 ABC 123 biçiminde olmalı." : undefined;
        }
        case "extension": {
            const v = d.extension.trim();
            return v && !/^\d{2,6}$/.test(v) ? "Dahili 2–6 haneli olmalı." : undefined;
        }
        case "shiftEndTime":
            return d.shiftStartTime && d.shiftEndTime && d.shiftEndTime <= d.shiftStartTime
                ? "Bitiş saati başlangıçtan sonra olmalı."
                : undefined;
        case "shiftDaily": {
            const v = d.shiftDaily.trim();
            if (!v) return undefined;
            const minutes = durationToMinutes(v);
            return minutes == null || minutes < 1 || minutes > 24 * 60
                ? "Süreyi S:DD biçiminde girin (örn. 8:30)."
                : undefined;
        }
        case "leaveDate":
            return d.leaveDate && d.officialStartDate && d.leaveDate < d.officialStartDate
                ? "Ayrılış tarihi işe başlamadan önce olamaz."
                : undefined;
        case "tcNo":
            return !d.clearTcNo && d.tcNo.trim() && !isValidTcNo(digits(d.tcNo))
                ? "Geçersiz TC kimlik no (11 hane ve kontrol haneleri tutmalı)."
                : undefined;
        case "iban": {
            if (d.clearIban || !d.iban.trim()) return undefined;
            const iban = ibanClean(d.iban);
            if (!/^TR\d{24}$/.test(iban)) return "IBAN, TR ile birlikte 26 karakter (TR + 24 rakam) olmalıdır.";
            return isValidIban(iban) ? undefined : "IBAN kontrol basamakları geçersiz. Lütfen numarayı kontrol edin.";
        }
        default:
            return undefined;
    }
}

const SECTION_FIELDS: Partial<Record<SectionKey, (keyof Draft)[]>> = {
    contact: ["extension", "personalEmails", "personalPhone", "personalVehiclePlate"],
    work: ["leaveDate"],
    shift: ["shiftEndTime", "shiftDaily"],
    identity: ["tcNo", "iban"],
};

export function validate(section: SectionKey, d: Draft): Errors {
    const e: Errors = {};
    for (const key of SECTION_FIELDS[section] ?? []) {
        const msg = fieldError(key, d);
        if (msg) e[key] = msg;
    }
    return e;
}

