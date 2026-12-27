import { createFileRoute } from "@tanstack/react-router";
import { handleAllowed } from "@/lib/mantra/freshway.server";

export const Route = createFileRoute("/api/freshway/allowed")({
  server: { handlers: { POST: ({ request }) => handleAllowed(request) } },
});
