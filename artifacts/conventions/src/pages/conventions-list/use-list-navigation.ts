import { z } from "zod";
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useSearchParams } from "wouter";
import { ListConventionsTri, ListConventionsOrdre } from "@workspace/api-client-react";

// Les critères libres ne doivent pas figurer dans l’URL ni dans un stockage partagé.
const listViewSchema = z.object({
  page: z.number().int().positive(),
  q: z.string(),
  rattachement: z.string().optional(),
  service: z.string().optional(),
  partenaires: z.array(z.string()),
  natureProjet: z.string().optional(),
  competenceFilter: z.string().optional(),
  tri: z.enum(ListConventionsTri),
  ordre: z.enum(ListConventionsOrdre),
});

type ListView = z.infer<typeof listViewSchema>;
const initialView: ListView = { page: 1, q: "", partenaires: [], tri: "urgence", ordre: "asc" };

function restoreView(owner: string): ListView {
  const entry = window.history.state?.conventionList;
  if (entry?.owner !== owner) return initialView;
  const parsed = listViewSchema.safeParse(entry.view);
  return parsed.success ? parsed.data : initialView;
}

export function useListNavigation(owner: string) {
  const [params, navigate] = useSearchParams();
  const [view, setView] = useState(() => restoreView(owner));
  useEffect(() => {
    // Un retour entre deux jeux de filtres peut laisser le composant monté.
    const restore = () => setView(restoreView(owner));
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [owner]);

  const state = useMemo(() => ({ conventionList: { owner, view } }), [owner, view]);
  const remember = useCallback(() => {
    window.history.replaceState({ ...window.history.state, ...state }, "");
  }, [state]);
  useLayoutEffect(() => {
    // Effacer une recherche doit aussi la retirer de l’entrée courante avant un rechargement.
    if (!view.q) {
      remember();
      return;
    }
    // Ne pas réécrire l’historique à chaque frappe. Le clic sur une fiche force la sauvegarde.
    const timer = window.setTimeout(remember, 250);
    window.addEventListener("pagehide", remember);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", remember);
    };
  }, [remember, view.q]);
  const setSearchParams = useCallback(
    (update: (prev: URLSearchParams) => URLSearchParams, reset = false) => {
      remember();
      const next = reset ? { ...initialView, tri: view.tri, ordre: view.ordre } : { ...view, page: 1 };
      setView(next);
      navigate(update, { state: { conventionList: { owner, view: next } } });
    },
    [navigate, owner, remember, view],
  );
  const filter = (patch: Partial<ListView>) => setView((prev) => ({ ...prev, ...patch, page: 1 }));
  const setPage = useCallback((page: number) => setView((prev) => ({ ...prev, page })), []);

  return { params, setSearchParams, view, filter, setPage, linkProps: { state, onClick: remember } };
}
