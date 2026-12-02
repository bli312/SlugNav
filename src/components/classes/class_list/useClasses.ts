import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { useReminders } from "@/providers/reminder-provider";
import {
  createManualClass,
  getClasses,
  removeClass,
  saveClass,
} from "./GetClasses";
import type { ManualClassDraft, Class } from "./types.ts";

export default function useClasses(userId: string) {
  const { refresh: refreshReminders } = useReminders();
  const [classes, setClasses] = useState<Class[]>([]);
  const [loading, setLoading] = useState(true);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const catalogRequested = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingIds, setPendingIds] = useState(new Set<string>());
  const updating = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await getClasses(getSupabase(), userId);
        if (active) setClasses(result);
      } catch {
        if (active) setError("Could not load classes.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [userId]);

  async function loadCatalog() {
    if (catalogRequested.current) return;
    catalogRequested.current = true;
    setCatalogLoading(true);
    setError(null);
    try {
      const result = await getClasses(getSupabase());
      // Keep local saves/removals made before or during the catalog request.
      setClasses((current) => [
        ...current.filter((item) => item.ownerId !== null),
        ...result
          .filter((item) => item.ownerId === null)
          .map((item) => current.find((entry) => entry.id === item.id) ?? item),
      ]);
    } catch {
      catalogRequested.current = false;
      setError("Could not load classes.");
    } finally {
      setCatalogLoading(false);
    }
  }

  async function updateClass(item: Class, remove: boolean) {
    if (updating.current.has(item.id) || (!remove && item.saved)) return;
    updating.current.add(item.id);
    setPendingIds(new Set(updating.current));
    setError(null);
    try {
      if (remove) await removeClass(getSupabase(), userId, item);
      else await saveClass(getSupabase(), userId, item.id);
      setClasses((current) =>
        remove && item.ownerId === userId
          ? current.filter((entry) => entry.id !== item.id)
          : current.map((entry) =>
              entry.id === item.id ? { ...entry, saved: !remove } : entry,
            ),
      );
      void refreshReminders();
    } catch {
      setError(
        `Could not ${remove ? "remove" : "save"} the class. Please try again.`,
      );
    } finally {
      updating.current.delete(item.id);
      setPendingIds(new Set(updating.current));
    }
  }

  async function addManualClass(draft: ManualClassDraft) {
    const item = await createManualClass(getSupabase(), draft);
    setClasses((current) => [item, ...current]);
    setError(null);
    void refreshReminders();
  }

  return {
    classes,
    loading,
    catalogLoading,
    loadCatalog,
    error,
    pendingIds,
    updateClass,
    addManualClass,
  };
}
