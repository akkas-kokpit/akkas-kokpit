/* ------------------------------------------------------------------ */
/* Demirbaş (zimmet) modülünün API tipleri. Tarihler "YYYY-MM-DD".     */
/* ------------------------------------------------------------------ */

export const ASSET_STATUSES = [
    "ASSIGNED", // Zimmette
    "IN_STOCK", // Depoda
    "FAULTY", // Arızalı
    "IN_SERVICE", // Serviste
] as const;

export type AssetStatusValue = (typeof ASSET_STATUSES)[number];

export const ASSET_EVENT_TYPES = [
    "CREATED",
    "ASSIGNED",
    "RETURNED",
    "SENT_TO_SERVICE",
    "RETURNED_FROM_SERVICE",
] as const;

export type AssetEventTypeValue = (typeof ASSET_EVENT_TYPES)[number];

/* ------------------------------ Yanıtlar ------------------------------ */

export type AssetCategoryItem = {
    id: number;
    name: string;
};

export type AssetPersonRef = {
    id: number;
    fullName: string;
};

/** Değişimde diğer cihaz */
export type AssetRef = {
    id: number;
    label: string;
};

export type AssetListItem = {
    id: number;
    category: AssetCategoryItem;
    brand: string;
    model: string;
    serialNumber: string | null;
    specifications: string | null;
    status: AssetStatusValue;

    /** Zimmette ise kimde ve hangi tarihten beri */
    holder: AssetPersonRef | null;
    assignedAt: string | null;

    /** Zimmette değilse son kullanan ve iade tarihi */
    lastHolder: AssetPersonRef | null;
    returnedAt: string | null;

    /** Arızalı ya da serviste ise */
    faultNote: string | null;
    service: {
        vendor: string | null;
        sentAt: string | null;
        expectedAt: string | null;
        ticketNo: string | null;
    } | null;

    /** Zimmette ise geçerli zimmet hareketi: tutanak ve değişim bilgisi */
    currentAssignment: {
        eventId: number;
        reportFileName: string | null;
        /** Bu cihaz, arızalı bir cihazın yerine verildiyse o cihaz */
        replacedAsset: AssetRef | null;
    } | null;

    createdAt: string;
    updatedAt: string;
};

export type AssetEventItem = {
    id: number;
    type: AssetEventTypeValue;
    date: string;
    statusAfter: AssetStatusValue;
    person: AssetPersonRef | null;
    relatedAsset: AssetRef | null;
    serviceVendor: string | null;
    note: string | null;
    reportFileName: string | null;
    actor: AssetPersonRef | null;
    createdAt: string;
};

export type AssetDetail = AssetListItem & {
    events: AssetEventItem[];
};

/* ------------------------------ İstekler ------------------------------ */

export type CreateAssetCategoryInput = {
    name: string;
};

export type CreateAssetInput = {
    categoryId: number;
    brand: string;
    model: string;
    serialNumber?: string | null;
    specifications?: string | null;
    /** Doluysa cihaz doğrudan bu personele zimmetlenir; boşsa depoya girer */
    userId?: number | null;
    /** Zimmet tarihi (userId doluysa). Boşsa bugün. */
    assignedAt?: string | null;
    note?: string | null;
    /** Arızalı iade edilen bir cihazın yerine veriliyorsa o cihaz */
    replacesAssetId?: number | null;
};

export type UpdateAssetInput = {
    categoryId?: number;
    brand?: string;
    model?: string;
    serialNumber?: string | null;
    specifications?: string | null;
    /** Sadece zimmetteki cihazda: zimmet tarihini düzeltir */
    assignedAt?: string;
};

export type AssignAssetInput = {
    userId: number;
    date: string;
    note?: string | null;
    /** Arızalı iade edilen bir cihazın yerine veriliyorsa o cihaz */
    replacesAssetId?: number | null;
};

export type ReturnAssetInput = {
    date: string;
    /** true: Arızalı olarak ayrılır, false: Depoya alınır */
    faulty: boolean;
    note?: string | null;
};

export type SendToServiceInput = {
    date: string;
    vendor: string;
    expectedAt?: string | null;
    ticketNo?: string | null;
    note?: string | null;
};

export type ReturnFromServiceInput = {
    date: string;
    /** true: Depoya alınır, false: Arızalı olarak kalır */
    fixed: boolean;
    note?: string | null;
};