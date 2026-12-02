import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { useReminders } from "@/providers/reminder-provider";
import {
  createManualClass,
  getClasses,
  removeClass,
  saveClass,
} from "./GetClasses";
import type { ManualClassDraft, Class, ClassError } from "./types.ts";

export default function useClasses(userId: string) {
  const { refresh: refreshReminders } = useReminders();
  const [classes, setClasses] = useState<Class[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ClassError | null>(null);
  const [pendingIds, setPendingIds] = useState(new Set<string>());
  const updating = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await getClasses(getSupabase());
        if (active) setClasses(result);
      } catch {
        if (active) setError({ message: "Could not load classes." });
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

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
      setError({
        classId: item.id,
        message: `Could not ${remove ? "remove" : "save"} the class. Please try again.`,
      });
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

  return { classes, loading, error, pendingIds, updateClass, addManualClass };
}
