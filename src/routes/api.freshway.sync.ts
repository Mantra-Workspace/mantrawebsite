import { createFileRoute } from "@tanstack/react-router";
import { handleSync } from "@/lib/mantra/freshway.server";

export const Route = createFileRoute("/api/freshway/sync")({
  server: { handlers: { POST: ({ request }) => handleSync(request) } },
});
