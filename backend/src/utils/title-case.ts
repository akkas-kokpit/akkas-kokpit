/**
 * Unvanlarda her kelimenin baş harfi büyük, diğerleri küçük:
 * "iş güvenliği uzmanı" -> "İş Güvenliği Uzmanı".
 * Bağlaçlar ilk kelime değilse küçük kalır: "Satış ve Pazarlama Uzmanı".
 * Tamamı büyük yazılmış kısa kısaltmalar (İK, OSGB, KVKK, IT) olduğu gibi kalır.
 */

const TR_SMALL = new Set(["ve", "veya", "ile", "ya", "da", "de", "için"]);
const EN_SMALL = new Set(["and", "or", "of", "for", "the", "to", "in", "a", "an", "at", "on"]);

function makeTitleCase(locale: "tr-TR" | "en-US", small: Set<string>) {
    const upper = (s: string) => s.toLocaleUpperCase(locale);
    const lower = (s: string) => s.toLocaleLowerCase(locale);

    return (value: string): string => {
        // Unvanın tamamı büyük harfle yazıldıysa ("PROJE UZMANI") kısaltma aranmaz
        const allLetters = value.replace(/[^\p{L}]/gu, "");
        const allCaps = allLetters.length > 0 && allLetters === upper(allLetters);
        let first = true;
        return value
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((word) => {
                const isFirst = first;
                first = false;
                if (!isFirst && small.has(lower(word))) return lower(word);
                // Kısaltma: harflerin hepsi büyük ve en fazla 5 harf (İK, OSGB, KVKK)
                const letters = word.replace(/[^\p{L}]/gu, "");
                if (!allCaps && letters.length >= 2 && letters.length <= 5 && letters === upper(letters)) {
                    return word;
                }
                // "/", "-", "(" gibi işaretlerle ayrılan her parça ayrı büyür
                return lower(word).replace(/\p{L}+/gu, (part) => upper(part.charAt(0)) + part.slice(1));
            })
            .join(" ");
    };
}

export const titleCaseTr = makeTitleCase("tr-TR", TR_SMALL);
export const titleCaseEn = makeTitleCase("en-US", EN_SMALL);


/**
 * Kişi adı: her kelimenin ve tireyle ayrılan her parçanın ilk harfi büyük,
 * gerisi küçük. "havin ögel" -> "Havin Ögel", "AYŞE NUR-İNCE" -> "Ayşe Nur-İnce".
 * Unvanlardan farklı olarak kısaltma ya da bağlaç ayrımı yapılmaz.
 */
export function titleCaseName(value: string): string {
    return value
        .trim()
        .replace(/\s+/g, " ")
        .toLocaleLowerCase("tr-TR")
        .replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toLocaleUpperCase("tr-TR"));
}