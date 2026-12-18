/**
 * OSGB Akkaş (Özgür Bey'in API'si) istemcisi. Kokpit, günlük rapora eklenecek
 * OSGB hareketlerini "aksiyon raporu" endpoint'inden API_USER olarak çeker.
 *
 * Ayarlar .env'den okunur:
 *   OSGB_API_BASE_URL  ör. http://client.prokvk.com.tr:4002 (test), :4001 (canlı)
 *   OSGB_API_USERNAME  API_USER rolündeki kullanıcı kodu
 *   OSGB_API_PASSWORD  o kullanıcının şifresi
 * Biri eksikse entegrasyon kapalıdır (isConfigured false); rapor normal çalışır.
 */

const REQUEST_TIMEOUT_MS = 8000;
/** Token, süresi dolmadan bu kadar önce yenilenir. */
const TOKEN_EXPIRY_MARGIN_MS = 60_000;

/** GET /audit/osgb-actions/report cevabındaki bir kayıt. ID'ler metin ya da sayı gelebilir. */
export type OsgbActionReportItem = {
    aksiyonId: number | string;
    companyId: number | string | null;
    companyUnvan?: string | null;
    aksiyonUserId?: number | string | null;
    aksiyonModuleId?: number | string | null;
    aksiyonPkId: number | string | null;
    oldStatusId?: number | null;
    newStatusId?: number | null;
    aksiyonType: number;
    aksiyonTarihi: string;
    recordDate?: string | null;
    recordUserName?: string | null;
    changeData?: Record<string, unknown> | null;
};

export class OsgbApiError extends Error {
    constructor(
        message: string,
        readonly status?: number,
    ) {
        super(message);
        this.name = "OsgbApiError";
    }
}

type Settings = { baseUrl: string; username: string; password: string };

function readSettings(): Settings | null {
    const baseUrl = process.env.OSGB_API_BASE_URL?.trim().replace(/\/+$/, "");
    const username = process.env.OSGB_API_USERNAME?.trim();
    const password = process.env.OSGB_API_PASSWORD;

    if (!baseUrl || !username || !password) return null;

    return { baseUrl, username, password };
}

export class OsgbApiClient {
    private token: string | null = null;
    private tokenExpiresAt = 0;
    private loginPromise: Promise<string> | null = null;

    get isConfigured(): boolean {
        return readSettings() !== null;
    }

    /**
     * Aksiyon raporu. Tarihler YYYY-MM-DD; OSGB tarafı filtreyi UTC gününe göre
     * uygular, bu yüzden çağıran gerekirse bir gün geniş ister.
     */
    async getActionReport(params: {
        startDate: string;
        endDate: string;
        userKod: string;
    }): Promise<OsgbActionReportItem[]> {
        const query = new URLSearchParams(params).toString();
        const body = await this.authorizedGet(
            `/audit/osgb-actions/report?${query}`,
        );

        if (!Array.isArray(body)) {
            throw new OsgbApiError("OSGB aksiyon raporu beklenen biçimde değil.");
        }

        return body as OsgbActionReportItem[];
    }

    private async authorizedGet(path: string): Promise<unknown> {
        const settings = this.requireSettings();
        let token = await this.getToken(settings);
        let response = await this.request(settings, path, token);

        // Token sunucu tarafında geçersizleştiyse bir kez yeniden giriş yapılır.
        if (response.status === 401) {
            this.clearToken();
            token = await this.getToken(settings);
            response = await this.request(settings, path, token);
        }

        if (!response.ok) {
            throw new OsgbApiError(
                `OSGB isteği başarısız: ${response.status}`,
                response.status,
            );
        }

        return response.json();
    }

    private request(settings: Settings, path: string, token: string) {
        return fetch(`${settings.baseUrl}${path}`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
    }

    private async getToken(settings: Settings): Promise<string> {
        if (this.token && Date.now() < this.tokenExpiresAt) {
            return this.token;
        }

        // Aynı anda gelen istekler tek girişi paylaşır.
        this.loginPromise ??= this.login(settings).finally(() => {
            this.loginPromise = null;
        });

        return this.loginPromise;
    }

    private async login(settings: Settings): Promise<string> {
        const response = await fetch(`${settings.baseUrl}/auth/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                email: settings.username,
                password: settings.password,
            }),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });

        if (!response.ok) {
            throw new OsgbApiError(
                `OSGB girişi başarısız: ${response.status}`,
                response.status,
            );
        }

        const body = (await response.json()) as {
            access_token?: unknown;
            access_expires_in?: unknown;
        };

        if (typeof body.access_token !== "string" || !body.access_token) {
            throw new OsgbApiError("OSGB girişinde token dönmedi.");
        }

        const expiresInSeconds =
            typeof body.access_expires_in === "number" &&
            body.access_expires_in > 0
                ? body.access_expires_in
                : 900;

        this.token = body.access_token;
        this.tokenExpiresAt =
            Date.now() + expiresInSeconds * 1000 - TOKEN_EXPIRY_MARGIN_MS;

        return this.token;
    }

    private clearToken() {
        this.token = null;
        this.tokenExpiresAt = 0;
    }

    private requireSettings(): Settings {
        const settings = readSettings();

        if (!settings) {
            throw new OsgbApiError("OSGB API ayarları tanımlı değil.");
        }

        return settings;
    }
}

/** Uygulama genelinde tek istemci: token tüm isteklerde paylaşılır. */
export const osgbApiClient = new OsgbApiClient();
