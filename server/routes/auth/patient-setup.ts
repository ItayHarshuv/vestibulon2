import type { VercelRequest, VercelResponse } from "@vercel/node";
import { and, eq, gt } from "drizzle-orm";
import { patientSetupSchema } from "../../../src/lib/validation.js";
import { getWorkOS, handleOptions, setApiHeaders } from "../../auth.js";
import { db } from "../../db/index.js";
import { users } from "../../db/schema.js";
import { hashPatientSetupCode } from "../../patient-account.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (handleOptions(req, res, "POST,OPTIONS")) return;
  setApiHeaders(req, res, "POST,OPTIONS");
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const input = patientSetupSchema.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: "יש להזין שם משתמש, קוד וסיסמה חדשה" });
    return;
  }

  const { code, username, password } = input.data;
  try {
    // Consume the code atomically before changing the WorkOS password.
    const [patient] = await db
      .update(users)
      .set({
        setupCodeHash: null,
        setupCodeExpiresAt: null,
      })
      .where(
        and(
          eq(users.username, username),
          eq(users.role, "patient"),
          eq(users.clinicManaged, true),
          eq(users.setupCodeHash, hashPatientSetupCode(code)),
          gt(users.setupCodeExpiresAt, new Date()),
        ),
      )
      .returning();

    if (!patient) {
      res.status(400).json({ error: "הקוד שגוי או שפג תוקפו" });
      return;
    }

    const workos = getWorkOS().userManagement;
    await workos.updateUser({ userId: patient.workosUserId, password });
    const sessions = await workos.listSessions(patient.workosUserId);
    for (const session of await sessions.autoPagination()) {
      if (session.status === "active") {
        await workos.revokeSession({ sessionId: session.id });
      }
    }
    res.status(200).json({ ok: true });
  } catch {
    res.status(400).json({
      error: "השלמת הפעולה נכשלה. יש לבקש קוד חדש מהמרפאה ולבחור סיסמה חזקה.",
    });
  }
}
