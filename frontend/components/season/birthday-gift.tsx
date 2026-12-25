"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

import { PersonAvatar } from "@/components/person-avatar";

import { Balloon, BALLOON_COLORS } from "./birthday-band";
import "./birthday.css";

/** Kapağın açılmasından önce kutunun sallandığı süre */
const SHAKE_MS = 1000;

const WISHES = ["Sağlık", "Huzur", "Mutluluk", "Başarı", "Bereket", "Neşe", "Şans", "Sevgi"];

/** Balonların yeri birthday.css'te (sıraya göre); telefonda ilk altısı görünür */
const WISH_COLORS = [0, 1, 3, 2, 1, 0, 3, 2];

const RAYS = Array.from({ length: 10 }, (_, index) => (index * Math.PI) / 5);

/** Konfeti her açılışta aynı dağılır; rastgele görünmesi için sayılar karıştırılır */
const CONFETTI = Array.from({ length: 60 }, (_, index) => {
  const mix = (seed: number) => {
    const value = Math.sin((index + 1) * seed) * 43758.5453;
    return value - Math.floor(value);
  };
  return {
    left: `${(mix(12.9) * 100).toFixed(1)}%`,
    width: Math.round(6 + mix(7.3) * 5),
    height: Math.round(8 + mix(3.1) * 8),
    background: [...BALLOON_COLORS, "#1fa3b0"][index % 5],
    animationDuration: `${(3.2 + mix(5.1) * 2.6).toFixed(2)}s`,
    animationDelay: `${(mix(9.7) * 1.8).toFixed(2)}s`,
  };
});

type Phase = "closed" | "shaking" | "open";

type Props = {
  person: { id: number; firstName: string; lastName: string };
  fullName: string;
  onClose: () => void;
};

/**
 * Doğum günü hediye kutusu: dokununca açılır, içinden kutlama kartı ve
 * balonlar çıkar; her balonda bir dilek saklıdır.
 */
export function BirthdayGift({ person, fullName, onClose }: Props) {
  const [phase, setPhase] = useState<Phase>("closed");
  const [popped, setPopped] = useState<number[]>([]);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    dialog.current?.focus({ preventScroll: true });
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    if (phase === "shaking") {
      const timer = window.setTimeout(() => setPhase("open"), SHAKE_MS);
      return () => window.clearTimeout(timer);
    }
    // Basılan düğme ekrandan kalktı; odak pencerede kalsın
    if (phase === "open") dialog.current?.focus({ preventScroll: true });
  }, [phase]);

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    // Klavye odağı pencerenin içinde kalır
    const buttons = [...(dialog.current?.querySelectorAll("button") ?? [])].filter(
      (button) => !button.disabled && button.offsetParent !== null,
    );
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  const greeting = `İyi ki doğdunuz${fullName ? `, Sayın ${fullName}` : ""}`;
  const open = phase === "open";

  return createPortal(
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      aria-label="Doğum günü kutlaması"
      onKeyDown={handleKeyDown}
      className={`birthday-gift is-${phase}`}
    >
      <div aria-hidden="true" className="birthday-stage-light" />

      {open ? (
        <>
          <div aria-hidden="true" className="birthday-confetti">
            {CONFETTI.map((style, index) => (
              <span key={index} style={style} />
            ))}
          </div>

          <div className="birthday-card">
            <PersonAvatar person={person} zoomable={false} className="size-16 text-xl" />
            <h2>
              İyi ki doğdunuz{fullName && ","}
              {fullName && <span>Sayın {fullName}</span>}
            </h2>
            <p>Yeni yaşınızın size sağlık, huzur ve mutluluk getirmesini dileriz.</p>
            <p className="birthday-card-from">Akkaş Group</p>
            <p role="status" className="birthday-card-hint">
              {popped.length === 0
                ? "Balonlara dokunun, içlerinden dilekler çıksın"
                : `Size dileğimiz: ${WISHES[popped[popped.length - 1]!]}`}
            </p>
            <button type="button" onClick={onClose}>
              Teşekkürler
            </button>
          </div>

          {WISHES.map((wish, index) => {
            const color = BALLOON_COLORS[WISH_COLORS[index]!]!;
            return (
              <div key={wish} className={`birthday-wish birthday-wish-${index + 1}`}>
                {popped.includes(index) ? (
                  <span aria-hidden="true" className="birthday-wish-text">
                    <svg viewBox="-60 -60 120 120">
                      {RAYS.map((angle) => (
                        <path
                          key={angle}
                          d={`M${(Math.cos(angle) * 42).toFixed(1)} ${(Math.sin(angle) * 42).toFixed(1)}L${(Math.cos(angle) * 56).toFixed(1)} ${(Math.sin(angle) * 56).toFixed(1)}`}
                          stroke={color}
                          strokeWidth="5"
                          strokeLinecap="round"
                        />
                      ))}
                    </svg>
                    <b>{wish}</b>
                  </span>
                ) : (
                  <button
                    type="button"
                    aria-label={`${index + 1}. balonu patlat`}
                    style={{ "--sway": `${3.4 + (index % 4) * 0.5}s` } as CSSProperties}
                    onClick={() => {
                      setPopped((list) => [...list, index]);
                      dialog.current?.focus({ preventScroll: true });
                    }}
                  >
                    <Balloon color={color} />
                  </button>
                )}
              </div>
            );
          })}
        </>
      ) : (
        <div className="birthday-intro">
          <p>Bugün sizin gününüz</p>
          <h2>Size bir hediyemiz var</h2>
          <p className="birthday-intro-hint">Açmak için kutuya dokunun</p>
        </div>
      )}

      <div className="birthday-box">
        {phase !== "closed" && <div aria-hidden="true" className="birthday-rays" />}
        <svg viewBox="-140 -110 280 320" aria-hidden="true">
          <ellipse cx="0" cy="196" rx="138" ry="12" fill="#041a22" opacity="0.5" />
          {open && <ellipse cx="0" cy="1" rx="118" ry="15" fill="#ffdf9e" />}
          <g className="birthday-box-body">
            <path d="M-118 0H118V180Q118 194 104 194H-104Q-118 194 -118 180Z" fill="#1fa3b0" />
            <path d="M66 0H118V180Q118 194 104 194H66Z" fill="#188893" />
            <path d="M-22 0H22V194H-22Z" fill="#ffdf9e" />
            <g className="birthday-box-lid">
              <path d="M-132 -36H132V8H-132Z" fill="#5cc8d4" />
              <path d="M-22 -36H22V8H-22Z" fill="#ffe9bd" />
              <path
                d="M0 -36C-36 -98 -92 -84 -84 -56C-78 -38 -30 -34 0 -36C30 -34 78 -38 84 -56C92 -84 36 -98 0 -36Z"
                fill="none"
                stroke="#ffdf9e"
                strokeWidth="14"
                strokeLinejoin="round"
              />
              <circle cx="0" cy="-38" r="14" fill="#ffdf9e" />
            </g>
          </g>
        </svg>
        {!open && (
          <button
            type="button"
            aria-label="Hediye kutusunu aç"
            disabled={phase === "shaking"}
            onClick={() => setPhase("shaking")}
          />
        )}
      </div>

      {!open && (
        <button type="button" className="birthday-skip" onClick={onClose}>
          Daha sonra
        </button>
      )}
      <span className="sr-only">{open ? greeting : ""}</span>
    </div>,
    document.body,
  );
}
