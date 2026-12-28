// app/components/expenses/useClaimActions.ts
// What the person claiming can do with a claim: take it back, cancel it (with undo) or restore it.

"use client";

import { toast } from "sonner";

import { sendJson } from "@/app/components/hr/leaves/leaveUi";
import type { ClaimAction } from "@/lib/validations/hr/expense.schema";
import type { ExpenseClaim } from "@/types/hr/expense";

export function useClaimActions(apiBase: string, onDone: () => void) {
  const act = async (claim: ExpenseClaim, action: ClaimAction, message: string, undo?: ClaimAction): Promise<void> => {
    try {
      await sendJson(`${apiBase}/${claim.id}/status`, "POST", { action });
      toast.success(
        message,
        undo && { action: { label: "Undo", onClick: () => void act(claim, undo, `${claim.claim_no} is back as a draft`) } },
      );
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update the claim");
    }
  };

  return {
    takeBack: (claim: ExpenseClaim) => act(claim, "withdraw", `${claim.claim_no} is a draft again. Change it and send it when ready.`),
    cancel: (claim: ExpenseClaim) => act(claim, "cancel", `${claim.claim_no} cancelled`, "restore"),
    restore: (claim: ExpenseClaim) => act(claim, "restore", `${claim.claim_no} is back as a draft`),
  };
}
