// /app/components/sales/tickets/SupportTicketFormView.tsx

/* "use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import CustomerLookupModal, {
  type CustomerLookupItem,
} from "@/app/components/shared/modals/CustomerLookupModal";

import SalespersonLookupModal, {
  type Employee,
} from "@/app/components/shared/modals/SalespersonLookupModal";

import SupplierLookupModal, {
  type SupplierLookupItem,
} from "@/app/components/shared/modals/SupplierLookupModal";

import { Button } from "@/components/ui/button";

import SupportTicketFormTabs from "./tabs/SupportTicketFormTabs";
import SupportTicketGeneralTab from "./tabs/SupportTicketGeneralTab";
import SupportTicketDetailsTab from "./tabs/SupportTicketDetailsTab";
import SupportTicketNotesTab from "./tabs/SupportTicketNotesTab";
import SupportTicketAttachmentsTab from "./tabs/SupportTicketAttachmentsTab";

import SupportTicketStatusFlow from "./components/SupportTicketStatusFlow";

import type {
  SupportTicket,
  SupportTicketApiResponse,
  SupportTicketFormProps,
  SupportTicketTab,
  TicketNote,
  TicketStage,
} from "@/types/support-ticket";
import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";

const getLocalDate = (): string => {
  const date = new Date();

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};

const createInitialTicket = (isUpdateMode: boolean): SupportTicket => ({
  ticket_no: isUpdateMode ? "" : "[Auto-Generated]",

  customer_no: "",
  customer_name: "",
  apply_to_si: "",
  apply_to_item: "",
  ref_no: "",
  batch_frame_no: "",

  address_1: "",
  address_2: "",
  city: "",
  county: "",
  postcode: "",
  country: "UK",
  cons_no: "",

  contact_person: "",
  telephone: "",
  email: "",
  assign_person_id: "",
  assign_person: "",
  cust_order_no: "",
  partner_id: "",
  partner: "",

  open_date: getLocalDate(),
  close_date: "",
  issue_type: 1,
  warranty_check: "In Warranty",

  link_to_so: "",
  link_to_po: "",
  link_to_cn: "",
  general_description: "",

  status: "Open",
});

const normalizeTicket = (
  data: Partial<SupportTicket>,
  fallback: SupportTicket,
): SupportTicket => ({
  ...fallback,
  ...data,

  customer_no: data.customer_no ?? "",
  customer_name: data.customer_name ?? "",

  apply_to_si: data.apply_to_si ?? "",
  apply_to_item: data.apply_to_item ?? "",
  ref_no: data.ref_no ?? "",
  batch_frame_no: data.batch_frame_no ?? "",

  address_1: data.address_1 ?? "",
  address_2: data.address_2 ?? "",
  city: data.city ?? "",
  county: data.county ?? "",
  postcode: data.postcode ?? "",
  country: data.country ?? "UK",
  cons_no: data.cons_no ?? "",

  contact_person: data.contact_person ?? "",
  telephone: data.telephone ?? "",
  email: data.email ?? "",
  assign_person_id: data.assign_person_id ?? "",
  assign_person: data.assign_person ?? "",
  cust_order_no: data.cust_order_no ?? "",
  partner_id: data.partner_id ?? "",
  partner: data.partner ?? "",

  open_date: data.open_date?.slice(0, 10) ?? "",
  close_date: data.close_date?.slice(0, 10) ?? "",

  issue_type: data.issue_type ?? 1,
  warranty_check: data.warranty_check ?? "In Warranty",

  link_to_so: data.link_to_so ?? "",
  link_to_po: data.link_to_po ?? "",
  link_to_cn: data.link_to_cn ?? "",
  general_description: data.general_description ?? "",

  status: data.status ?? "Open",
});

export default function SupportTicketFormView({
  slug,
  id,
}: SupportTicketFormProps) {
  const router = useRouter();

  const isUpdateMode = Boolean(id);

  const [ticket, setTicket] = useState<SupportTicket>(() =>
    createInitialTicket(isUpdateMode),
  );

  const [notes, setNotes] = useState<TicketNote[]>([]);
  const [activeTab, setActiveTab] = useState<SupportTicketTab>("general");

  const [loading, setLoading] = useState<boolean>(Boolean(id));
  const [saving, setSaving] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [salespersonModalOpen, setSalespersonModalOpen] = useState(false);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);

  // -------------------------------------------------------------------------
  // Load existing ticket
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (!id) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    const loadTicket = async () => {
      try {
        setLoading(true);

        const response = await fetch(`/api/sales/support-tickets/${id}`, {
          cache: "no-store",
        });

        const data: Partial<SupportTicketApiResponse> = await response.json();

        if (!response.ok) {
          throw new Error(
            "error" in data && typeof data.error === "string"
              ? data.error
              : "Failed to load support ticket.",
          );
        }

        if (!data.ticket) {
          throw new Error("Support ticket data was not returned.");
        }

        if (cancelled) return;

        setTicket(normalizeTicket(data.ticket, createInitialTicket(true)));

        setNotes(Array.isArray(data.notes) ? data.notes : []);
      } catch (error) {
        console.error("Support Ticket Load Error:", error);

        if (!cancelled) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Failed to load support ticket.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadTicket();

    return () => {
      cancelled = true;
    };
  }, [id]);

  // -------------------------------------------------------------------------
  // Field updates
  // -------------------------------------------------------------------------

  const updateField = useCallback(
    <K extends keyof SupportTicket>(field: K, value: SupportTicket[K]) => {
      setTicket((previous) => ({
        ...previous,
        [field]: value,
      }));
    },
    [],
  );

  // -------------------------------------------------------------------------
  // Customer lookup
  // -------------------------------------------------------------------------

  const handleCustomerSelect = (customer: CustomerLookupItem) => {
    setTicket((previous) => ({
      ...previous,

      customer_no: customer.id,
      customer_name: customer.name,

      email: customer.email || previous.email,

      address_1: customer.billing_address?.address_1 || previous.address_1,

      address_2: customer.billing_address?.address_2 || previous.address_2,

      city: customer.billing_address?.city || previous.city,

      county: customer.billing_address?.state || previous.county,

      postcode: customer.billing_address?.postcode || previous.postcode,

      country: customer.billing_address?.country || previous.country || "UK",
    }));

    setCustomerModalOpen(false);
  };

  // -------------------------------------------------------------------------
  // Employee lookup
  // -------------------------------------------------------------------------

  const handleAssignPersonSelect = (employee: Employee) => {
    setTicket((previous) => ({
      ...previous,
      assign_person_id: employee.id,
      assign_person: `${employee.employee_code}-${employee.display_name}`,
    }));

    setSalespersonModalOpen(false);
  };

  // -------------------------------------------------------------------------
  // Supplier / partner lookup
  // -------------------------------------------------------------------------

  const handleSupplierSelect = (supplier: SupplierLookupItem) => {
    setTicket((previous) => ({
      ...previous,
      partner_id: supplier.id,
      partner: `${supplier.supplier_code}-${supplier.name}`,
    }));

    setSupplierModalOpen(false);
  };

  // -------------------------------------------------------------------------
  // Validation
  // -------------------------------------------------------------------------

  const validateForm = (): boolean => {
    const errors: string[] = [];

    if (!ticket.customer_no) {
      errors.push("Please select a customer.");
    }

    if (!ticket.open_date) {
      errors.push("Open Date is required.");
    }

    if (ticket.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ticket.email)) {
      errors.push("Please enter a valid email address.");
    }

    setValidationErrors(errors);

    return errors.length === 0;
  };

  // -------------------------------------------------------------------------
  // Save ticket and notes
  // -------------------------------------------------------------------------

  const save = async () => {
    setValidationErrors([]);

    if (!validateForm()) {
      setActiveTab("general");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    try {
      setSaving(true);

      const endpoint = id
        ? `/api/sales/support-tickets/${id}`
        : "/api/sales/support-tickets";

      const response = await fetch(endpoint, {
        method: id ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ticket,
          notes,
        }),
      });

      const data: {
        success?: boolean;
        ticket?: SupportTicket;
        error?: string;
        message?: string;
      } = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to save support ticket.");
      }

      toast.success(
        data.message ||
          (id
            ? "Support ticket updated successfully."
            : "Support ticket created successfully."),
      );

      router.push(`/${slug}/sales/support-ticket`);
      router.refresh();
    } catch (error) {
      console.error("Support Ticket Save Error:", error);

      const message =
        error instanceof Error
          ? error.message
          : "Unexpected error while saving support ticket.";

      setValidationErrors([message]);

      toast.error(message);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setSaving(false);
    }
  };

  // -------------------------------------------------------------------------
  // Stage update
  // -------------------------------------------------------------------------

  const handleStageChange = async (stage: TicketStage) => {
    if (!id || isUpdatingStatus || ticket.status === stage) return;

    try {
      setIsUpdatingStatus(true);

      const response = await fetch(`/api/sales/support-tickets/${id}/stage`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ stage }),
      });

      const data: {
        success?: boolean;
        ticket?: SupportTicket;
        error?: string;
      } = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to update ticket stage.");
      }

      setTicket((previous) => ({
        ...previous,
        status: stage,
        ...(data.ticket?.close_date
          ? { close_date: data.ticket.close_date.slice(0, 10) }
          : {}),
      }));

      toast.success(`Ticket stage changed to ${stage}.`);
    } catch (error) {
      console.error("Support Ticket Stage Error:", error);

      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to update ticket stage.",
      );
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  // -------------------------------------------------------------------------
  // Footer actions
  // -------------------------------------------------------------------------

  const handleConvertToCreditNote = () => {
    const confirmed = window.confirm(
      "Generate credit note for issues logged via support ticket?",
    );

    if (!confirmed) return;

    // Preserves the existing form behaviour. This is not connected to a
    // credit-note API yet.
    toast.success(
      "Credit note conversion is not connected to the backend yet.",
    );
  };

  const handleCancel = () => {
    router.push(`/${slug}/sales/support-ticket`);
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------



  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          {
            label: "Support Tickets",
            href: `/${slug}/sales/support-ticket`,
          },
          {
            label: ticket.ticket_no || "",
          },
        ]}
      />
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white dark:bg-slate-900 border dark:border-slate-800 rounded-xl p-4 shadow-sm">
        <h1 className="text-2xl font-bold px-4">
          {isUpdateMode ? "Edit Support Ticket" : "New Support Ticket"}
        </h1>
        {ticket.ticket_no && ticket.ticket_no !== "[Auto-Generated]" && (
          <div className="bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 px-2 py-1 rounded text-md font-bold border border-emerald-200 dark:border-emerald-900">
            {ticket.ticket_no}
          </div>
        )}
      </div>

      {validationErrors.length > 0 && (
        <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg space-y-1">
          {validationErrors.map((err, idx) => (
            <p
              key={idx}
              className="text-xs font-medium text-red-600 dark:text-red-400 flex items-center gap-1"
            >
              <Icon icon="tabler:alert-circle" className="inline w-3.5 h-3.5" />{" "}
              {err}
            </p>
          ))}
        </div>
      )}




      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-2 mb-4 px-4 pt-3 sm:flex-row sm:items-center">
          <SupportTicketFormTabs
            activeTab={activeTab}
            onChange={setActiveTab}
            noteCount={notes.length}
          />



          {isUpdateMode && (
          <SupportTicketStatusFlow
            status={ticket.status}
            disabled={isUpdatingStatus}
            onChange={handleStageChange}
          />
        )}
        </div>

        <div className="p-4">
          {activeTab === "general" && (
            <SupportTicketGeneralTab
              ticket={ticket}
              onChange={updateField}
              onSelectCustomer={() => setCustomerModalOpen(true)}
              onSelectEmployee={() => setSalespersonModalOpen(true)}
              onSelectPartner={() => setSupplierModalOpen(true)}
            />
          )}

          {activeTab === "details" && (
            <SupportTicketDetailsTab ticket={ticket} onChange={updateField} />
          )}

          {activeTab === "notes" && (
            <SupportTicketNotesTab
              ticketNo={ticket.ticket_no}
              notes={notes}
              onChange={setNotes}
              defaultAuthor={ticket.assign_person || "Current User"}
            />
          )}

          {activeTab === "attachments" && (
            <SupportTicketAttachmentsTab ticketId={id} readonly={!id} />
          )}
        </div>
      </div>


      <div className="flex flex-col justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="cancel"
            onClick={() => setActiveTab("attachments")}
          >
            <Icon icon="lucide:paperclip" className="mr-1.5 h-3.5 w-3.5" />
            Attachments
          </Button>

          <Button
            type="button"
            variant="cancel"
            onClick={() => setActiveTab("notes")}
          >
            <Icon icon="lucide:history" className="mr-1.5 h-3.5 w-3.5" />
            Notes History
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {isUpdateMode && ticket.status !== "Closed" && (
            <>
              <Button
                type="button"
                variant="cancel"
                onClick={handleConvertToCreditNote}
              >
                Convert into Credit Note
              </Button>

              <Button
                type="button"
                variant="cancel"
                onClick={() => handleStageChange("Closed")}
                disabled={isUpdatingStatus}
              >
                Close Ticket
              </Button>
            </>
          )}

          <Button
            type="button"
            variant="save"
            onClick={save}
            disabled={saving || isUpdatingStatus}
          >
            {saving ? (
              <>
                <Icon
                  icon="lucide:loader-circle"
                  className="mr-1.5 h-3.5 w-3.5 animate-spin"
                />
                Saving...
              </>
            ) : (
              <>
                <Icon icon="lucide:save" className="mr-1.5 h-3.5 w-3.5" />
                Save
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="cancel"
            onClick={handleCancel}
            disabled={saving}
          >
            Cancel
          </Button>
        </div>
      </div>


      <CustomerLookupModal
        open={customerModalOpen}
        onClose={() => setCustomerModalOpen(false)}
        onSelect={handleCustomerSelect}
      />

      <SalespersonLookupModal
        open={salespersonModalOpen}
        onClose={() => setSalespersonModalOpen(false)}
        onSelect={handleAssignPersonSelect}
      />

      <SupplierLookupModal
        open={supplierModalOpen}
        onClose={() => setSupplierModalOpen(false)}
        onSelect={handleSupplierSelect}
      />
    </div>
  );
} */
