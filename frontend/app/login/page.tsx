"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CircleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getHomePath, login } from "@/lib/auth";
import { getSessionUser } from "@/lib/auth-storage";

/**
 * Panele tam sayfa yenilemeyle geçilir. Böylece Next.js'in hafızasındaki eski
 * sayfalar (önceki oturumda bakılan sayfa, "Giriş yapılıyor..." durumu) temizlenir.
 */
function goTo(path: string) {
  window.location.replace(path);
}

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const user = getSessionUser();

    if (user) {
      goTo(getHomePath(user));
      return;
    }

    // Sayfa hafızadan geri geldiyse buton takılı kalmasın
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsSubmitting(false);
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const user = await login(email, password);
      goTo(getHomePath(user));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Giriş yapılamadı.");
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen">
      <section className="hidden min-w-0 flex-1 flex-col justify-between gap-12 border-r border-border bg-card px-16 py-14 md:flex">
        <div className="flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-base font-bold text-primary-foreground">
            AK
          </div>
          <span className="font-mono text-sm tracking-[0.18em] text-muted-foreground">
            AKKAŞ KOKPİT
          </span>
        </div>

        <div className="flex max-w-[460px] flex-col gap-5">
          <h2 className="text-[44px] leading-[1.1] font-semibold tracking-tight">
            Şirketin işleri,
            <br />
            tek ekranda.
          </h2>
          <p className="text-[17px] leading-relaxed text-muted-foreground">
            Akkaş Group iç yönetim paneli.
          </p>
        </div>

        <span className="font-mono text-xs tracking-[0.06em] text-subtle">
          AKKAŞ GROUP
        </span>
      </section>

      <section className="flex min-w-0 flex-1 items-center justify-center px-6 py-14">
        <form
          onSubmit={handleSubmit}
          className="flex w-full max-w-[380px] flex-col gap-7"
          noValidate
        >
          <div className="flex flex-col gap-2">
            <h1 className="text-[28px] font-semibold tracking-tight">
              Giriş yap
            </h1>
            <p className="text-[15px] text-muted-foreground">
              Kurumsal e-posta adresin ve şifrenle giriş yap.
            </p>
          </div>

          <div className="flex flex-col gap-[18px]">
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">E-posta</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="ad.soyad@firma.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                className="h-12 bg-popover px-3.5 text-[15px]"
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="password">Şifre</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                className="h-12 bg-popover px-3.5 text-[15px]"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{error}</span>
            </div>
          )}

          <Button
            type="submit"
            disabled={isSubmitting || !email || !password}
            className="h-12 text-[15px] font-semibold"
          >
            {isSubmitting ? "Giriş yapılıyor..." : "Giriş yap"}
          </Button>

          <p className="text-[13px] leading-relaxed text-subtle">
            İlk girişinde sana verilen başlangıç şifresini kullan. Ardından
            kendi şifreni belirlemen istenecek.
          </p>
        </form>
      </section>
    </main>
  );
}
