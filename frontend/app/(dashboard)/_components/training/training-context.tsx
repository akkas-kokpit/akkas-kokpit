"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";

import { useSessionUser } from "@/components/auth/route-guard";

import {
  fetchTrainings,
  setTrainingWatched,
  type TrainingTopic,
} from "@/lib/trainings";

import { hasPermission } from "../../_lib/permissions";

/**
 * Eğitimler bir kez yüklenir; "Nasıl kullanılır?" düğmesi ve Eğitimler
 * sayfası aynı listeyi kullanır (izlendi işaretleri ikisinde de aynı görünür).
 */
type TrainingContextValue = {
  topics: TrainingTopic[];
  loaded: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  setWatched: (id: number, watched: boolean) => Promise<void>;
  /** Sayfanın o an açık sekmesi: "Nasıl kullanılır?" önce onun videosunu açar */
  activeTab: { pathname: string; label: string } | null;
  setActiveTab: (tab: { pathname: string; label: string } | null) => void;
};

const TrainingContext = createContext<TrainingContextValue | null>(null);

export function TrainingProvider({ children }: { children: ReactNode }) {
  const user = useSessionUser();
  // Eğitimler yetkisi yoksa hiç istenmez: "Nasıl kullanılır?" düğmesi de çıkmaz
  const canView =
    hasPermission(user, "trainings:view") || hasPermission(user, "trainings:manage");
  const [topics, setTopics] = useState<TrainingTopic[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TrainingContextValue["activeTab"]>(
    null,
  );

  const refresh = useCallback(async () => {
    if (!canView) {
      setTopics([]);
      setLoaded(true);
      return;
    }
    try {
      setTopics(await fetchTrainings());
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Eğitimler yüklenemedi.",
      );
    } finally {
      setLoaded(true);
    }
  }, [canView]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  const setWatched = useCallback(async (id: number, watched: boolean) => {
    // Önce ekranda işaretlenir; istek başarısız olursa geri alınır
    setTopics((list) =>
      list.map((topic) => (topic.id === id ? { ...topic, watched } : topic)),
    );
    try {
      await setTrainingWatched(id, watched);
    } catch {
      setTopics((list) =>
        list.map((topic) =>
          topic.id === id ? { ...topic, watched: !watched } : topic,
        ),
      );
    }
  }, []);

  const value = useMemo(
    () => ({
      topics,
      loaded,
      error,
      refresh,
      setWatched,
      activeTab,
      setActiveTab,
    }),
    [topics, loaded, error, refresh, setWatched, activeTab],
  );

  return (
    <TrainingContext.Provider value={value}>{children}</TrainingContext.Provider>
  );
}

export function useTrainings(): TrainingContextValue {
  const value = useContext(TrainingContext);
  if (!value) {
    throw new Error("useTrainings, TrainingProvider içinde kullanılmalı.");
  }
  return value;
}

/**
 * Sekmeli sayfalar açık sekmenin adını bildirir:
 *   useTrainingTab(TABS.find((t) => t.value === tab)?.label);
 * Eğitim İçerikleri'nde başlık sekmeyle aynı adı taşıyorsa (büyük/küçük
 * harf fark etmez) "Nasıl kullanılır?" doğrudan o sekmenin videosunu açar.
 */
export function useTrainingTab(label: string | null | undefined): void {
  const context = useContext(TrainingContext);
  const pathname = usePathname();
  const setActiveTab = context?.setActiveTab;

  useEffect(() => {
    if (!setActiveTab || !label) return;
    setActiveTab({ pathname, label });
    return () => setActiveTab(null);
  }, [setActiveTab, pathname, label]);
}
