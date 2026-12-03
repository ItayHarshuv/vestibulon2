import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  createPatientSetupCode,
  isPatientAccountAddress,
  patientAccountDomain,
} from "../../patient-account.js";
import { and, eq, or } from "drizzle-orm";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../../db/index.js";
import { users } from "../../db/schema.js";
import {
  getAuthenticatedUser,
  getWorkOS,
  handleOptions,
  setApiHeaders,
} from "../../auth.js";
import {
  clinicManagedPatientSchema,
  getZodErrorMessage,
  signUpRequestSchema,
} from "../../../src/lib/validation.js";

function getWorkOSErrorCode(error: unknown) {
  if (error && typeof error === "object") {
    const errorRecord = error as Record<string, unknown>;
    if (typeof errorRecord.code === "string") {
      return errorRecord.code;
    }
  }

  return null;
}

function getFirstNestedWorkOSError(error: unknown) {
  if (!error || typeof error !== "object") {
    return null;
  }

  const nestedErrors = (error as { errors?: unknown }).errors;
  if (!Array.isArray(nestedErrors)) {
    return null;
  }

  const firstError: unknown = nestedErrors[0];
  if (!firstError || typeof firstError !== "object") {
    return null;
  }

  return firstError as Record<string, unknown>;
}

function getWorkOSNestedErrorCode(error: unknown) {
  const firstError = getFirstNestedWorkOSError(error);
  if (typeof firstError?.code === "string") {
    return firstError.code;
  }

  return null;
}

function getWorkOSErrorMessage(error: unknown, fallback: string) {
  const nestedErrorCode = getWorkOSNestedErrorCode(error);
  if (nestedErrorCode === "email_not_available") {
    return "כתובת האימייל כבר קיימת במערכת";
  }

  const firstError = getFirstNestedWorkOSError(error);
  if (typeof firstError?.message === "string") {
    return firstError.message;
  }

  if (error && typeof error === "object") {
    const errorRecord = error as Record<string, unknown>;
    if (typeof errorRecord.error_description === "string") {
      return errorRecord.error_description;
    }

    if (typeof errorRecord.message === "string") {
      return errorRecord.message;
    }
  }

  return fallback;
}

type WorkOSUser = NonNullable<Awaited<ReturnType<typeof findWorkOSUserByEmail>>>;

