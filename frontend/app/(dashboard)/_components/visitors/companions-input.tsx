"use client";

import { useState, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatPersonName } from "@/lib/visitors";

const MAX_COMPANIONS = 50;

/**
 * Ziyaretçiyle birlikte gelenlerin adları. Ad yazılıp Enter'a ya da "Ekle"ye
 * basılınca listeye eklenir. Alandan çıkılırken yazılı kalan ad da eklenir,
 * böylece "Ekle"ye basmayı unutan kullanıcının yazdığı kaybolmaz.
 */
export function CompanionsInput({
    id,
    value,
    onChange,
    inputClass,
}: {
    id: string;
    value: string[];
    onChange: (next: string[]) => void;
    inputClass: string;
}) {
    const [draft, setDraft] = useState("");
    const [hint, setHint] = useState<string | null>(null);

    function add() {
        const name = formatPersonName(draft);
        if (!name) return;

        if (name.length < 2) {
            setHint("Adı en az 2 harf yazın.");
            return;
        }
        if (value.some((item) => item.toLocaleLowerCase("tr-TR") === name.toLocaleLowerCase("tr-TR"))) {
            setHint("Bu kişi zaten listede.");
            setDraft("");
            return;
        }
        if (value.length >= MAX_COMPANIONS) {
            setHint(`En fazla ${MAX_COMPANIONS} kişi eklenebilir.`);
            return;
        }

        onChange([...value, name]);
        setDraft("");
        setHint(null);
    }

    function remove(index: number) {
        onChange(value.filter((_, i) => i !== index));
    }

    function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        // Enter formu göndermesin, kişiyi eklesin
        if (event.key === "Enter") {
            event.preventDefault();
            add();
        }
        // Boş alanda geri silme son eklenen kişiyi kaldırır
        if (event.key === "Backspace" && draft === "" && value.length > 0) {
            remove(value.length - 1);
        }
    }

    return (
        <div className="flex flex-col gap-2">
            <div className="flex gap-2">
                <input
                    id={id}
                    className={inputClass}
                    maxLength={120}
                    placeholder="Ad soyad yazıp Enter'a basın"
                    value={draft}
                    onChange={(e) => {
                        setDraft(e.target.value);
                        setHint(null);
                    }}
                    onKeyDown={handleKeyDown}
                    onBlur={add}
                />
                <Button
                    type="button"
                    variant="outline"
                    className="h-10 px-3"
                    onClick={add}
                    disabled={!draft.trim()}
                >
                    <Plus className="size-4" aria-hidden />
                    Ekle
                </Button>
            </div>

            {hint && <p className="text-xs text-destructive">{hint}</p>}

            {value.length > 0 && (
                <ul className="flex flex-wrap gap-1.5" aria-label="Yanındakiler">
                    {value.map((name, index) => (
                        <li
                            key={name}
                            className="inline-flex items-center gap-1 rounded-full border border-input bg-muted py-0.5 pl-2.5 pr-1 text-sm"
                        >
                            {name}
                            <button
                                type="button"
                                onClick={() => remove(index)}
                                className="rounded-full p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                                aria-label={`${name} kişisini kaldır`}
                            >
                                <X className="size-3.5" aria-hidden />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}