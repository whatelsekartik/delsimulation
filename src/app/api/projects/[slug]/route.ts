import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { projects } from "@/db/schema";

export const dynamic = "force-dynamic";

/** Read a shared snapshot by its unguessable slug. Snapshots are immutable. */
export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  if (!/^[A-Za-z0-9_-]{6,24}$/.test(slug)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const rows = await db.select().from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!rows.length) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const row = rows[0];
  return NextResponse.json({ project: { slug: row.slug, name: row.name, data: row.data, createdAt: row.createdAt } });
}