async function findWorkOSUserByEmail(email: string) {
  const users = await getWorkOS().userManagement.listUsers({ email });
  return users.data.find((user) => user.email.toLowerCase() === email.toLowerCase()) ?? null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (handleOptions(req, res, "GET,POST,OPTIONS")) {
    return;
  }

  setApiHeaders(req, res, "GET,POST,OPTIONS");

  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const clinician = await getAuthenticatedUser(req, res);
    if (!clinician) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    if (clinician.role !== "clinician") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    if (req.method === "GET") {
      const patients = await db
        .select({
          id: users.workosUserId,
          username: users.username,
          email: users.email,
          clinicManaged: users.clinicManaged,
        })
        .from(users)
        .where(
          and(
            eq(users.role, "patient"),
            eq(users.clinicianUserId, clinician.id),
          ),
        )
        .orderBy(users.username);

      res.status(200).json({ patients, clinicManagedAvailable: Boolean(patientAccountDomain()) });
      return;
    }

    const body: unknown = req.body;
    if (body && typeof body === "object" && "action" in body && body.action === "reissue-setup") {
      const patientId = z.string().min(1).max(256).safeParse("patientId" in body ? body.patientId : undefined);
      if (!patientId.success) {
        res.status(400).json({ error: "מזהה מטופל/ת לא תקין" });
        return;
      }

      const { code, ...setup } = createPatientSetupCode();
      const [patient] = await db.update(users).set(setup).where(and(
        eq(users.workosUserId, patientId.data),
        eq(users.clinicianUserId, clinician.id),
        eq(users.role, "patient"),
        eq(users.clinicManaged, true),
      )).returning();

      if (!patient) {
        res.status(404).json({ error: "החשבון לא נמצא" });
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      res.status(200).json({ setupCode: code });
      return;
    }

    if (body && typeof body === "object" && "clinicManaged" in body && body.clinicManaged === true) {
      const input = clinicManagedPatientSchema.safeParse(body);
      const domain = patientAccountDomain();
      if (!input.success || !domain) {
        res.status(400).json({ error: "לא ניתן לפתוח חשבון ללא אימייל אישי" });
        return;
      }

      const { username } = input.data;
      const { code, ...setup } = createPatientSetupCode();
      const workos = getWorkOS().userManagement;
      const created = await workos.createUser({
        email: `p-${randomUUID()}@${domain}`,
        emailVerified: true,
      });

      try {
        const [patient] = await db.insert(users).values({
          ...setup,
          workosUserId: created.id,
          username,
          email: created.email,
          role: "patient",
          clinicianUserId: clinician.id,
          clinicManaged: true,
        }).onConflictDoNothing({ target: users.username }).returning();

        if (patient) {
          res.setHeader("Cache-Control", "no-store");
          res.status(201).json({
            user: { id: patient.workosUserId, username, email: patient.email, clinicManaged: true },
            setupCode: code,
          });
          return;
        }
      } catch (error) {
        await workos.deleteUser(created.id).catch(() => {
          console.error("Could not clean up clinic-managed WorkOS user", created.id);
        });
        throw error;
      }

      await workos.deleteUser(created.id);
      res.status(409).json({ error: "שם המשתמש כבר תפוס" });
      return;
    }

    const bodyResult = signUpRequestSchema.safeParse(body);
    if (!bodyResult.success) {
      res.status(400).json({ error: getZodErrorMessage(bodyResult.error) });
      return;
    }

    const { email, password, username } = bodyResult.data;
    if (isPatientAccountAddress(email)) {
      res.status(400).json({ error: "כתובת זו שמורה לחשבונות שנפתחים ללא אימייל אישי" });
      return;
    }

    const existingProfiles = await db
      .select({
        username: users.username,
        email: users.email,
      })
      .from(users)
      .where(or(eq(users.username, username), eq(users.email, email)))
      .limit(2);

    if (existingProfiles.some((profile) => profile.username === username)) {
      res.status(409).json({ error: "שם המשתמש כבר תפוס" });
      return;
    }

    if (existingProfiles.some((profile) => profile.email === email)) {
      res.status(409).json({ error: "כתובת האימייל כבר קיימת במערכת" });
      return;
    }

    const workos = getWorkOS();
    let createdUser: WorkOSUser | null = null;
    let didCreateWorkOSUser = false;

    try {
      createdUser = await workos.userManagement.createUser({
        email,
        emailVerified: true,
        password,
      });
      didCreateWorkOSUser = true;
    } catch (error) {
      const isRecoverableExistingEmail =
        getWorkOSErrorCode(error) === "user_creation_error" &&
        getWorkOSNestedErrorCode(error) === "email_not_available";

      if (!isRecoverableExistingEmail) {
        throw error;
      }

      const existingWorkOSUser = await findWorkOSUserByEmail(email);
      if (!existingWorkOSUser) {
        throw error;
      }

      createdUser = existingWorkOSUser;
      await workos.userManagement.updateUser({
        userId: createdUser.id,
        emailVerified: true,
      });
    }

    if (!createdUser) {
      throw new Error("Missing WorkOS user");
    }

    try {
      await db.insert(users).values({
        workosUserId: createdUser.id,
        username,
        email: createdUser.email,
        role: "patient",
        clinicianUserId: clinician.id,
      });
    } catch (error) {
      if (didCreateWorkOSUser) {
        await workos.userManagement.deleteUser(createdUser.id).catch((deleteError) => {
          console.error("Error rolling back WorkOS user creation:", deleteError);
        });
      }
      throw error;
    }

    res.status(201).json({
      user: {
        id: createdUser.id,
        username,
        email: createdUser.email,
        role: "patient",
        clinicianUserId: clinician.id,
        gender: null,
        points: 0,
      },
    });
  } catch (error) {
    console.error("Error creating clinician patient:", error);
    res.status(400).json({
      error: getWorkOSErrorMessage(error, "יצירת המטופל/ת נכשלה"),
    });
  }
}
