// lib/services/attachments/attachment-access.ts

import { authorize, type AccessRule, type AuthContext } from "@/lib/auth/authorize";
import { authorizeSelf } from "@/lib/auth/self";
import { LeaveService } from "@/lib/services/hr/leave.service";
import { LeaveError } from "@/lib/services/hr/leave-error";

export type AttachmentAction = "view" | "upload";

export class AttachmentError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 401 | 403 | 404 | 409,
  ) {
    super(message);
  }
}

interface AttachmentModuleRule {
  /** Any of these permissions lets the person see the record's files. */
  view: AccessRule[];
  /** Any of these permissions lets the person add files. */
  upload: AccessRule[];
  /**
   * Anyone signed in may use their own records' files (self-service, e.g. proof on their own leave).
   * The record check then runs with their own scope only.
   */
  selfService?: boolean;
  /** Extra checks on the record itself (that it exists, is in their scope, can still change). */
  checkRecord?: (ctx: AuthContext, recordId: string, action: AttachmentAction) => Promise<void>;
}

/**
 * Which modules can hold attachments and who may use them.
 * Add a module here to use the shared attachments API and components with it.
 */
const ATTACHMENT_MODULES: Record<string, AttachmentModuleRule> = {
  prospect: {
    view: ["prospect.view"],
    upload: ["prospect.edit"],
  },
  leave: {
    view: ["hr_leave.view"],
    upload: ["hr_leave.create", "hr_leave.edit"],
    selfService: true,
    async checkRecord(ctx, recordId, action) {
      try {
        const request = await LeaveService.find(ctx, recordId);

        if (action === "upload" && request.status !== "pending") {
          throw new AttachmentError(
            "Proof can only be added while the request is waiting for approval.",
            409,
          );
        }
      } catch (err) {
        if (err instanceof LeaveError) throw new AttachmentError(err.message, err.status === 400 ? 400 : 404);
        throw err;
      }
    },
  },
};

export function isAttachmentModule(module: string): boolean {
  return Object.hasOwn(ATTACHMENT_MODULES, module);
}

/** Checks the signed-in person may view or add files on this record, and returns their context. */
export async function authorizeAttachment(
  module: string,
  recordId: string,
  action: AttachmentAction,
): Promise<AuthContext> {
  const rule = ATTACHMENT_MODULES[module];

  if (!rule) throw new AttachmentError("Attachments are not available here.", 400);

  let ctx: AuthContext | null = null;
  let denied: AttachmentError = new AttachmentError("You do not have permission to do this", 403);

  for (const permission of rule[action]) {
    const result = await authorize(permission);

    if (result.ok) {
      ctx = result.ctx;
      break;
    }

    if (result.response.status === 401) denied = new AttachmentError("Unauthorized", 401);
  }

  if (!ctx && rule.selfService && denied.status !== 401) {
    const self = await authorizeSelf();
    if (self.ok) ctx = self.ctx;
  }

  if (!ctx) throw denied;

  await rule.checkRecord?.(ctx, recordId, action);

  return ctx;
}

/** Checks the person may see a module's folders (any record of it). */
export async function authorizeAttachmentModule(module: string): Promise<AuthContext> {
  const rule = ATTACHMENT_MODULES[module];

  if (!rule) throw new AttachmentError("Attachments are not available here.", 400);

  for (const permission of rule.view) {
    const result = await authorize(permission);

    if (result.ok) return result.ctx;
    if (result.response.status === 401) throw new AttachmentError("Unauthorized", 401);
  }

  if (rule.selfService) {
    const self = await authorizeSelf();
    if (self.ok) return self.ctx;
  }

  throw new AttachmentError("You do not have permission to do this", 403);
}
