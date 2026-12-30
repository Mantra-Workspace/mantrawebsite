import { createFileRoute } from "@tanstack/react-router";
import { handleSlides } from "@/lib/mantra/freshway.server";

export const Route = createFileRoute("/api/freshway/slides")({
  server: { handlers: { POST: ({ request }) => handleSlides(request) } },
});
