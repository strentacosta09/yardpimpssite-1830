import { ArrowLeft, KeyRound, LogOut } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { ErrorBox, Field, FormError, Loading, Page, PageHead, Reveal, Spin, Tabs } from "../components/kit";
import { cn } from "../lib/utils";
import { useAdminLogin, useChangePin, useLogin, useLoginPlayers, useLogout, useMe } from "../queries/auth";

export default function LoginPage() {
  const me = useMe();
  if (me.isLoading)
    return (
      <Page>
        <Loading />
      </Page>
    );
  const v = me.data;
  if (v?.kind === "player" || v?.kind === "admin") return <Account />;
  return <SignIn />;
}

function useNext() {
  const search = useSearch();
  const next = new URLSearchParams(search).get("next");
  return next?.startsWith("/") ? next : "/";
}

function SignIn() {
  const [tab, setTab] = useState<"player" | "admin">("player");
  return (
    <Page className="max-w-[640px]">
      <PageHead kicker="Members" title="Sign in" sub="Players use their 4-digit PIN. The commissioner uses the league password." />
      <Reveal i={1}>
        <Tabs
          tabs={[
            { id: "player", label: "Player" },
            { id: "admin", label: "Commissioner" },
          ]}
          value={tab}
          onChange={setTab}
        />
      </Reveal>
      <Reveal i={2}>{tab === "player" ? <PlayerLogin /> : <AdminLogin />}</Reveal>
    </Page>
  );
}

function PlayerLogin() {
  const players = useLoginPlayers();
  const login = useLogin();
  const [, nav] = useLocation();
  const next = useNext();
  const [pick, setPick] = useState<{ id: number; name: string; hasPin: boolean } | null>(null);
  const [pin, setPin] = useState("");

  if (players.isLoading) return <Loading label="Loading players" />;
  if (players.error) return <ErrorBox error={players.error} retry={() => players.refetch()} />;

  if (!pick)
    return (
      <div>
        <div className="label mb-4">Who are you?</div>
        <div className="grid grid-cols-2 gap-px border border-rule bg-rule">
          {players.data?.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setPick(p);
                setPin("");
                login.reset();
              }}
              className="name flex min-h-[60px] items-center justify-between bg-bg px-4 text-left text-[19px] transition-colors hover:bg-panel"
            >
              {p.name}
              {!p.hasPin && <span className="label text-[9px] text-faint">No PIN</span>}
            </button>
          ))}
        </div>
        {players.data?.length === 0 && <p className="mt-4 text-[15px] text-dim">No players are on this season's teams yet.</p>}
        <p className="mt-4 text-[13px] text-faint">Only this season's players can sign in. Not listed? Ask the commissioner to add you to a team.</p>
      </div>
    );

  const submit = () => {
    if (pin.length < 4) return;
    login.mutate({ playerId: pick.id, pin }, { onSuccess: () => nav(next) });
  };

  return (
    <div>
      <button type="button" className="label mb-6 inline-flex min-h-[44px] items-center gap-2 hover:text-ink" onClick={() => setPick(null)}>
        <ArrowLeft className="size-3.5" /> Not {pick.name}?
      </button>
      <div className="name mb-6 text-4xl">{pick.name}</div>
      {!pick.hasPin ? (
        <div className="border border-rule px-5 py-5 text-[15px] text-dim">
          You don't have a PIN yet. Ask the commissioner to set one for you.
        </div>
      ) : (
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label="PIN">
            <input
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              className="num h-16 w-48 text-center text-3xl font-bold tracking-[0.5em]"
              aria-label="4-digit PIN"
            />
          </Field>
          <FormError error={login.error} />
          <div>
            <button type="submit" className="btn btn-solid min-w-40" disabled={pin.length < 4 || login.isPending}>
              <Spin on={login.isPending} /> Sign in
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function AdminLogin() {
  const login = useAdminLogin();
  const [, nav] = useLocation();
  const next = useNext();
  const [pw, setPw] = useState("");
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (pw) login.mutate({ password: pw }, { onSuccess: () => nav(next === "/" ? "/admin" : next) });
      }}
    >
      <Field label="League password">
        <input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} className="max-w-sm" />
      </Field>
      <FormError error={login.error} />
      <div>
        <button type="submit" className="btn btn-solid min-w-40" disabled={!pw || login.isPending}>
          <Spin on={login.isPending} /> Sign in
        </button>
      </div>
    </form>
  );
}

function Account() {
  const me = useMe();
  const logout = useLogout();
  const v = me.data!;
  return (
    <Page className="max-w-[640px]">
      <PageHead kicker="Signed in" title={v.kind === "player" ? v.name : "Commissioner"} />
      <Reveal i={1} className="flex flex-wrap gap-3">
        {v.kind === "player" ? (
          <Link href="/play" className="btn btn-solid">
            Tonight's match
          </Link>
        ) : (
          <Link href="/admin" className="btn btn-solid">
            Admin
          </Link>
        )}
        <button type="button" className="btn" onClick={() => logout.mutate()} disabled={logout.isPending}>
          {logout.isPending ? <Spin on /> : <LogOut className="size-3.5" />} Sign out
        </button>
      </Reveal>
      {v.kind === "player" && (
        <Reveal i={2} className="mt-12">
          <ChangePin />
        </Reveal>
      )}
    </Page>
  );
}

function ChangePin() {
  const change = useChangePin();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const mismatch = again.length === 4 && next !== again;
  const digits = (s: string) => s.replace(/\D/g, "").slice(0, 4);
  const ok = cur.length >= 4 && next.length === 4 && next === again;
  return (
    <form
      className="hair flex flex-col gap-5 pt-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        change.mutate(
          { currentPin: cur, newPin: next },
          {
            onSuccess: () => {
              setCur("");
              setNext("");
              setAgain("");
            },
          },
        );
      }}
    >
      <div className="label flex items-center gap-2">
        <KeyRound className="size-3.5" /> Change my PIN
      </div>
      <div className="grid grid-cols-3 gap-3">
        {(
          [
            ["Current", cur, setCur],
            ["New", next, setNext],
            ["New again", again, setAgain],
          ] as const
        ).map(([l, val, set]) => (
          <Field key={l} label={l}>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={val}
              onChange={(e) => {
                change.reset();
                set(digits(e.target.value));
              }}
              className={cn("num text-center text-xl tracking-[0.4em]", l === "New again" && mismatch && "border-red")}
            />
          </Field>
        ))}
      </div>
      {mismatch && <div className="text-[14px] text-red">The new PINs don't match.</div>}
      <FormError error={change.error} />
      {change.isSuccess && <div className="text-[14px] text-live">PIN changed.</div>}
      <div>
        <button type="submit" className="btn" disabled={!ok || change.isPending}>
          <Spin on={change.isPending} /> Save new PIN
        </button>
      </div>
    </form>
  );
}
