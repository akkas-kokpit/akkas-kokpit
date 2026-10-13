"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { getHomePath } from "@/lib/auth";
import { getSessionUser } from "@/lib/auth-storage";

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    const user = getSessionUser();
    router.replace(user ? getHomePath(user) : "/login");
  }, [router]);

  return null;
}
