// app/components/reports/vat/VatSettingsDialog.tsx
// VAT Return Settings: VAT registration number, the settlement (HMRC VAT) account, and the
// company's connection to HMRC for Making Tax Digital.

"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Icon } from "@iconify/react";

import AccountPicker from "@/app/components/hr/payroll/AccountPicker";
import type { VatSettingsView } from "@/types/finance/vat-return";

import { hmrcClientInfo } from "./hmrcBrowser";
import { Note, VAT_API, VatModal, errText, fmtWhen, vBtn, vBtnPrimary, vInput, vLabel, vatJson } from "./vatUi";

export default function VatSettingsDialog({
  open,
  onClose,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  onChanged: (s: VatSettingsView) => void;
}) {
  const pathname = usePathname();
  const [settings, setSettings] = useState<VatSettingsView | null>(null);
  const [vrn, setVrn] = useState("");
  const [account, setAccount] = useState<VatSettingsView["settlement_account"]>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    vatJson<VatSettingsView>(`${VAT_API}/settings`)
      .then((s) => {
        if (cancelled) return;
        setSettings(s);
        setVrn(s.vrn ?? "");
        setAccount(s.settlement_account);
        setError(null);
        setNotice(null);
      })
      .catch((e) => !cancelled && setError(errText(e, "Could not load the settings.")));
    return () => {
      cancelled = true;
    };
  }, [open]);

  const act = async (key: string, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await work();
    } catch (e) {
      setError(errText(e, "Something went wrong."));
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    act("save", async () => {
      const s = await vatJson<VatSettingsView>(`${VAT_API}/settings`, { method: "PUT", body: { vrn, settlement_account_id: account?.id ?? null } });
      setSettings(s);
      onChanged(s);
      setNotice("Settings saved.");
    });

  const connect = () =>
    act("connect", async () => {
      const { url } = await vatJson<{ url: string }>(`${VAT_API}/hmrc/connect`, { method: "POST", body: { return_to: pathname } });
      window.location.assign(url);
    });

  const disconnect = () =>
    act("disconnect", async () => {
      const s = await vatJson<VatSettingsView>(`${VAT_API}/hmrc/disconnect`, { method: "POST" });
      setSettings(s);
      onChanged(s);
      setNotice("Disconnected from HMRC.");
    });

  const testHeaders = () =>
    act("test", async () => {
      const res = await vatJson<{ code?: string; message?: string; errors?: { message: string }[]; warnings?: { message: string }[] }>(
        `${VAT_API}/hmrc/test-headers`,
        { method: "POST", body: { client: hmrcClientInfo() } },
      );
      const issues = [...(res.errors ?? []), ...(res.warnings ?? [])].map((x) => x.message);
      setNotice(issues.length ? `HMRC header check: ${res.message ?? ""} ${issues.join(" ")}` : `HMRC header check: ${res.message ?? res.code ?? "passed"}.`);
    });

  const h = settings?.hmrc;

  return (
    <VatModal
      open={open}
      title="VAT Return Settings"
      icon="tabler:settings"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={vBtn} onClick={onClose}>
            Close
          </button>
          <button type="button" className={vBtnPrimary} disabled={!settings || Boolean(busy)} onClick={() => void save()}>
            <Icon icon={busy === "save" ? "tabler:loader-2" : "tabler:device-floppy"} className={busy === "save" ? "animate-spin" : ""} />
            Save Settings
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {error && <Note tone="error">{error}</Note>}
        {notice && <Note tone="ok">{notice}</Note>}
        {!settings ? (
          <p className="py-8 text-center text-sm text-slate-500">Loading…</p>
        ) : (
          <>
            <section className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Business</h3>
              <div>
                <label className={vLabel}>VAT registration number (VRN)</label>
                <input className={vInput} value={vrn} onChange={(e) => setVrn(e.target.value)} placeholder="e.g. GB123456789" maxLength={14} />
              </div>
              <AccountPicker
                label="VAT settlement account"
                hint="The account a submitted return moves the VAT balances to, e.g. 'HMRC VAT liability'."
                value={account}
                onChange={setAccount}
              />
              <p className="text-[11px] text-slate-500">
                When a return is submitted, its settlement journal clears the VAT accounts to this account. The VAT you owe (or are owed) then sits
                there until you pay HMRC (or HMRC repays you).
              </p>
            </section>

            <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <Icon icon="tabler:building-bank" className="h-5 w-5 text-emerald-700" />
                  HMRC Making Tax Digital
                </h3>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    h?.environment === "production" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {h?.environment === "production" ? "Live" : "Sandbox (test)"}
                </span>
              </div>
              {!h?.configured ? (
                <Note tone="warn">
                  HMRC isn&apos;t set up on this server yet. The platform administrator needs to add the HMRC Developer Hub application details
                  (HMRC_CLIENT_ID and HMRC_CLIENT_SECRET).
                </Note>
              ) : h.connected ? (
                <Note tone="ok">
                  Connected {fmtWhen(h.connected_at)}. The connection lasts until {fmtWhen(h.expires_at)}; reconnect before then.
                </Note>
              ) : (
                <Note>Connect with the business&apos;s Government Gateway account (or an authorised agent) to submit returns online.</Note>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={vBtnPrimary} disabled={!h?.configured || Boolean(busy)} onClick={() => void connect()}>
                  <Icon icon={busy === "connect" ? "tabler:loader-2" : "tabler:plug-connected"} className={busy === "connect" ? "animate-spin" : ""} />
                  {h?.connected ? "Reconnect to HMRC" : "Connect to HMRC"}
                </button>
                {h?.connected && (
                  <button type="button" className={vBtn} disabled={Boolean(busy)} onClick={() => void disconnect()}>
                    <Icon icon="tabler:plug-x" />
                    Disconnect
                  </button>
                )}
                {h?.connected && h.environment === "sandbox" && (
                  <button type="button" className={vBtn} disabled={Boolean(busy)} onClick={() => void testHeaders()}>
                    <Icon icon={busy === "test" ? "tabler:loader-2" : "tabler:shield-check"} className={busy === "test" ? "animate-spin" : ""} />
                    Check fraud prevention headers
                  </button>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </VatModal>
  );
}
