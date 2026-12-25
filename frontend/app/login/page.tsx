
"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleAlert, Eye, EyeOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getHomePath, login } from "@/lib/auth";
import { getSessionUser } from "@/lib/auth-storage";
import { KokpitLogo } from "@/components/brand/kokpit-logo";
import { HolyMosque, HolyNight } from "@/components/season/holy-night";
import { SnowPlayground } from "@/components/season/snow-playground";
import { WinterDigits, WinterNight } from "@/components/season/winter-night";
import { useHolyDay, useWinter } from "@/hooks/use-season";
import { cn } from "@/lib/utils";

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
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Kış / yeni yıl teması (tarihler: lib/season.ts); süresi bitince ekran eski haline döner
  const winter = useWinter();
  // Kandil, Ramazan ve bayram: camili, mahyalı gece manzarası
  const holy = useHolyDay();
  /** Tam ekran manzara var: form beyaz kart olarak üstünde durur */
  const scenic = winter.active || holy !== null;
  const pageRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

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
    <main
      ref={pageRef}
      className={cn(
        "flex min-h-screen",
        scenic && "relative overflow-hidden",
        winter.active && "touch-pan-y",
      )}
    >
      {winter.active && (
        <>
          <WinterNight />
          <SnowPlayground areaRef={pageRef} cardRef={cardRef} />
        </>
      )}
      {holy && <HolyNight mahya={holy.mahya ?? ""} />}

      {winter.active ? (
        <section className="relative hidden min-w-0 flex-1 flex-col gap-4 px-[6vw] pt-[clamp(40px,11vh,120px)] xl:flex">
          <KokpitLogo variant="beyaz" className="w-40" />
          <h2 className="text-[34px] leading-tight font-semibold text-white">
            {winter.newYear ? "Hoş geldin" : "Yeni yıla doğru"}
          </h2>
        </section>
      ) : holy ? (
        <section className="relative hidden min-w-0 flex-1 flex-col justify-between gap-4 px-[6vw] pt-[clamp(28px,8vh,72px)] pb-[clamp(18px,3.4vh,34px)] xl:flex">
          <KokpitLogo variant="beyaz" className="w-32" />
          <h2 className="text-[30px] leading-tight font-semibold text-white">
            {holy.title("")}
          </h2>
        </section>
      ) : (
        <section className="relative hidden min-w-0 flex-1 flex-col justify-center overflow-hidden border-r border-sidebar-border bg-sidebar px-12 py-14 text-sidebar-foreground md:flex lg:px-20">
          <div className="relative flex max-w-[480px] flex-col gap-10">
            <KokpitLogo variant="beyaz" className="w-40 lg:w-52" />

            <div className="h-1 w-14 rounded-full bg-sidebar-primary" />

            <div className="flex flex-col gap-4">
              <h2 className="text-[34px] leading-[1.1] font-semibold tracking-tight text-sidebar-accent-foreground lg:text-[42px]">
                Şirketin işleri,
                <br />
                tek ekranda.
              </h2>
              <p className="text-[16px] leading-relaxed text-sidebar-foreground/75 lg:text-[17px]">
                Akkaş Group iç yönetim paneli.
              </p>
            </div>
          </div>

          <span className="absolute bottom-10 left-12 font-mono text-xs tracking-[0.06em] text-sidebar-foreground/50 lg:left-20">
            AKKAŞ GROUP
          </span>
        </section>
      )}

      <section
        className={cn(
          "flex min-w-0 flex-1 items-center justify-center px-6 py-14",
          scenic && "relative max-xl:flex-col max-xl:py-8",
        )}
      >
        {/* Telefon ve tablet: logo gökyüzünde, 2027 formun arkasından yükselir */}
        {winter.active && (
          <div className="flex flex-col items-center xl:hidden">
            <KokpitLogo variant="beyaz" className="w-28" />
            <p className="mt-2 text-lg font-semibold text-white">
              {winter.newYear ? "Hoş geldin" : "Yeni yıla doğru"}
            </p>
            <WinterDigits className="season-digits-narrow" />
          </div>
        )}
        {/* Mübarek günlerde: logo, cami ve dilek formun üstünde */}
        {holy && (
          <div className="flex flex-col items-center xl:hidden">
            <KokpitLogo variant="beyaz" className="relative w-24" />
            <HolyMosque mahya={holy.mahya ?? ""} />
            <p className="relative mb-10 text-center text-xl font-semibold text-white sm:mb-12">
              {holy.title("")}
            </p>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className={cn(
            "flex w-full max-w-[380px] flex-col gap-7",
            scenic && "relative isolate sm:max-w-[344px]",
          )}
          noValidate
        >
          {/* Beyaz kart (kışın üstünde kar birikir): formun arkasında durur, yerleşimi kaydırmaz */}
          {scenic && (
            <div
              ref={cardRef}
              aria-hidden="true"
              className="absolute -inset-x-4 -inset-y-6 -z-10 rounded-[20px] bg-card shadow-[0_24px_60px_rgb(4_26_34/0.45)] sm:-inset-x-7 sm:-inset-y-8"
            />
          )}

          {/* Telefonda logo: zemin seçili temanın rengini alır (masaüstündeki sol panel gibi) */}
          {!scenic && (
            <div className="flex w-full items-center justify-center rounded-lg bg-sidebar px-6 py-4 md:hidden">
              <KokpitLogo variant="beyaz" className="w-32" />
            </div>
          )}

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

              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  className="h-12 bg-popover px-3.5 pr-12 text-[15px]"
                />

                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? "Şifreyi gizle" : "Şifreyi göster"
                  }
                  aria-pressed={showPassword}
                  className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center justify-center text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {showPassword ? (
                    <EyeOff className="size-5" aria-hidden="true" />
                  ) : (
                    <Eye className="size-5" aria-hidden="true" />
                  )}
                </button>
              </div>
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
