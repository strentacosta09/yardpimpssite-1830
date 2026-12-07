import { ChevronDown, ChevronRight, KeyRound, Lock, Plus, Unlock } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { cn } from "../../lib/utils";
import { useAdminPlayers, usePlayersCreate, usePlayersMerge, usePlayersSetPin, usePlayersUnlock, usePlayersUpdate } from "../../queries/admin";
import { Empty, ErrorBox, Field, FormError, Loading, Spin } from "../kit";
import { ConfirmButton, Note, Panel, Saved } from "./shared";

type P = {
  id: number;
  name: string;
  active: boolean;
  aliases: string[];
  hasPin: boolean;
  failedAttempts: number;
  lockedUntil: Date | string | null;
  years: number[];
};

const PIN_RE = /^\d{4}$/;
const onlyDigits = (v: string) => v.replace(/\D/g, "").slice(0, 4);

function yearsText(ys: number[]) {
  if (!ys.length) return "No seasons";
  const s = [...new Set(ys)].sort((a, b) => a - b);
  return s.length === 1 ? String(s[0]) : `${s[0]}–${String(s[s.length - 1]).slice(2)} · ${s.length} seasons`;
}

export function PlayersTab() {
  const q = useAdminPlayers();
  const [filter, setFilter] = useState("");
  const [show, setShow] = useState<"all" | "active" | "nopin" | "locked">("all");
  const [open, setOpen] = useState<number | null>(null);

  const list = useMemo(() => {
    const rows = (q.data ?? []) as P[];
    const f = filter.trim().toLowerCase();
    return rows
      .filter((p) => !f || p.name.toLowerCase().includes(f) || p.aliases.some((a) => a.toLowerCase().includes(f)))
      .filter((p) => (show === "active" ? p.active : show === "nopin" ? !p.hasPin : show === "locked" ? !!p.lockedUntil : true));
  }, [q.data, filter, show]);

  if (q.isLoading) return <Loading label="Loading players" />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const all = (q.data ?? []) as P[];
  const withPin = all.filter((p) => p.hasPin).length;
  const locked = all.filter((p) => p.lockedUntil).length;

  return (
    <div>
      <Panel title="PINs and sign-in">
        <Note>
          Players sign in on the <b className="text-ink">Sign in</b> page with their name and a 4-digit PIN. Only players on the current season's teams who have a PIN can sign in — set one
          below and tell the player. Five wrong tries locks the player out for 5 minutes; unlock them here early if needed. PINs are stored hashed, so a forgotten PIN
          is reset, not looked up.
        </Note>
        <div className="mt-4 flex flex-wrap gap-8">
          <Count n={all.length} label="Players" />
          <Count n={withPin} label="With a PIN" />
          <Count n={all.length - withPin} label="No PIN" />
          <Count n={locked} label="Locked out" warn={locked > 0} />
        </div>
      </Panel>

      <AddPlayer />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Find">
          <input aria-label="Find player" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Name or alias" className="w-56" />
        </Field>
        <Field label="Show">
          <select aria-label="Show players" value={show} onChange={(e) => setShow(e.target.value as typeof show)}>
            <option value="all">Everyone</option>
            <option value="active">Active only</option>
            <option value="nopin">No PIN yet</option>
            <option value="locked">Locked out</option>
          </select>
        </Field>
      </div>

      {!list.length ? (
        <Empty>No players match.</Empty>
      ) : (
        <div className="border-t border-rule">
          {list.map((p) => (
            <PlayerRow key={p.id} p={p} all={all} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

function Count({ n, label, warn }: { n: number; label: string; warn?: boolean }) {
  return (
    <div>
      <div className={cn("num text-[26px] leading-none", warn && "text-red")}>{n}</div>
      <div className="label mt-1.5">{label}</div>
    </div>
  );
}

function Badge({ on, children, tone }: { on: boolean; children: React.ReactNode; tone?: "red" | "live" }) {
  return (
    <span
      className={cn(
        "label inline-flex items-center gap-1.5 border px-2 py-1",
        !on && "border-rule text-faint",
        on && tone === "red" && "border-red/50 text-red",
        on && tone === "live" && "border-live/50 text-live",
        on && !tone && "border-rule text-ink",
      )}
    >
      {children}
    </span>
  );
}

function PlayerRow({ p, all, open, onToggle }: { p: P; all: P[]; open: boolean; onToggle: () => void }) {
  const unlock = usePlayersUnlock();
  return (
    <div className={cn("border-b border-rule", open && "bg-panel/40")}>
      <div className="flex min-h-[56px] flex-wrap items-center gap-x-5 gap-y-2 px-2 py-2">
        <button type="button" onClick={onToggle} className="flex min-h-[44px] min-w-[200px] flex-1 items-center gap-2 text-left">
          {open ? <ChevronDown className="size-4 text-dim" /> : <ChevronRight className="size-4 text-dim" />}
          <span className={cn("name text-[17px]", !p.active && "text-dim")}>{p.name}</span>
          {!p.active && <span className="label text-faint">Inactive</span>}
        </button>
        <span className="num w-44 text-[13px] text-dim">{yearsText(p.years)}</span>
        <Badge on={p.hasPin} tone="live">
          <KeyRound className="size-3" /> {p.hasPin ? "PIN set" : "No PIN"}
        </Badge>
        {p.lockedUntil ? (
          <span className="flex items-center gap-2">
            <Badge on tone="red">
              <Lock className="size-3" /> Locked
            </Badge>
            <button type="button" className="btn btn-sm" disabled={unlock.isPending} onClick={() => unlock.mutate({ id: p.id })}>
              <Spin on={unlock.isPending} /> <Unlock className="size-3.5" /> Unlock
            </button>
          </span>
        ) : p.failedAttempts > 0 ? (
          <span className="label text-faint">{p.failedAttempts} wrong tries</span>
        ) : null}
      </div>
      {open && (
        <div className="grid gap-6 px-2 pb-6 pt-2 lg:grid-cols-2">
          <PinForm p={p} />
          <DetailsForm p={p} />
          <MergeForm p={p} all={all} />
        </div>
      )}
    </div>
  );
}

function PinForm({ p }: { p: P }) {
  const set = usePlayersSetPin();
  const [pin, setPin] = useState("");
  const [done, setDone] = useState<"set" | "cleared" | null>(null);
  const ok = PIN_RE.test(pin);
  return (
    <div className="border border-rule p-4">
      <div className="label mb-3 text-ink">{p.hasPin ? "Reset PIN" : "Set PIN"}</div>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ok) return;
          set.mutate(
            { id: p.id, pin },
            {
              onSuccess: () => {
                setPin("");
                setDone("set");
              },
            },
          );
        }}
      >
        <Field label="New 4-digit PIN">
          <input
            aria-label={`New PIN for ${p.name}`}
            className="num w-32 tracking-[0.4em]"
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => {
              setDone(null);
              setPin(onlyDigits(e.target.value));
            }}
            placeholder="0000"
          />
        </Field>
        <button type="submit" className="btn btn-solid" disabled={!ok || set.isPending}>
          <Spin on={set.isPending} /> {p.hasPin ? "Reset PIN" : "Set PIN"}
        </button>
        {p.hasPin && (
          <ConfirmButton
            message={`Clear ${p.name}'s PIN? They won't be able to sign in.`}
            yes="Clear PIN"
            danger
            pending={set.isPending}
            onConfirm={() => set.mutate({ id: p.id, pin: null }, { onSuccess: () => setDone("cleared") })}
          >
            Clear PIN
          </ConfirmButton>
        )}
      </form>
      <div className="mt-3 min-h-5 text-[14px]">
        {done === "set" && <span className="text-live">PIN saved. Tell {p.name} the new PIN — it can't be shown again.</span>}
        {done === "cleared" && <span className="text-dim">PIN cleared.</span>}
        <FormError error={set.error} />
      </div>
    </div>
  );
}

function DetailsForm({ p }: { p: P }) {
  const upd = usePlayersUpdate();
  const [name, setName] = useState(p.name);
  const [aliases, setAliases] = useState(p.aliases.join(", "));
  const [active, setActive] = useState(p.active);
  const parsed = aliases
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);
  const dirty = name.trim() !== p.name || active !== p.active || parsed.join("|") !== p.aliases.join("|");
  return (
    <form
      className="border border-rule p-4"
      onSubmit={(e) => {
        e.preventDefault();
        upd.mutate({ id: p.id, name: name.trim(), active, aliases: parsed });
      }}
    >
      <div className="label mb-3 text-ink">Details</div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Name">
          <input aria-label="Player name" value={name} onChange={(e) => setName(e.target.value)} className="w-48" />
        </Field>
        <Field label="Aliases (comma separated)" className="min-w-[220px] flex-1">
          <input aria-label="Aliases" value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="Names used on old sheets" />
        </Field>
      </div>
      <label className="mt-4 flex min-h-[44px] items-center gap-3 text-[14px]">
        <input type="checkbox" className="size-4" checked={active} onChange={(e) => setActive(e.target.checked)} />
        Active player (shows up when building teams)
      </label>
      <div className="mt-3 flex items-center gap-3">
        <button type="submit" className="btn btn-solid" disabled={!dirty || !name.trim() || upd.isPending}>
          <Spin on={upd.isPending} /> Save
        </button>
        <Saved on={upd.isSuccess && !dirty} />
        <Link href={`/history/players/${p.id}`} className="label text-dim underline-offset-4 hover:underline">
          Player page
        </Link>
      </div>
      <FormError error={upd.error} />
    </form>
  );
}

function MergeForm({ p, all }: { p: P; all: P[] }) {
  const merge = usePlayersMerge();
  const [into, setInto] = useState("");
  const target = all.find((x) => String(x.id) === into);
  return (
    <div className="border border-rule p-4 lg:col-span-2">
      <div className="label mb-2 text-ink">Merge duplicate</div>
      <Note className="mb-3">
        If {p.name} is the same person as another record, merge this record into the other. Rounds, teams and history move across and this record is
        removed.
      </Note>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Merge into">
          <select aria-label="Merge into player" value={into} onChange={(e) => setInto(e.target.value)} className="w-56">
            <option value="">Choose a player</option>
            {all
              .filter((x) => x.id !== p.id)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
          </select>
        </Field>
        <ConfirmButton
          message={`Merge ${p.name} into ${target?.name ?? "?"}? This can't be undone.`}
          yes="Merge"
          danger
          disabled={!target}
          pending={merge.isPending}
          onConfirm={() => target && merge.mutate({ fromId: p.id, intoId: target.id })}
        >
          <Spin on={merge.isPending} /> Merge
        </ConfirmButton>
      </div>
      <FormError error={merge.error} />
    </div>
  );
}

function AddPlayer() {
  const create = usePlayersCreate();
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [added, setAdded] = useState<string | null>(null);
  const pinOk = pin === "" || PIN_RE.test(pin);
  return (
    <Panel title="Add a player">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || !pinOk) return;
          create.mutate(
            { name: name.trim(), pin: pin || null },
            {
              onSuccess: () => {
                setAdded(name.trim());
                setName("");
                setPin("");
              },
            },
          );
        }}
      >
        <Field label="Name">
          <input aria-label="New player name" value={name} onChange={(e) => setName(e.target.value)} className="w-56" />
        </Field>
        <Field label="PIN (optional)">
          <input
            aria-label="New player PIN"
            className="num w-32 tracking-[0.4em]"
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => setPin(onlyDigits(e.target.value))}
            placeholder="0000"
          />
        </Field>
        <button type="submit" className="btn btn-solid" disabled={!name.trim() || !pinOk || create.isPending}>
          <Spin on={create.isPending} /> <Plus className="size-4" /> Add player
        </button>
        {added && !create.isPending && <span className="text-[14px] text-live">Added {added}.</span>}
      </form>
      <FormError error={create.error} />
    </Panel>
  );
}
