import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Loader2 } from "lucide-react";
import { useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { brand } from "@/brand";
import { ME_QUERY_KEY, useMeQuery } from "@/components/auth";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { TEMPLATES } from "@/templates/catalog";

export function LoginPage() {
  const me = useMeQuery();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));

  if (me.isPending) {
    return (
      <div className="flex min-h-svh items-center justify-center">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    );
  }
  if (me.data) return <Navigate to={next} replace />;

  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="flex flex-col p-6 sm:p-10">
        <div className="flex items-center justify-between">
          <BrandLogo />
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-center justify-center py-10">
          <LoginForm next={next} />
        </div>
        <p className="text-center text-xs text-muted-foreground">
          A demo app for{" "}
          <a
            className="underline underline-offset-4 hover:text-foreground"
            href="https://prismatic.io/docs/gallery/"
            target="_blank"
            rel="noreferrer"
          >
            Prismatic's integration templates
          </a>
          .
        </p>
      </div>
      <Showcase />
    </div>
  );
}

function LoginForm({ next }: { next: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const me = await api.auth.login(email.trim(), password);
      queryClient.setQueryData(ME_QUERY_KEY, me);
      navigate(next, { replace: true });
    } catch (thrown) {
      setError((thrown as Error).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Log in to {brand.name}
        </h1>
        <p className="text-sm text-muted-foreground">
          New email addresses get their own workspace, with sample contacts and
          issues.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
          autoFocus
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          This is a demo: any password works.
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : null}
        Log in
        {busy ? null : <ArrowRight data-icon="inline-end" />}
      </Button>
    </form>
  );
}

/** The brand panel beside the form, listing what the demo shows. */
function Showcase() {
  return (
    <div className="relative hidden overflow-hidden bg-primary text-primary-foreground lg:flex lg:flex-col lg:justify-center lg:p-14">
      <div
        aria-hidden
        className="absolute -top-32 -right-32 size-96 rounded-full bg-white/10 blur-3xl"
      />
      <div
        aria-hidden
        className="absolute -bottom-40 -left-20 size-96 rounded-full bg-black/10 blur-3xl"
      />
      <div className="relative max-w-md">
        <p className="text-sm font-medium opacity-80">{brand.tagline}</p>
        <h2 className="mt-2 text-3xl font-semibold tracking-tight">
          Integrations your customers set up themselves
        </h2>
        <ul className="mt-8 grid gap-3">
          {TEMPLATES.map((entry) => (
            <li key={entry.id} className="flex items-start gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/15">
                <entry.icon className="size-4" />
              </span>
              <span>
                <span className="block text-sm font-medium">{entry.title}</span>
                <span className="block text-sm opacity-80">
                  {entry.summary}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Only follow `next` to a path in this app. */
function safeNext(next: string | null): string {
  return next?.startsWith("/") && !next.startsWith("//") ? next : "/";
}
