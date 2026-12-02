import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { projects } from "@/db/schema";
import { normaliseCircuit } from "@/lib/circuit";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1_000_000;

/**
 * Publish a read-only snapshot of a circuit and return its share slug.
 *
 * There are no accounts, so snapshots are immutable and unlisted: nothing here
 * can update, delete or enumerate another person's circuit. The document is
 * re-validated server-side — only primitive parameters and bounded sizes are
 * stored, whatever the client sent.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ error: "Circuit is too large to share (1 MB limit)." }, { status: 413 });

  let payload: { name?: unknown; data?: unknown };
  try {
    payload = JSON.parse(raw) as { name?: unknown; data?: unknown };
  } catch {
    return NextResponse.json({ error: "Request body is not valid JSON." }, { status: 400 });
  }

  const circuit = normaliseCircuit(payload?.data);
  if (!circuit) return NextResponse.json({ error: "Not a circuit document (components and wires are required)." }, { status: 400 });
  if (!circuit.components.length) return NextResponse.json({ error: "The circuit is empty — add at least one part before sharing." }, { status: 400 });

  const name = (typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : circuit.name).slice(0, 160);
  const slug = randomBytes(9).toString("base64url");
  const [row] = await db
    .insert(projects)
    .values({ slug, name, description: circuit.description ?? null, data: { ...circuit, name } })
    .returning({ slug: projects.slug, name: projects.name });

  return NextResponse.json({ project: row }, { status: 201 });
}
