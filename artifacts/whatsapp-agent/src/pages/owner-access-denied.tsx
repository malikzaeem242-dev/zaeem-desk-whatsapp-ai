import { useState, type FormEvent } from "react";
import { Link, Redirect } from "wouter";
import { useClerk, useUser } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetMyAccessRequestQueryKey,
  useCreateAccessRequest,
  useGetMyAccessRequest,
} from "@workspace/api-client-react";
import { ArrowLeft, CheckCircle2, Clock3, LogOut, Send, ShieldAlert, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";

export default function OwnerAccessDenied() {
  const { signOut } = useClerk();
  const { user, isLoaded, isSignedIn } = useUser();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const accessQuery = useGetMyAccessRequest({ query: { enabled: isLoaded && Boolean(isSignedIn), queryKey: getGetMyAccessRequestQueryKey(), retry: false } });
  const createRequest = useCreateAccessRequest();
  const [note, setNote] = useState("");
  const status = accessQuery.data?.status || "not_requested";
  const email = user?.primaryEmailAddress?.emailAddress || user?.emailAddresses?.[0]?.emailAddress || "";

  const sendRequest = async () => {
    try {
      await createRequest.mutateAsync({ data: { note: note.trim() || undefined } });
      await queryClient.invalidateQueries({ queryKey: getGetMyAccessRequestQueryKey() });
      toast({ title: "Request sent", description: "The workspace owner has been emailed to review your request." });
    } catch {
      await queryClient.invalidateQueries({ queryKey: getGetMyAccessRequestQueryKey() });
      toast({ variant: "destructive", title: "Owner email not sent", description: "Your request may be saved. Retry the notification after checking the email setup." });
    }
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await sendRequest();
  };

  const statusContent = {
    not_requested: { title: "No request submitted", description: "Send a short note to the workspace owner explaining why you need dashboard access.", icon: ShieldAlert, color: "text-[#8a6531]", fill: "bg-[#f5edda]" },
    pending: { title: "Request awaiting review", description: "Your request is waiting for the workspace owner. You can return here to check for an update.", icon: Clock3, color: "text-[#8a6531]", fill: "bg-[#f5edda]" },
    accepted: { title: "Access approved", description: "Your account has been approved. Try opening the dashboard again.", icon: CheckCircle2, color: "text-primary", fill: "bg-primary/10" },
    rejected: { title: "Request was declined", description: "The owner has declined this request. Contact them directly if your access needs have changed.", icon: XCircle, color: "text-destructive", fill: "bg-destructive/10" },
  }[status];
  const StatusIcon = statusContent.icon;

  if (!isLoaded) return <main className="flex min-h-[100dvh] items-center justify-center bg-background p-6"><div className="w-full max-w-md space-y-3 rounded-2xl border border-border bg-card p-7"><Skeleton className="h-10 w-10 rounded-xl" /><Skeleton className="h-6 w-3/4" /><Skeleton className="h-4 w-full" /></div></main>;
  if (!isSignedIn) return <Redirect to="/sign-in" />;

  return <main className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-background px-4 py-10">
    <div className="pointer-events-none absolute -right-28 -top-28 h-80 w-80 rounded-full border-[48px] border-primary/[.045]" />
    <div className="pointer-events-none absolute -bottom-36 -left-24 h-80 w-80 rounded-full border-[40px] border-[#a97943]/[.055]" />
    <div className="relative w-full max-w-[540px] rounded-2xl border border-border bg-card p-6 shadow-[0_22px_70px_-48px_rgba(31,65,48,.45)] md:p-9">
      <div className="flex items-start justify-between gap-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#f7e9e4] text-destructive"><ShieldAlert className="h-6 w-6" /></div>
        <Link data-testid="link-denied-home" href="/" className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />Public home</Link>
      </div>
      <p className="mt-7 text-[10px] font-bold uppercase tracking-[.18em] text-destructive">Private workspace</p>
      <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight">Dashboard access is owner-approved.</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">Your account is signed in, but it is not yet authorized to view customer conversations or payment details.</p>

      {accessQuery.isLoading ? <div className="mt-7 space-y-3 rounded-xl border border-border p-4"><Skeleton className="h-4 w-48" /><Skeleton className="h-3 w-full" /></div> :
        accessQuery.isError ? <div className="mt-7 rounded-xl border border-destructive/20 bg-destructive/[.035] p-4"><p className="text-sm font-bold">Couldn’t check request status</p><p className="mt-1 text-xs text-muted-foreground">Your account is still restricted. Retry to check for an existing request.</p><Button data-testid="button-retry-access-status" variant="outline" size="sm" onClick={() => void accessQuery.refetch()} className="mt-3">Retry status check</Button></div> :
        <section className="mt-7 rounded-xl border border-border bg-background p-4" aria-live="polite">
          <div className="flex items-start gap-3"><div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${statusContent.fill} ${statusContent.color}`}><StatusIcon className="h-[18px] w-[18px]" /></div><div><p className="text-sm font-bold" data-testid="status-access-request">{statusContent.title}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{statusContent.description}</p></div></div>
          {accessQuery.data?.createdAt && <p className="mt-3 border-t border-border pt-3 text-[10px] text-muted-foreground">Submitted {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(accessQuery.data.createdAt))}</p>}
        </section>}

      {status === "pending" && <Button data-testid="button-retry-access-notification" type="button" variant="outline" onClick={() => void sendRequest()} disabled={createRequest.isPending} className="mt-4 w-full">
        {createRequest.isPending ? "Sending email…" : "Retry owner email notification"}<Send className="ml-2 h-4 w-4" />
      </Button>}

      {!accessQuery.isLoading && !accessQuery.isError && status === "not_requested" && <form onSubmit={submit} className="mt-5 space-y-3">
        <div className="rounded-lg bg-muted/50 px-3 py-2.5"><p className="text-[9px] font-bold uppercase tracking-[.14em] text-muted-foreground">Signed-in email</p><p className="mt-1 truncate text-xs font-semibold" data-testid="text-access-request-email">{email || "Email unavailable"}</p></div>
        <div><label htmlFor="access-request-note" className="mb-1.5 block text-xs font-bold">Note to the owner <span className="font-normal text-muted-foreground">(optional)</span></label><textarea id="access-request-note" data-testid="input-access-request-note" value={note} onChange={(event) => setNote(event.target.value.slice(0, 500))} maxLength={500} placeholder="What do you need access to?" className="min-h-[92px] w-full resize-y rounded-lg border border-input bg-background px-3 py-2.5 text-sm leading-5 outline-none transition-colors placeholder:text-muted-foreground/65 focus:border-primary focus:ring-2 focus:ring-primary/15" /><p className="mt-1 text-right text-[10px] text-muted-foreground">{note.length}/500</p></div>
        <Button data-testid="button-submit-access-request" type="submit" disabled={createRequest.isPending || !email} className="w-full">{createRequest.isPending ? "Sending request…" : "Request dashboard access"}<Send className="ml-2 h-4 w-4" /></Button>
      </form>}

      {status === "accepted" && <Link href="/dashboard" data-testid="link-open-dashboard-after-approval" className="mt-5 inline-flex w-full items-center justify-center rounded-lg bg-primary px-4 py-3 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90">Open dashboard</Link>}

      <div className="mt-7 flex items-center justify-between border-t border-border pt-4">
        <p className="max-w-[300px] text-[10px] leading-4 text-muted-foreground">Only approved accounts can see customer information.</p>
        <button data-testid="button-denied-sign-out" type="button" onClick={() => signOut({ redirectUrl: import.meta.env.BASE_URL.replace(/\/$/, "") || "/" })} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><LogOut className="h-3.5 w-3.5" />Sign out</button>
      </div>
    </div>
  </main>;
}
