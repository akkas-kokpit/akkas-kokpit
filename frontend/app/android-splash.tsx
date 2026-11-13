"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

export default function AndroidSplash() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const isAndroid = /Android/i.test(navigator.userAgent);
    const isInstalled = window.matchMedia("(display-mode: standalone)").matches;

    if (!isAndroid || !isInstalled) return;

    setVisible(true);
    const timer = window.setTimeout(() => setVisible(false), 1000);

    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[9999] grid place-items-center bg-black"
    >
      <Image
        src="/icons/kokpit-splash.png"
        alt=""
        width={544}
        height={280}
        className="h-auto w-[72vw] max-w-[360px]"
        unoptimized
      />
    </div>
  );
}