import { useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { getGetCurrentOwnerQueryKey, getListWhatsappPaymentReceiptsQueryKey, useGetCurrentOwner, useListWhatsappPaymentReceipts, useReviewWhatsappPaymentReceipt } from "@workspace/api-client-react";
import type { WhatsappPaymentReceipt } from "@workspace/api-client-react";
import { AlertTriangle, ArrowDownLeft, Check, CheckCircle2, CircleDollarSign, Clock3, ExternalLink, FileCheck2, LoaderCircle, RefreshCw, ShieldCheck, X, XCircle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";

type ReceiptStatus = "pending" | "confirmed" | "rejected";
const FILTERS: { value: ReceiptStatus; label: string; icon: typeof Clock3 }[] = [
  { value: "pending", label: "Needs review", icon: Clock3 },
  { value: "confirmed", label: "Confirmed", icon: CheckCircle2 },
  { value: "rejected", label: "Rejected", icon: XCircle },
];

function displayDate(value?: string | null) {
  if (!value) return "Not provided";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function pkr(value?: string | null) {
  if (!value) return "Not provided";
  return `PKR ${value}`;
}

export default function Payments() {
  const [status, setStatus] = useState<ReceiptStatus>("pending");
  const { data: receipts, isLoading, isError, error, isFetching, refetch } = useListWhatsappPaymentReceipts({ status });
  const currentOwner = useGetCurrentOwner({ query: { queryKey: getGetCurrentOwnerQueryKey(), retry: false } });
  const canReview = currentOwner.data?.isOwner === true;
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const mutation = useReviewWhatsappPaymentReceipt();

  const submitReview = async (receipt: WhatsappPaymentReceipt, nextStatus: "confirmed" | "rejected", note: string) => {
    if (receipt.status !== "pending" || mutation.isPending) return;
    try {
      await mutation.mutateAsync({ id: receipt.id, data: { status: nextStatus, reviewNote: note.trim() || null } });
      await queryClient.invalidateQueries({ queryKey: getListWhatsappPaymentReceiptsQueryKey() });
      toast({ title: nextStatus === "confirmed" ? "Payment confirmed" : "Receipt rejected", description: `${receipt.contactName || receipt.phoneNumber} has been updated.` });
    } catch {
      toast({ variant: "destructive", title: "Review failed", description: "The receipt could not be updated. Your queue is unchanged; please retry." });
    }
  };

  return <div className="mx-auto w-full max-w-[1180px] px-4 pb-12 pt-7 md:px-9 md:pt-10">
    <header className="flex flex-col justify-between gap-5 border-b border-border pb-7 sm:flex-row sm:items-end">
      <div>
        <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.17em] text-primary"><CircleDollarSign className="h-4 w-4" /> Sales operations <span className="text-border">/</span> Payment review</div>
        <h1 className="font-display text-4xl font-extrabold tracking-[-.045em] md:text-[46px]">Receipt queue</h1>
        <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">Review customer-submitted payment details. A receipt image is a claim, not proof that funds arrived.</p>
      </div>
      <button type="button" data-testid="button-refresh-payments" onClick={() => refetch()} disabled={isFetching} className="inline-flex w-fit items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5 text-xs font-semibold transition-colors hover:bg-muted disabled:opacity-60">
        <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh queue
      </button>
    </header>

    <section aria-label="Payment verification reminder" className="mt-6 grid gap-4 rounded-xl border border-[#e7d7ae] bg-[#f8f1df] p-4 sm:grid-cols-[auto_1fr] sm:items-start md:p-5">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#eee2c4] text-[#84672d]"><AlertTriangle className="h-[18px] w-[18px]" /></div>
      <div>
        <h2 className="text-sm font-bold text-[#544625]">Verify outside this screen before confirming</h2>
        <p className="mt-1 max-w-4xl text-xs leading-5 text-[#73643e]">The original receipt image is not stored here. Inspect the customer’s WhatsApp chat, then check Easypaisa directly for the incoming transfer and amount. Screenshot content alone never proves money arrived.</p>
      </div>
    </section>
    {!canReview && <div className="mt-4 flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs leading-5 text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />You can review payment records, but only the workspace owner can confirm or reject a receipt.</div>}

    <section className="mt-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">Review records</div>
          <p className="mt-1 text-xs text-muted-foreground">{status === "pending" ? "Only pending receipts can be changed." : `Read-only ${status} records.`}</p>
        </div>
        <div className="flex w-full gap-1 rounded-xl border border-border bg-[#eeeee7] p-1 sm:w-auto" role="tablist" aria-label="Receipt status">
          {FILTERS.map(({ value, label, icon: Icon }) => <button key={value} role="tab" aria-selected={status === value} data-testid={`tab-payments-${value}`} type="button" onClick={() => setStatus(value)} className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-semibold transition-all sm:flex-initial ${status === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}><Icon className={`h-3.5 w-3.5 ${status === value ? "text-primary" : ""}`} />{label}</button>)}
        </div>
      </div>

      <div className="mt-4 space-y-3">
        {isLoading ? <div className="space-y-3">{Array.from({ length: 3 }, (_, i) => <div key={i} className="rounded-xl border border-border bg-card p-5"><div className="flex justify-between gap-4"><div className="space-y-2"><Skeleton className="h-4 w-40" /><Skeleton className="h-3 w-28" /></div><Skeleton className="h-7 w-24 rounded-full" /></div><Skeleton className="mt-6 h-16 w-full" /></div>)}</div> :
          isError ? <div className="rounded-xl border border-destructive/25 bg-card px-6 py-12 text-center" data-testid="state-payments-error"><div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-destructive/10 text-destructive"><AlertTriangle className="h-5 w-5" /></div><h2 className="mt-4 font-display text-xl font-bold">Couldn’t load the review queue</h2><p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{error instanceof Error ? error.message : "Check your connection and try again."}</p><button type="button" data-testid="button-retry-payments" onClick={() => refetch()} className="mt-5 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground">Try again</button></div> :
          !receipts?.length ? <div className="rounded-xl border border-dashed border-border bg-card/60 px-5 py-14 text-center" data-testid={`state-payments-empty-${status}`}><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#e8eee4] text-primary"><FileCheck2 className="h-6 w-6" /></div><h2 className="mt-4 font-display text-xl font-bold">{status === "pending" ? "Nothing waiting for review" : `No ${status} receipts`}</h2><p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">{status === "pending" ? "New customer receipt claims will appear here when the system receives them. No payment records are being shown until the API returns them." : "There are no records in this status yet."}</p></div> :
          receipts.map((receipt) => <ReceiptCard key={receipt.id} receipt={receipt} canReview={canReview} mutationPending={mutation.isPending && mutation.variables?.id === receipt.id} onReview={submitReview} />)}
      </div>
    </section>

    <div className="mt-7 flex items-start gap-2 border-t border-border pt-4 text-[11px] leading-5 text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p>Reviews are recorded against the original receipt. Only pending records can be reviewed; confirmed and rejected records are shown for reference.</p></div>
  </div>;
}

function ReceiptCard({ receipt, canReview, mutationPending, onReview }: { receipt: WhatsappPaymentReceipt; canReview: boolean; mutationPending: boolean; onReview: (receipt: WhatsappPaymentReceipt, status: "confirmed" | "rejected", note: string) => Promise<void> }) {
  const [note, setNote] = useState("");
  const [verified, setVerified] = useState(false);
  const pending = receipt.status === "pending";
  const badge = receipt.status === "confirmed"
    ? { label: "Confirmed", className: "bg-primary/10 text-primary", icon: CheckCircle2 }
    : receipt.status === "rejected"
      ? { label: "Rejected", className: "bg-destructive/10 text-destructive", icon: XCircle }
      : { label: "Needs review", className: "bg-[#f5edda] text-[#816529]", icon: Clock3 };
  const BadgeIcon = badge.icon;
  return <article className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_5px_18px_-16px_rgba(29,58,42,.35)]" data-testid={`card-payment-${receipt.id}`}>
    <div className="flex flex-col justify-between gap-3 border-b border-border/70 px-4 py-4 sm:flex-row sm:items-center sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#e6ede3] text-primary"><ArrowDownLeft className="h-[18px] w-[18px]" /></div>
        <div className="min-w-0"><h3 className="truncate text-sm font-bold" data-testid={`text-payment-contact-${receipt.id}`}>{receipt.contactName || receipt.phoneNumber}</h3><p className="mt-0.5 font-mono-data text-[10px] text-muted-foreground">{receipt.phoneNumber} <span className="px-1 text-border">/</span> receipt {receipt.id}</p></div>
      </div>
      <div className="flex items-center gap-3 pl-[52px] sm:pl-0"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ${badge.className}`} data-testid={`status-payment-${receipt.id}`}><BadgeIcon className="h-3 w-3" />{badge.label}</span><Link href={`/conversations/${receipt.conversationId}`} data-testid={`link-payment-conversation-${receipt.id}`} className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline">Open chat <ExternalLink className="h-3 w-3" /></Link></div>
    </div>
    <div className="grid gap-5 px-4 py-5 md:grid-cols-[.78fr_1.22fr] md:px-5">
      <div>
        <div className="mb-3 text-[9px] font-bold uppercase tracking-[.17em] text-muted-foreground">Customer-submitted details</div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-4">
          <Field label="Claimed amount" value={pkr(receipt.amountPkr)} prominent />
          <Field label="Transaction date" value={displayDate(receipt.transactionDate)} />
          <Field label="Reference" value={receipt.transactionReference || "Not provided"} mono />
          <Field label="Recipient name" value={receipt.recipientName || "Not provided"} />
          <Field label="Visible status" value={receipt.visibleTransferStatus || "Not provided"} />
          <Field label="Submitted" value={displayDate(receipt.createdAt)} />
        </div>
      </div>
      <div className="rounded-lg bg-[#f3f3ec] p-3.5 md:p-4">
        <div className="mb-2 flex items-center gap-2 text-[9px] font-bold uppercase tracking-[.17em] text-muted-foreground"><FileCheck2 className="h-3.5 w-3.5" /> Receipt summary</div>
        <p className="whitespace-pre-wrap break-words text-xs leading-5 text-foreground/80" data-testid={`text-payment-summary-${receipt.id}`}>{receipt.receiptSummary}</p>
        <p className="mt-3 border-t border-border/70 pt-2 text-[10px] leading-4 text-muted-foreground">Image not stored. Open the WhatsApp chat to inspect the original message.</p>
      </div>
    </div>
    {pending && canReview ? <div className="border-t border-border/70 px-4 py-4 md:px-5">
      <label htmlFor={`review-note-${receipt.id}`} className="mb-1.5 block text-[10px] font-bold uppercase tracking-[.14em] text-muted-foreground">Review note <span className="font-normal normal-case tracking-normal">(optional)</span></label>
      <textarea id={`review-note-${receipt.id}`} data-testid={`input-review-note-${receipt.id}`} value={note} onChange={(event) => setNote(event.target.value.slice(0, 500))} maxLength={500} placeholder="Add context for this decision" className="min-h-[70px] w-full resize-y rounded-lg border border-input bg-background px-3 py-2.5 text-xs leading-5 outline-none transition-colors placeholder:text-muted-foreground/65 focus:border-primary focus:ring-2 focus:ring-primary/15" />
      <div className="mt-3 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <label className="flex cursor-pointer items-start gap-2 text-[10px] leading-4 text-muted-foreground sm:max-w-[390px]">
          <input data-testid={`checkbox-verify-payment-${receipt.id}`} type="checkbox" checked={verified} onChange={(event) => setVerified(event.target.checked)} className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#286b48]" />
          I checked the WhatsApp chat and verified the incoming transfer directly in Easypaisa.
        </label>
        <div className="flex gap-2">
          <button type="button" data-testid={`button-reject-payment-${receipt.id}`} disabled={mutationPending} onClick={() => onReview(receipt, "rejected", note)} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-destructive/25 px-3 py-2.5 text-xs font-bold text-destructive transition-colors hover:bg-destructive/5 disabled:opacity-55 sm:flex-none"><X className="h-3.5 w-3.5" /> Reject</button>
          <button type="button" data-testid={`button-confirm-payment-${receipt.id}`} disabled={mutationPending || !verified} onClick={() => onReview(receipt, "confirmed", note)} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-2.5 text-xs font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none">{mutationPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}Confirm verified payment</button>
        </div>
      </div>
    </div> : pending ? <div className="border-t border-border/70 bg-muted/25 px-4 py-3 text-[10px] leading-5 text-muted-foreground md:px-5">Awaiting owner review. No decision has been recorded.</div> : <div className="flex flex-col gap-1.5 border-t border-border/70 bg-muted/25 px-4 py-3 text-[10px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between md:px-5"><span>{receipt.reviewNote ? `Review note: ${receipt.reviewNote}` : "No review note added."}</span><span>Reviewed {displayDate(receipt.reviewedAt)}{receipt.reviewedBy ? ` · ${receipt.reviewedBy}` : ""}</span></div>}
  </article>;
}

function Field({ label, value, mono, prominent }: { label: string; value: string; mono?: boolean; prominent?: boolean }) {
  return <div className="min-w-0"><div className="text-[9px] font-medium uppercase tracking-[.12em] text-muted-foreground">{label}</div><div className={`mt-1 truncate text-xs ${prominent ? "font-display text-[17px] font-extrabold text-primary" : "font-medium"} ${mono ? "font-mono-data" : ""}`}>{value}</div></div>;
}