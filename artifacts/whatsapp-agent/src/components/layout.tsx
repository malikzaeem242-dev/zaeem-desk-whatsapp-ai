import { Link, useLocation } from "wouter";
import { useClerk, useUser } from "@clerk/react";
import { MessageCircle, Settings, LayoutDashboard, ReceiptText, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export default function Layout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const { signOut } = useClerk();
  const { user } = useUser();

  const navigation = [
    { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    { name: "Conversations", href: "/conversations", icon: MessageCircle },
    { name: "Payments", href: "/payments", icon: ReceiptText },
    { name: "Settings", href: "/settings", icon: Settings },
  ];

  return (
    <div className="flex min-h-[100dvh] bg-background">
      <aside className="hidden w-[254px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex">
        <div className="flex items-center gap-3 px-6 py-7">
          <img src={`${import.meta.env.BASE_URL.replace(/\/$/, "")}/logo.svg`} alt="" className="h-10 w-10 rounded-xl" />
          <div>
            <div className="font-display text-[17px] font-extrabold leading-none tracking-tight">Zaeem’s Desk</div>
            <div className="mt-1.5 text-[10px] uppercase tracking-[.18em] text-sidebar-foreground/55">WhatsApp operations</div>
          </div>
        </div>
        <div className="mx-5 mb-5 rounded-xl border border-sidebar-border bg-white/[.035] px-3.5 py-3">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.14em] text-sidebar-foreground/55">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" /> Business Agent
          </div>
          <div className="mt-2 flex items-end justify-between">
            <span className="text-sm font-medium">Multi-Business AI</span>
            <span className="font-mono-data text-xs text-primary">READY</span>
          </div>
        </div>
        <nav className="flex-1 space-y-1 px-3">
          <div className="mb-2 px-3 pt-2 text-[10px] font-bold uppercase tracking-[.17em] text-sidebar-foreground/40">Workspace</div>
          {navigation.map((item) => {
            const isActive = location === item.href || (location.startsWith(item.href) && item.href !== "/dashboard");
            return (
              <Link key={item.name} href={item.href} className={cn(
                "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] transition-colors",
                isActive 
                  ? "bg-sidebar-accent text-sidebar-accent-foreground font-semibold" 
                  : "text-sidebar-foreground/65 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
              )}>
                <item.icon className={cn("h-[17px] w-[17px]", isActive ? "text-primary" : "opacity-70 group-hover:opacity-100")} />
                {item.name}
                {item.name === "Payments" && <span className="ml-auto rounded-full bg-primary/15 px-1.5 py-0.5 text-[9px] font-mono-data text-primary">QUEUE</span>}
              </Link>
            );
          })}
        </nav>
        <div className="px-5 pb-3">
          <div className="border-t border-sidebar-border pt-4">
            <div className="flex items-center gap-2.5 px-1">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-sidebar-accent text-[11px] font-bold text-primary">
                {(user?.firstName?.[0] || user?.primaryEmailAddress?.emailAddress?.[0] || "Z").toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-semibold">{user?.fullName || "Zaeem Jamil"}</div>
                <div className="truncate text-[10px] text-sidebar-foreground/50">{user?.primaryEmailAddress?.emailAddress || "Owner account"}</div>
              </div>
            </div>
            <button data-testid="button-sign-out" type="button" onClick={() => signOut({ redirectUrl: import.meta.env.BASE_URL.replace(/\/$/, "") || "/" })} className="mt-3 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-sidebar-foreground/55 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col overflow-auto bg-background">
        <div className="flex items-center justify-between border-b border-border/70 bg-background/90 px-4 py-3 backdrop-blur md:hidden">
          <Link href="/dashboard" className="flex items-center gap-2 font-display text-sm font-extrabold"><img src={`${import.meta.env.BASE_URL.replace(/\/$/, "")}/logo.svg`} alt="" className="h-8 w-8 rounded-lg" /> Zaeem’s Desk</Link>
          <button data-testid="button-mobile-sign-out" type="button" onClick={() => signOut({ redirectUrl: import.meta.env.BASE_URL.replace(/\/$/, "") || "/" })} aria-label="Sign out" className="rounded-lg p-2 text-muted-foreground hover:bg-muted"><LogOut className="h-4 w-4" /></button>
        </div>
        <nav aria-label="Mobile navigation" className="grid grid-cols-4 border-b border-border bg-card px-1 py-1 md:hidden">
          {navigation.map((item) => {
            const isActive = location === item.href || (location.startsWith(item.href) && item.href !== "/dashboard");
            return <Link key={item.name} href={item.href} className={cn("flex flex-col items-center gap-1 rounded-lg py-2 text-[10px] font-medium", isActive ? "text-primary" : "text-muted-foreground")}><item.icon className="h-4 w-4" />{item.name}</Link>;
          })}
        </nav>
        {children}
      </main>
    </div>
  );
}
