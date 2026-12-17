import { decryptSecret } from "./crypto.server";
import { serviceClient } from "./service.server";

// Trello connection for a workspace. Cards are created on the list the workspace picked,
// for the kinds of events it switched on. Failures never block the action that caused them.

export type TrelloEvent = "sessions" | "leave" | "actions" | "announcements";
export type TrelloConfig = {
  boardId?: string;
  boardName?: string;
  listId?: string;
  listName?: string;
  events?: TrelloEvent[];
  member?: string;
};
type Auth = { key: string; token: string };

const API = "https://api.trello.com/1";

export async function trelloFetch<T>(
  path: string,
  auth: Auth,
  init: { method?: string; params?: Record<string, string> } = {},
): Promise<T> {
  const url = new URL(API + path);
  url.searchParams.set("key", auth.key);
  url.searchParams.set("token", auth.token);
  for (const [k, v] of Object.entries(init.params ?? {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: { accept: "application/json" },
  });
  if (res.status === 401)
    throw new Error("Trello didn't accept that key and token. Check both and try again.");
  if (!res.ok) throw new Error(`Trello returned ${res.status}. Try again in a moment.`);
  return (await res.json()) as T;
}

export async function loadTrello(workspaceId: string) {
  const { data } = await serviceClient()
    .from("workspace_integrations")
    .select("secret_cipher, config")
    .eq("workspace_id", workspaceId)
    .eq("provider", "trello")
    .maybeSingle();
  if (!data) return null;
  const row = data as { secret_cipher: string; config: TrelloConfig };
  const auth = JSON.parse(await decryptSecret(row.secret_cipher)) as Auth;
  return { auth, config: row.config ?? {} };
}

/** Adds a card for an event, if the workspace connected Trello and wants this kind. */
export async function trelloCard(
  workspaceId: string,
  event: TrelloEvent,
  card: { name: string; desc?: string; due?: string | null },
) {
  try {
    const t = await loadTrello(workspaceId);
    if (!t?.config.listId || !t.config.events?.includes(event)) return;
    await trelloFetch("/cards", t.auth, {
      method: "POST",
      params: {
        idList: t.config.listId,
        name: card.name.slice(0, 250),
        desc: (card.desc ?? "").slice(0, 8000),
        pos: "top",
        ...(card.due ? { due: card.due } : {}),
      },
    });
  } catch {
    // Trello being down or disconnected never stops Mantra.
  }
}
