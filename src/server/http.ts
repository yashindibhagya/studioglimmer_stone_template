import { ZodError } from "zod";

/** An error whose message is safe and useful to show to the user. */
export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const notFound = (what = "Item") => new HttpError(404, `${what} not found.`);

/** Wraps a route handler so every failure becomes a JSON `{ error }` with a sensible status. */
export function route<Ctx>(handler: (req: Request, ctx: Ctx) => Promise<unknown>) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      const result = await handler(req, ctx);
      if (result instanceof Response) return result;
      return Response.json(result ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      if (e instanceof ZodError) {
        const first = e.issues[0];
        return Response.json({ error: `${first.path.join(".") || "Request"}: ${first.message}` }, { status: 400 });
      }
      const code = (e as { code?: string }).code;
      if (code === "P2002") return Response.json({ error: "That name is already in use." }, { status: 409 });
      if (code === "P2003") return Response.json({ error: "This item is still used by saved designs or inventory, so it cannot be deleted." }, { status: 409 });
      if (code === "P2025") return Response.json({ error: "Item not found." }, { status: 404 });
      console.error(e);
      return Response.json({ error: "Something went wrong on the server. Please try again." }, { status: 500 });
    }
  };
}

export async function body<T>(req: Request, schema: { parse: (v: unknown) => T }): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "The request was not valid JSON.");
  }
  return schema.parse(raw);
}
