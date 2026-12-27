import { Link } from "wouter";
import { ArrowDown, ArrowRight, Check, CircleCheck, MessageCircle, ShieldCheck, Sparkles, WalletCards } from "lucide-react";

export default function OwnerLanding() {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return (
    <main className="min-h-[100dvh] overflow-hidden bg-background">
      <header className="mx-auto flex max-w-[1240px] items-center justify-between px-5 py-5 md:px-9">
        <Link href="/" className="flex items-center gap-3" data-testid="link-home-logo">
          <img src={`${base}/logo.svg`} alt="Zaeem’s Desk" className="h-10 w-10 rounded-xl" />
          <div><div className="font-display text-[17px] font-extrabold tracking-tight">Zaeem’s Desk</div><div className="text-[10px] uppercase tracking-[.16em] text-muted-foreground">Owner operations</div></div>
        </Link>
        <div className="flex items-center gap-3">
          <span className="hidden items-center gap-2 text-xs font-medium text-muted-foreground sm:flex"><span className="h-2 w-2 rounded-full bg-primary" /> Private workspace</span>
          <Link href="/sign-in" data-testid="link-owner-sign-in" className="rounded-lg border border-border px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-muted">Owner sign in <ArrowRight className="ml-2 inline h-4 w-4" /></Link>
        </div>
      </header>

      <section className="relative mx-auto grid max-w-[1240px] items-center gap-12 px-5 pb-20 pt-12 md:grid-cols-[1.02fr_.98fr] md:px-9 md:pb-28 md:pt-20">
        <div className="relative z-10">
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/[.07] px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.13em] text-primary"><ShieldCheck className="h-3.5 w-3.5" /> Owner-only console</div>
          <h1 className="max-w-[690px] font-display text-[clamp(3.1rem,7.4vw,6.6rem)] font-extrabold leading-[.96] tracking-[-.07em]">Good chats.<br /><span className="text-primary">Clear decisions.</span></h1>
          <p className="mt-7 max-w-[495px] text-[17px] leading-7 text-muted-foreground">One quiet place to follow Zaeem Jamil’s WhatsApp enquiries, read the full conversation, and review payment claims with care.</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link href="/sign-in" className="group inline-flex items-center rounded-lg bg-primary px-5 py-3.5 text-sm font-bold text-primary-foreground shadow-[0_8px_24px_-13px_hsl(var(--primary))] transition-transform hover:-translate-y-0.5" data-testid="link-sign-in-primary">Enter owner console <ArrowRight className="ml-3 h-4 w-4 transition-transform group-hover:translate-x-1" /></Link>
            <a href="#how-it-works" className="inline-flex items-center rounded-lg px-4 py-3.5 text-sm font-semibold text-foreground hover:bg-muted">How it works <ArrowDown className="ml-2 h-4 w-4" /></a>
          </div>
          <div className="mt-14 flex max-w-[500px] items-center gap-4 border-t border-border pt-5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#e2eadf] text-primary"><MessageCircle className="h-5 w-5" /></div>
            <p className="text-xs leading-5 text-muted-foreground">Built around the WhatsApp flow already in use.<br /><strong className="font-semibold text-foreground">No customer account required.</strong></p>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-[520px]">
          <div className="absolute -right-20 -top-16 h-80 w-80 rounded-full bg-[#dce8d7] opacity-65 blur-3xl" />
          <div className="absolute -bottom-12 -left-9 h-60 w-60 rounded-full bg-[#ece4ce] opacity-70 blur-3xl" />
          <div className="relative rounded-[28px] border border-[#d7dfd4] bg-[#fbfaf5] p-4 shadow-[0_32px_90px_-45px_rgba(31,65,48,.38)] md:p-6">
            <div className="flex items-center justify-between border-b border-[#e6e9df] pb-4">
              <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#dce9da] font-display font-bold text-primary">ZD</div><div><p className="text-sm font-bold">Customer enquiries</p><p className="mt-0.5 text-[10px] text-muted-foreground">WhatsApp · Owner view</p></div></div>
              <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-bold text-primary">PRIVATE</span>
            </div>
            <div className="space-y-3 py-5">
              <div className="max-w-[84%] rounded-2xl rounded-tl-sm border border-[#e6e9df] bg-white px-4 py-3 text-[12px] leading-[1.65] text-[#384a40] shadow-sm">Assalam-o-alaikum, what products and prices do you have available right now?</div>
              <div className="ml-auto max-w-[88%] rounded-2xl rounded-tr-sm bg-[#e0eddf] px-4 py-3 text-[12px] leading-[1.65] text-[#284b37]">Wa-alaikum-assalam! Here are our available items and prices from your store catalog. Let me know what you’d like to order.</div>
              <div className="max-w-[84%] rounded-2xl rounded-tl-sm border border-[#e6e9df] bg-white px-4 py-3 text-[12px] leading-[1.65] text-[#384a40] shadow-sm">I’ve sent the payment receipt.</div>
            </div>
            <div className="rounded-xl border border-[#e8dcb7] bg-[#fbf5e7] p-3.5">
              <div className="flex gap-3">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#f0e3c1] text-[#83642b]"><WalletCards className="h-4 w-4" /></div>
                <div><p className="text-xs font-bold text-[#594927]">Receipt needs a human check</p><p className="mt-1 text-[11px] leading-5 text-[#75643e]">Open the customer’s chat and verify the transfer in your bank or wallet app. A screenshot alone is not proof of payment.</p></div>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-[#e6e9df] pt-4">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-[#496554]"><CircleCheck className="h-4 w-4 text-primary" /> Review before confirming</div>
              <span className="font-mono-data text-[10px] text-muted-foreground">Any business · 24/7 AI</span>
            </div>
          </div>
          <div className="absolute -bottom-6 -right-2 flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 shadow-lg md:-right-7"><div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-primary"><Check className="h-4 w-4" /></div><div><p className="text-[11px] font-bold">Careful by design</p><p className="text-[10px] text-muted-foreground">Every payment is reviewed by you</p></div></div>
        </div>
      </section>

      <section className="border-y border-[#dce3d9] bg-[#edf1e9]">
        <div className="mx-auto grid max-w-[1240px] gap-8 px-5 py-8 md:grid-cols-[1fr_2fr] md:px-9 md:py-10">
          <div className="flex items-center gap-3"><Sparkles className="h-5 w-5 text-primary" /><span className="text-xs font-bold uppercase tracking-[.16em] text-primary">Built for any business</span></div>
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><h2 className="font-display text-3xl font-extrabold tracking-tight md:text-4xl">Your rules. Any shop or brand.</h2><p className="font-mono-data text-[22px] font-medium text-primary">24/7 <span className="text-xs text-muted-foreground">WhatsApp AI</span></p></div>
        </div>
      </section>

      <section id="how-it-works" className="mx-auto max-w-[1240px] px-5 py-20 md:px-9 md:py-28">
        <div className="grid gap-12 md:grid-cols-[.75fr_1.25fr]">
          <div><div className="text-[11px] font-bold uppercase tracking-[.17em] text-primary">A small, clear workflow</div><h2 className="mt-4 max-w-sm font-display text-4xl font-extrabold leading-[1.05] tracking-[-.04em] md:text-5xl">Less hunting.<br />Better follow-through.</h2><p className="mt-5 max-w-sm text-sm leading-6 text-muted-foreground">The console stays close to the real customer record, so the next step is always obvious.</p></div>
          <div className="divide-y divide-border border-y border-border">
            {[["01", "Read the conversation", "See customer context and the latest WhatsApp messages together."], ["02", "Review the receipt claim", "Compare what the customer shared with the chat and your Easypaisa account."], ["03", "Record the decision", "Confirm only after direct verification, or reject with an optional note."]].map(([number, title, body]) => <div key={number} className="grid gap-3 py-6 sm:grid-cols-[58px_1fr] sm:gap-5"><div className="font-mono-data text-xs text-primary">{number} /</div><div><h3 className="font-display text-lg font-bold">{title}</h3><p className="mt-1.5 max-w-lg text-sm leading-6 text-muted-foreground">{body}</p></div></div>)}
          </div>
        </div>
      </section>

      <section className="mx-5 mb-16 overflow-hidden rounded-[24px] bg-[#183d2c] text-[#f4f2e8] md:mx-auto md:max-w-[1240px]">
        <div className="relative grid gap-8 px-7 py-10 md:grid-cols-[1fr_auto] md:items-center md:px-12 md:py-12">
          <div className="absolute -right-16 -top-28 h-72 w-72 rounded-full border border-white/10" /><div className="absolute -right-4 -top-16 h-48 w-48 rounded-full border border-white/10" />
          <div className="relative"><div className="text-[10px] font-bold uppercase tracking-[.18em] text-[#9dcc9d]">Ready when you are</div><h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight md:text-4xl">Pick up where customers are.</h2><p className="mt-2 max-w-lg text-sm leading-6 text-[#c3d0c6]">Sign in to the private console to manage enquiries, payments, and your WhatsApp connection.</p></div>
          <Link href="/sign-in" className="relative inline-flex w-fit items-center rounded-lg bg-[#d7e9d0] px-5 py-3 text-sm font-bold text-[#214531] transition-transform hover:-translate-y-0.5" data-testid="link-sign-in-footer">Owner sign in <ArrowRight className="ml-3 h-4 w-4" /></Link>
        </div>
      </section>
      <footer className="mx-auto flex max-w-[1240px] flex-col justify-between gap-2 px-5 pb-7 text-[11px] text-muted-foreground sm:flex-row md:px-9"><span>Zaeem Jamil · WhatsApp sales operations</span><span>Private owner workspace</span></footer>
    </main>
  );
}