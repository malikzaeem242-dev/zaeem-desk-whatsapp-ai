import { Switch, Route, Redirect, useLocation, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { ClerkProvider, SignIn, SignUp, useClerk, useUser } from "@clerk/react";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { shadcn } from "@clerk/themes";
import { useEffect, useRef, type ReactNode } from "react";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/dashboard";
import Conversations from "@/pages/conversations";
import ConversationDetail from "@/pages/conversation-detail";
import Settings from "@/pages/settings";
import Payments from "@/pages/payments";
import OwnerLanding from "@/pages/owner-landing";
import OwnerAccessDenied from "@/pages/owner-access-denied";
import Layout from "@/components/layout";
import { getGetCurrentOwnerQueryKey, useGetCurrentOwner } from "@workspace/api-client-react";

const queryClient = new QueryClient();
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

if (!clerkPubKey) {
  throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY in .env file");
}

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "#286b48",
    colorForeground: "#20382c",
    colorMutedForeground: "#66786d",
    colorDanger: "#b4463f",
    colorBackground: "#fbfaf5",
    colorInput: "#fbfaf5",
    colorInputForeground: "#20382c",
    colorNeutral: "#d4ddd5",
    fontFamily: "DM Sans, sans-serif",
    borderRadius: "0.7rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-[#fbfaf5] rounded-2xl w-[440px] max-w-full overflow-hidden border border-[#dbe3da] shadow-[0_24px_70px_-38px_rgba(31,65,48,.35)]",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "font-bold tracking-tight text-[#20382c]",
    headerSubtitle: "text-[#66786d]",
    socialButtonsBlockButtonText: "font-semibold text-[#20382c]",
    formFieldLabel: "font-semibold text-[#31483a]",
    footerActionLink: "font-semibold text-[#286b48]",
    footerActionText: "text-[#66786d]",
    dividerText: "text-[#66786d]",
    identityPreviewEditButton: "text-[#286b48]",
    formFieldSuccessText: "text-[#286b48]",
    alertText: "text-[#873a35]",
    logoBox: "rounded-xl overflow-hidden",
    logoImage: "rounded-xl",
    socialButtonsBlockButton: "border-[#d4ddd5] bg-[#fbfaf5] hover:bg-[#f0f2eb]",
    formButtonPrimary: "font-bold bg-[#286b48] hover:bg-[#215a3c] text-white",
    formFieldInput: "border-[#d4ddd5] bg-[#fbfaf5] text-[#20382c]",
    footerAction: "border-t border-[#e4e9e2]",
    dividerLine: "bg-[#dce3da]",
    alert: "border-[#e5c4bd] bg-[#fbefec]",
    otpCodeFieldInput: "border-[#d4ddd5] text-[#20382c]",
    formFieldRow: "gap-1.5",
    main: "gap-5",
  },
};

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const cache = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) cache.clear();
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, cache]);
  return null;
}

function HomeRoute() {
  const { isLoaded, isSignedIn } = useUser();
  if (isLoaded && isSignedIn) return <Redirect to="/dashboard" />;
  return <OwnerLanding />;
}

function OwnerGate({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn } = useUser();
  const ownerQuery = useGetCurrentOwner({
    query: {
      enabled: isLoaded && Boolean(isSignedIn),
      queryKey: getGetCurrentOwnerQueryKey(),
      retry: false,
    },
  });
  if (!isLoaded) return <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6"><div className="w-full max-w-sm space-y-3"><div className="h-5 w-36 animate-pulse rounded bg-muted" /><div className="h-3 w-full animate-pulse rounded bg-muted" /><div className="h-3 w-4/5 animate-pulse rounded bg-muted" /></div></div>;
  if (!isSignedIn) {
    const requestedPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    return <Redirect to={`/sign-in?redirect_url=${encodeURIComponent(requestedPath)}`} />;
  }
  if (ownerQuery.isLoading) return <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6"><div className="w-full max-w-sm space-y-3"><div className="h-5 w-36 animate-pulse rounded bg-muted" /><div className="h-3 w-full animate-pulse rounded bg-muted" /><div className="h-3 w-4/5 animate-pulse rounded bg-muted" /></div></div>;
  if (ownerQuery.isError && isForbidden(ownerQuery.error)) return <OwnerAccessDenied />;
  if (ownerQuery.isError || !ownerQuery.data) return <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6"><div className="max-w-md rounded-2xl border border-border bg-card p-7 text-center"><div className="font-display text-xl font-bold">Owner access could not be checked</div><p className="mt-2 text-sm leading-6 text-muted-foreground">The owner service did not respond as expected. Please try again before continuing.</p><button type="button" onClick={() => void ownerQuery.refetch()} className="mt-5 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground">Retry check</button></div></div>;
  return <Layout>{children}</Layout>;
}

function isForbidden(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { status?: unknown; statusCode?: unknown; response?: { status?: unknown }; cause?: unknown };
  return candidate.status === 403 || candidate.statusCode === 403 || candidate.response?.status === 403 || isForbidden(candidate.cause);
}

function DashboardRoute() { return <OwnerGate><Dashboard /></OwnerGate>; }
function ConversationsRoute() { return <OwnerGate><Conversations /></OwnerGate>; }
function ConversationDetailRoute() { return <OwnerGate><ConversationDetail /></OwnerGate>; }
function SettingsRoute() { return <OwnerGate><Settings /></OwnerGate>; }
function PaymentsRoute() { return <OwnerGate><Payments /></OwnerGate>; }

function SignInPage() {
  const requestedPath = new URLSearchParams(window.location.search).get("redirect_url");
  const fallbackPath = `${basePath}/dashboard` || "/dashboard";
  const redirectPath = requestedPath &&
    requestedPath.startsWith("/") &&
    !requestedPath.startsWith("//") &&
    (!basePath || requestedPath === basePath || requestedPath.startsWith(`${basePath}/`))
      ? requestedPath
      : fallbackPath;
  return <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4 py-10"><div className="w-full"><SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} forceRedirectUrl={redirectPath} /></div></div>;
}

function SignUpPage() {
  return <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4 py-10"><div className="w-full"><SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} /></div></div>;
}

function Router() {
  const [, setLocation] = useLocation();
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: { start: { title: "Welcome back, Zaeem", subtitle: "Sign in to your private WhatsApp console" } },
        signUp: { start: { title: "Request owner access", subtitle: "Create an account for the owner workspace" } },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <ClerkQueryClientCacheInvalidator />
      <Switch>
        <Route path="/" component={HomeRoute} />
        <Route path="/sign-in/*?" component={SignInPage} />
        <Route path="/sign-up/*?" component={SignUpPage} />
        <Route path="/owner-access-denied" component={OwnerAccessDenied} />
        <Route path="/dashboard" component={DashboardRoute} />
        <Route path="/commands">{() => <Redirect to="/dashboard" />}</Route>
        <Route path="/conversations" component={ConversationsRoute} />
        <Route path="/conversations/:id" component={ConversationDetailRoute} />
        <Route path="/settings" component={SettingsRoute} />
        <Route path="/payments" component={PaymentsRoute} />
        <Route component={NotFound} />
      </Switch>
    </ClerkProvider>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={basePath}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
