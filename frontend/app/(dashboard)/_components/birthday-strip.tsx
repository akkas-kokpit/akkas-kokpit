"use client";

import { useEffect, useState } from "react";
import { CakeSlice, Check, X } from "lucide-react";

import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { useSeasonDay } from "@/hooks/use-season";
import {
  BIRTHDAY_MESSAGE_MAX_LENGTH,
  birthdayMessage,
  closeBirthdayStrip,
  fetchTodayBirthdays,
  isBirthdayStripClosed,
  sendBirthdayWish,
  type BirthdayPerson,
} from "@/lib/birthday";

import { ChatModal } from "./screens/chat/chat-ui";

/** Satır kalabalıklaşmasın: fazlası "+2 kişi" ile açılır */
const VISIBLE = 3;

/**
 * Ana sayfada tek ince satır: bugün doğum günü olan çalışanlar. "Kutla" hazır
 * mesajı açar; gönderilince KİS'te birebir sohbete düşer. Çarpı satırı o gün
 * için kapatır.
 */
export function BirthdayStrip({ userId }: { userId: number }) {
  const day = useSeasonDay();
  const [people, setPeople] = useState<BirthdayPerson[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [target, setTarget] = useState<BirthdayPerson | null>(null);
  const { toasts, showToast, dismissToast } = useToasts();

  useEffect(() => {
    if (!day) return;
    let cancelled = false;
    (isBirthdayStripClosed(userId, day) ? Promise.resolve([]) : fetchTodayBirthdays())
      .then((list) => {
        if (!cancelled) setPeople(list);
      })
      // Ana sayfa bu yüzden hata göstermesin; satır sadece çıkmaz
      .catch(() => {
        if (!cancelled) setPeople([]);
      });
    return () => {
      cancelled = true;
    };
  }, [day, userId]);

  function handleClose() {
    if (day) closeBirthdayStrip(userId, day);
    setPeople([]);
  }

  function handleSent(person: BirthdayPerson) {
    setPeople((list) =>
      list.map((item) => (item.id === person.id ? { ...item, wished: true } : item)),
    );
    setTarget(null);
    showToast({
      kind: "success",
      title: "Kutlamanız KİS'ten gönderildi",
      description: person.fullName,
    });
  }

  if (people.length === 0) return null;

  const visible = showAll ? people : people.slice(0, VISIBLE);
  const hidden = people.length - visible.length;

  return (
    <section
      aria-label="Bugün doğum günü olanlar"
      className="relative flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl border border-border bg-card py-1.5 pr-12 pl-4 text-sm"
    >
      <span className="flex min-h-10 items-center gap-2 text-muted-foreground">
        <CakeSlice className="size-4 text-teal-700 dark:text-primary" aria-hidden />
        Bugün doğum günü
      </span>
      {visible.map((person) => (
        <span key={person.id} className="flex min-h-10 items-center gap-2">
          <span className="font-medium">{person.fullName}</span>
          {person.wished ? (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Check className="size-3.5" aria-hidden />
              Kutladınız
            </span>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setTarget(person)}
              aria-label={`${person.fullName}: doğum gününü kutla`}
            >
              Kutla
            </Button>
          )}
        </span>
      ))}
      {hidden > 0 && (
        <Button type="button" variant="ghost" size="sm" onClick={() => setShowAll(true)}>
          +{hidden} kişi
        </Button>
      )}

      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={handleClose}
        aria-label="Doğum günü satırını kapat"
        title="Bugün gösterme"
        className="absolute top-2 right-2"
      >
        <X />
      </Button>

      {target && (
        <WishDialog
          key={target.id}
          person={target}
          onClose={() => setTarget(null)}
          onSent={() => handleSent(target)}
        />
      )}
      <Toaster toasts={toasts} onDismiss={dismissToast} />
    </section>
  );
}

function WishDialog({
  person,
  onClose,
  onSent,
}: {
  person: BirthdayPerson;
  onClose: () => void;
  onSent: () => void;
}) {
  const [message, setMessage] = useState(() => birthdayMessage(person.fullName));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSend() {
    setSending(true);
    setError(null);
    try {
      await sendBirthdayWish(person.id, message);
      onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kutlama gönderilemedi.");
      setSending(false);
    }
  }

  return (
    <ChatModal
      title="Doğum günü mesajı"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            type="button"
            onClick={() => void handleSend()}
            disabled={sending || message.trim() === ""}
          >
            {sending ? "Gönderiliyor…" : "Kutlamayı gönder"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-2 px-5 py-4">
        <label htmlFor="birthday-message" className="text-sm text-muted-foreground">
          Alıcı: <span className="font-medium text-foreground">{person.fullName}</span>
        </label>
        <textarea
          id="birthday-message"
          rows={6}
          maxLength={BIRTHDAY_MESSAGE_MAX_LENGTH}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          className="w-full resize-none rounded-lg border border-input bg-background px-3 py-2.5 text-base leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 sm:text-sm"
        />
        <p className="flex justify-between gap-3 text-xs text-muted-foreground">
          <span>Dilediğiniz gibi değiştirebilirsiniz.</span>
          <span className="tabular-nums">
            {message.length}/{BIRTHDAY_MESSAGE_MAX_LENGTH}
          </span>
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </ChatModal>
  );
}
