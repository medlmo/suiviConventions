import { useEffect, useRef, useState, type FormEvent } from "react";
import { MessagesSquare, Send } from "lucide-react";
import type { AskConventionsAssistant200 } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/hooks/use-auth";
import { formatMontantMAD } from "@/lib/utils";

type Exchange = { id: number; question: string; answer?: AskConventionsAssistant200; error?: string };
const HISTORY_LIMIT = 6;
const examples = [
  "Combien de conventions sont en retard ?",
  "Quel est le budget alloué par province en 2026 ?",
  "Fais une synthèse des conventions en cours de visa",
];

export function ConventionsAssistant() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [pending, setPending] = useState(false);
  const nextId = useRef(0);
  const request = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: "nearest" });
  }, [exchanges, open]);

  async function ask(question: string) {
    const trimmed = question.trim();
    if (trimmed.length < 3 || trimmed.length > 450 || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const id = ++nextId.current;
    setDraft("");
    setPending(true);
    setExchanges(previous => [...previous, { id, question: trimmed }].slice(-HISTORY_LIMIT));
    try {
      const answer = await api<AskConventionsAssistant200>("/assistant/conventions", {
        method: "POST",
        body: JSON.stringify({ question: trimmed }),
        signal: controller.signal,
      });
      setExchanges(previous => previous.map(item => item.id === id ? { ...item, answer } : item));
    } catch (error) {
      if (!controller.signal.aborted) {
        setExchanges(previous => previous.map(item => item.id === id ? { ...item, error: errorMessage(error) } : item));
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void ask(draft);
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button className="fixed bottom-4 right-4 z-30 gap-2 rounded-full shadow-lg sm:bottom-6 sm:right-6">
          <MessagesSquare className="size-4" aria-hidden="true" />
          Assistant IA
        </Button>
      </SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
        <SheetHeader className="border-b bg-muted/40 px-5 py-4 pr-12 text-left">
          <SheetTitle>Assistant des conventions</SheetTitle>
          <SheetDescription>Interrogez les indicateurs des conventions de votre périmètre.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5" role="log" aria-live="polite" aria-label="Conversation">
          {exchanges.length === 0 && (
            <div className="grid gap-2">
              {examples.map(question => (
                <Button key={question} variant="outline" className="h-auto justify-start whitespace-normal py-2 text-left" onClick={() => void ask(question)}>
                  {question}
                </Button>
              ))}
              <p className="text-xs text-muted-foreground">
                Les questions reconnues sont traitées sans appel à un modèle externe. L’interprétation IA avancée reste désactivée tant qu’elle n’est pas autorisée.
              </p>
            </div>
          )}
          {exchanges.map(({ id, question, answer, error }) => (
            <div key={id} className="grid gap-2">
              <p className="max-w-[90%] justify-self-end whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-sm text-primary-foreground">{question}</p>
              <div className="min-w-0 rounded-2xl rounded-bl-sm border bg-card px-3 py-2 text-sm">
                <p className="whitespace-pre-wrap break-words">{answer?.message ?? error ?? "Analyse en cours…"}</p>
                {answer && answer.groups.length > 0 && (
                  <ul className="mt-2 divide-y border-t">
                    {answer.groups.map(group => (
                      <li key={group.label} className="py-2">
                        <span className="block break-words font-medium">{group.label}</span>
                        <span className="text-xs text-muted-foreground">
                          {group.nombre} {group.nombre === 1 ? "convention" : "conventions"}
                          {group.budget !== undefined && ` · Budget ${formatMontantMAD(group.budget)}`}
                          {group.contribution !== undefined && ` · Région ${formatMontantMAD(group.contribution)}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ))}
          <div ref={end} />
        </div>
        <form onSubmit={submit} className="flex items-end gap-2 border-t bg-background p-4">
          <Textarea
            aria-label="Votre question"
            placeholder="Posez votre question…"
            rows={2}
            maxLength={450}
            value={draft}
            onChange={event => setDraft(event.target.value)}
            className="resize-none"
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void ask(draft);
              }
            }}
          />
          <Button type="submit" size="icon" aria-label="Envoyer la question" disabled={pending || draft.trim().length < 3}>
            <Send className="size-4" aria-hidden="true" />
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
