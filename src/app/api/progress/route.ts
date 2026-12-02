import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { labProgress } from "@/db/schema";
import { getLab, isGatedStep } from "@/lib/labs";

export const dynamic = "force-dynamic";

const DEVICE_KEY = /^[A-Za-z0-9_-]{6,64}$/;

/**
 * Checkpoint progress, keyed by an anonymous device key the browser generates.
 * No personal data is stored; the key is only a way to find your own rows.
 */
export async function GET(request: Request) {
  const deviceKey = new URL(request.url).searchParams.get("deviceKey") ?? "";
  if (!DEVICE_KEY.test(deviceKey)) return NextResponse.json({ progress: [] });
  const rows = await db.select().from(labProgress).where(eq(labProgress.deviceKey, deviceKey)).orderBy(desc(labProgress.updatedAt)).limit(300);
  return NextResponse.json({
    progress: rows.map((r) => ({ labId: r.labId, stepIndex: r.stepIndex, passed: r.passed, score: r.score, total: r.total, updatedAt: r.updatedAt })),
  });
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Request body is not valid JSON." }, { status: 400 });
  }
  const deviceKey = String(body.deviceKey ?? "");
  const labId = String(body.labId ?? "");
  const stepIndex = Number(body.stepIndex);
  const lab = getLab(labId);
  if (!DEVICE_KEY.test(deviceKey)) return NextResponse.json({ error: "Invalid device key." }, { status: 400 });
  if (!lab || !Number.isInteger(stepIndex) || !(lab.steps[stepIndex] && isGatedStep(lab.steps[stepIndex]))) {
    return NextResponse.json({ error: "Unknown lab checkpoint." }, { status: 400 });
  }
  const count = (v: unknown) => Math.max(0, Math.min(10000, Math.floor(Number(v) || 0)));
  const row = { deviceKey, labId, stepIndex, passed: body.passed === true, score: count(body.score), total: count(body.total), detail: null, updatedAt: new Date() };
  await db
    .insert(labProgress)
    .values(row)
    .onConflictDoUpdate({
      target: [labProgress.deviceKey, labProgress.labId, labProgress.stepIndex],
      set: { passed: row.passed, score: row.score, total: row.total, updatedAt: row.updatedAt },
    });
  return NextResponse.json({ ok: true });
}
