import { CalendarPlus, Copy, Plus, Save, Trash2, Trophy } from "lucide-react";
import { useEffect, useState } from "react";
import { fmtHcp } from "../../lib/format";
import type { AdminSeasonDetail } from "../../lib/types";
import {
  useAdminPlayers,
  useAdminSeason,
  useCourses,
  useSeasonAddTeam,
  useSeasonCopyTeams,
  useSeasonCreate,
  useSeasonCreateRecordYear,
  useSeasonDeleteTeam,
  useSeasonGenerateSchedule,
  useSeasonRemove,
  useSeasonSetHonours,
  useSeasonSetTeam,
  useSeasonSnapshot,
  useSeasonUpdate,
} from "../../queries/admin";
import { Empty, ErrorBox, Field, FormError, Loading, Spin } from "../kit";
import { ConfirmButton, Note, numOrNull, Panel, Saved } from "./shared";

type SeasonRow = {
  id: number;
  year: number;
  status: string;
  detail: string;
  course: string | null;
};

export function SeasonSetup({ seasonId, seasons, onCreated }: { seasonId: number | null; seasons: SeasonRow[]; onCreated: (id: number) => void }) {
  const [creating, setCreating] = useState(false);
  const d = useAdminSeason(seasonId);
  const showCreate = creating || seasons.length === 0;
  return (
    <div>
      <div className="mb-6 flex justify-end">
        {!showCreate && (
          <button type="button" className="btn btn-sm" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" /> New season
          </button>
        )}
      </div>
      {showCreate && (
        <CreateSeason
          nextYear={(seasons[0]?.year ?? 2026) + 1}
          onCancel={seasons.length ? () => setCreating(false) : undefined}
          onCreated={(id) => {
            setCreating(false);
            onCreated(id);
          }}
        />
      )}
      {seasonId && d.isLoading && <Loading label="Loading season" />}
      {d.error && <ErrorBox error={d.error} retry={() => d.refetch()} />}
      {d.data && (
        <>
          <Settings key={`${d.data.season.id}`} d={d.data} />
          <Honours key={`h${d.data.season.id}`} d={d.data} />
          <Teams d={d.data} seasons={seasons} />
          {d.data.season.detail === "full" && <Schedule d={d.data} />}
          <Danger d={d.data} />
        </>
      )}
    </div>
  );
}

function CreateSeason({ nextYear, onCancel, onCreated }: { nextYear: number; onCancel?: () => void; onCreated: (id: number) => void }) {
  const courses = useCourses();
  const create = useSeasonCreate();
  const record = useSeasonCreateRecordYear();
  const [past, setPast] = useState(false);
  const [f, setF] = useState({
    year: String(nextYear),
    courseId: "",
    warmupWeeks: "0",
    regularWeeks: "12",
    multiplier: "113",
    skinsPerHole: "1",
    lowManBuyIn: "10",
    notes: "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const pending = create.isPending || record.isPending;
  const submit = () =>
    past
      ? record.mutate({ year: Number(f.year), notes: f.notes.trim() || null }, { onSuccess: (r) => onCreated(r.seasonId) })
      : create.mutate(
          {
            year: Number(f.year),
            courseId: f.courseId ? Number(f.courseId) : null,
            warmupWeeks: Number(f.warmupWeeks),
            regularWeeks: Number(f.regularWeeks),
            multiplier: Number(f.multiplier),
            skinsPerHole: Number(f.skinsPerHole),
            lowManBuyIn: Number(f.lowManBuyIn),
            notes: f.notes.trim() || null,
          },
          { onSuccess: (r) => onCreated(r.id) },
        );
  return (
    <Panel
      title="New season"
      right={
        onCancel && (
          <button type="button" className="btn btn-sm" onClick={onCancel}>
            Cancel
          </button>
        )
      }
    >
      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Season kind">
        <button type="button" className={past ? "btn btn-sm" : "btn btn-sm btn-solid"} aria-pressed={!past} onClick={() => setPast(false)}>
          Season to play
        </button>
        <button type="button" className={past ? "btn btn-sm btn-solid" : "btn btn-sm"} aria-pressed={past} onClick={() => setPast(true)}>
          Past year (record only)
        </button>
      </div>
      <form
        className="grid gap-4 sm:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Year">
          <input className="num" inputMode="numeric" value={f.year} onChange={set("year")} />
        </Field>
        {!past && (
          <>
            <Field label="Course" className="sm:col-span-3">
              <select value={f.courseId} onChange={set("courseId")} disabled={courses.isLoading}>
                <option value="">{courses.isLoading ? "Loading…" : "No course yet"}</option>
                {courses.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Warm-up weeks">
              <select className="num" value={f.warmupWeeks} onChange={set("warmupWeeks")}>
                {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </Field>
            <Field label="Regular weeks">
              <input className="num" inputMode="numeric" value={f.regularWeeks} onChange={set("regularWeeks")} />
            </Field>
            <Field label="Multiplier">
              <input className="num" inputMode="decimal" value={f.multiplier} onChange={set("multiplier")} />
            </Field>
            <div />
            <Field label="Skins $ / hole">
              <input className="num" inputMode="decimal" value={f.skinsPerHole} onChange={set("skinsPerHole")} />
            </Field>
            <Field label="Low Team buy-in $ (per player)">
              <input className="num" inputMode="decimal" value={f.lowManBuyIn} onChange={set("lowManBuyIn")} />
            </Field>
          </>
        )}
        <Field label="Notes" className="sm:col-span-4">
          <textarea rows={2} value={f.notes} onChange={set("notes")} />
        </Field>
        <div className="flex items-center gap-4 sm:col-span-4">
          <button type="submit" className="btn btn-solid" disabled={pending}>
            <Spin on={pending} /> {past ? "Add past year" : "Create season"}
          </button>
          <FormError error={past ? record.error : create.error} />
        </div>
      </form>
      <Note className="mt-4">
        {past
          ? "A past year goes straight into History with just its notes — set the champion and runner-up on the next screen. Importing that year's sheet later fills in the rest and keeps the honours."
          : "New seasons start in setup — nobody sees them on the public pages until you set the status to active."}
      </Note>
    </Panel>
  );
}

function Settings({ d }: { d: AdminSeasonDetail }) {
  const s = d.season;
  const courses = useCourses();
  const update = useSeasonUpdate();
  const init = {
    name: s.name,
    courseId: s.courseId ? String(s.courseId) : "",
    warmupWeeks: String(s.warmupWeeks),
    regularWeeks: String(s.regularWeeks),
    multiplier: String(s.multiplier),
    skinsPerHole: String(s.skinsPerHole),
    lowManBuyIn: String(s.lowManBuyIn),
    notes: s.notes ?? "",
    status: s.status as "setup" | "active" | "playoffs" | "complete",
  };
  const [f, setF] = useState(init);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const dirty = JSON.stringify(f) !== JSON.stringify(init);
  const save = () =>
    update.mutate({
      id: s.id,
      patch: {
        name: f.name.trim() || s.name,
        courseId: f.courseId ? Number(f.courseId) : null,
        warmupWeeks: Number(f.warmupWeeks),
        regularWeeks: Number(f.regularWeeks),
        multiplier: Number(f.multiplier),
        skinsPerHole: Number(f.skinsPerHole),
        lowManBuyIn: Number(f.lowManBuyIn),
        notes: f.notes.trim() || null,
        status: f.status,
      },
    });
  const summary = s.detail === "summary";
  return (
    <Panel title={`${s.year} settings`} right={<span className="label">{summary ? "Summary year" : `${d.weeks.length} weeks scheduled`}</span>}>
      <form
        className="grid gap-4 sm:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Name" className="sm:col-span-2">
          <input value={f.name} onChange={set("name")} />
        </Field>
        <Field label="Status" className="sm:col-span-2">
          <select value={f.status} onChange={set("status")}>
            <option value="setup">Setup (hidden draft)</option>
            <option value="active">Active (regular season)</option>
            <option value="playoffs">Playoffs</option>
            <option value="complete">Complete</option>
          </select>
        </Field>
        <Field label="Course" className="sm:col-span-2">
          <select value={f.courseId} onChange={set("courseId")}>
            <option value="">No course</option>
            {courses.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        {!summary && (
          <>
            <Field label="Warm-ups">
              <select className="num" value={f.warmupWeeks} onChange={set("warmupWeeks")}>
                {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </Field>
            <Field label="Regular weeks">
              <input className="num" inputMode="numeric" value={f.regularWeeks} onChange={set("regularWeeks")} />
            </Field>
            <Field label="Multiplier">
              <input className="num" inputMode="decimal" value={f.multiplier} onChange={set("multiplier")} />
            </Field>
            <Field label="Skins $ / hole">
              <input className="num" inputMode="decimal" value={f.skinsPerHole} onChange={set("skinsPerHole")} />
            </Field>
            <Field label="Low Team $">
              <input className="num" inputMode="decimal" value={f.lowManBuyIn} onChange={set("lowManBuyIn")} />
            </Field>
          </>
        )}
        <Field label="Notes" className="sm:col-span-4">
          <textarea rows={2} value={f.notes} onChange={set("notes")} />
        </Field>
        <div className="flex flex-wrap items-center gap-4 sm:col-span-4">
          <button type="submit" className="btn btn-solid" disabled={!dirty || update.isPending}>
            <Spin on={update.isPending} /> <Save className="size-3.5" /> Save settings
          </button>
          <Saved on={update.isSuccess && !dirty} />
          <FormError error={update.error} />
        </div>
      </form>
      {!summary && (
        <Note className="mt-4">
          Warm-up and week counts take effect when you regenerate the schedule. Setting the status to complete stores the final handicaps and standings for
          history and next year's previous season handicaps.
        </Note>
      )}
    </Panel>
  );
}

type PickState = { v: string; a: string; b: string };
const pickInit = (teamId: number | null): PickState => ({
  v: teamId ? `t:${teamId}` : "",
  a: "",
  b: "",
});
const toPick = (p: PickState) => (p.v === "" ? null : p.v === "pair" ? { playerIds: [Number(p.a), Number(p.b)] } : { teamId: Number(p.v.slice(2)) });

function Honours({ d }: { d: AdminSeasonDetail }) {
  const s = d.season;
  const summary = s.detail === "summary";
  const save = useSeasonSetHonours();
  const players = useAdminPlayers();
  const [champ, setChamp] = useState(pickInit(s.championTeamId));
  const [ru, setRu] = useState(pickInit(s.runnerUpTeamId));
  // After a save the server may have created a team for a new pairing — follow the stored ids.
  useEffect(() => {
    setChamp(pickInit(s.championTeamId));
    setRu(pickInit(s.runnerUpTeamId));
  }, [s.championTeamId, s.runnerUpTeamId]);
  const init = JSON.stringify([pickInit(s.championTeamId), pickInit(s.runnerUpTeamId)]);
  const dirty = JSON.stringify([champ, ru]) !== init;
  const incomplete = [champ, ru].some((p) => p.v === "pair" && (!p.a || !p.b || p.a === p.b));
  const pickUi = (label: string, p: PickState, set: (p: PickState) => void) => (
    <div className="grid gap-2">
      <Field label={label}>
        <select value={p.v} onChange={(e) => set({ ...p, v: e.target.value })}>
          <option value="">None on record</option>
          {d.teams.map((t) => (
            <option key={t.id} value={`t:${t.id}`}>
              {t.label}
            </option>
          ))}
          {summary && <option value="pair">Another pairing…</option>}
        </select>
      </Field>
      {p.v === "pair" && (
        <div className="grid grid-cols-2 gap-2">
          {(["a", "b"] as const).map((k, i) => (
            <Field key={k} label={`Player ${i + 1}`}>
              <select value={p[k]} onChange={(e) => set({ ...p, [k]: e.target.value })} disabled={players.isLoading}>
                <option value="">{players.isLoading ? "Loading…" : "—"}</option>
                {players.data?.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.name}
                  </option>
                ))}
              </select>
            </Field>
          ))}
        </div>
      )}
    </div>
  );
  return (
    <Panel
      title={
        <span className="inline-flex items-center gap-2">
          <Trophy className="size-3.5" /> {s.year} honours
        </span>
      }
    >
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({
            seasonId: s.id,
            champion: toPick(champ),
            runnerUp: toPick(ru),
          });
        }}
      >
        {pickUi("Champion", champ, setChamp)}
        {pickUi("Runner-up", ru, setRu)}
        <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
          <button type="submit" className="btn btn-solid" disabled={!dirty || incomplete || save.isPending}>
            <Spin on={save.isPending} /> <Save className="size-3.5" /> Save honours
          </button>
          <Saved on={save.isSuccess && !dirty} />
          <FormError error={save.error} />
        </div>
      </form>
      <Note className="mt-4">
        {summary
          ? "Pick one of this year's teams, or another pairing if the roster isn't entered. It shows on History and both players' career pages."
          : "Tallying the playoff final sets these automatically — only change them here to correct the record."}
      </Note>
    </Panel>
  );
}

function Teams({ d, seasons }: { d: AdminSeasonDetail; seasons: SeasonRow[] }) {
  const copy = useSeasonCopyTeams();
  const add = useSeasonAddTeam();
  const players = useAdminPlayers();
  const sources = seasons.filter((x) => x.id !== d.season.id && x.detail === "full");
  const [from, setFrom] = useState<string>(String(sources.find((x) => x.year < d.season.year)?.id ?? sources[0]?.id ?? ""));
  const locked = d.weeks.length > 0;
  const summary = d.season.detail === "summary";
  if (summary)
    return (
      <Panel title={`Teams · ${d.teams.length}`}>
        <div className="mb-6 flex flex-wrap items-end gap-3">
          <button type="button" className="btn" disabled={add.isPending} onClick={() => add.mutate({ seasonId: d.season.id })}>
            <Spin on={add.isPending} /> <Plus className="size-3.5" /> Add team
          </button>
        </div>
        <FormError error={add.error} />
        <Note className="mb-4">
          A summary year's teams are for the record only: they show on History and each player's career page. No handicaps are needed.
        </Note>
        {d.teams.length === 0 && <Empty>No roster entered — only the honours teams.</Empty>}
        {players.isLoading && <Loading label="Loading players" />}
        <div className="space-y-3">
          {players.data &&
            d.teams.map((t) => (
              <TeamRow key={`${t.id}:${t.players.map((p) => p.playerId).join(",")}:${t.name}`} t={t} players={players.data} locked={false} record />
            ))}
        </div>
      </Panel>
    );
  return (
    <Panel title={`Teams · ${d.teams.length}`}>
      {locked && (
        <Note className="mb-4">
          The schedule exists, so teams can't be copied, added or removed (delete and recreate the season while it's in setup if you need to). Players and
          previous season handicaps can still change until a team has played.
        </Note>
      )}
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <Field label="Copy teams from">
          <select className="num" value={from} onChange={(e) => setFrom(e.target.value)}>
            {sources.map((x) => (
              <option key={x.id} value={x.id}>
                {x.year}
              </option>
            ))}
          </select>
        </Field>
        <ConfirmButton
          ask={d.teams.length > 0}
          message="Replace this season's teams with the copied ones?"
          yes="Replace"
          disabled={!from || locked}
          pending={copy.isPending}
          onConfirm={() => copy.mutate({ seasonId: d.season.id, fromSeasonId: Number(from) })}
        >
          <Spin on={copy.isPending} /> <Copy className="size-3.5" /> Copy with handicaps
        </ConfirmButton>
        <button type="button" className="btn" disabled={add.isPending || locked} onClick={() => add.mutate({ seasonId: d.season.id })}>
          <Spin on={add.isPending} /> <Plus className="size-3.5" /> Add team
        </button>
      </div>
      <FormError error={copy.error ?? add.error} />
      <Note className="mb-4">Copied teams carry each player's previous season handicap (last year's final, rounded). Edit one to override it.</Note>
      {d.teams.length === 0 && <Empty>No teams yet.</Empty>}
      {players.isLoading && <Loading label="Loading players" />}
      <div className="space-y-3">
        {players.data &&
          d.teams.map((t) => (
            <TeamRow key={`${t.id}:${t.players.map((p) => `${p.playerId}/${p.seed}`).join(",")}:${t.name}`} t={t} players={players.data} locked={locked} />
          ))}
      </div>
    </Panel>
  );
}

type TeamT = AdminSeasonDetail["teams"][number];
function TeamRow({ t, players, locked, record }: { t: TeamT; players: { id: number; name: string; active: boolean }[]; locked: boolean; record?: boolean }) {
  const save = useSeasonSetTeam();
  const del = useSeasonDeleteTeam();
  const slot = (i: number) => ({
    playerId: t.players[i] ? String(t.players[i].playerId) : "",
    seed: t.players[i]?.seed != null ? String(t.players[i].seed) : "",
  });
  const [slots, setSlots] = useState([slot(0), slot(1)]);
  const setSlot = (i: number, patch: Partial<{ playerId: string; seed: string }>) => setSlots(slots.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const submit = () =>
    save.mutate({
      teamId: t.id,
      name: t.name ?? null,
      players: slots
        .filter((s) => s.playerId)
        .map((s) => ({
          playerId: Number(s.playerId),
          seed: numOrNull(s.seed),
        })),
    });
  return (
    <div className="grid items-end gap-3 border border-rule p-4 md:grid-cols-[1fr_1fr_auto]">
      <div className="name text-[19px] leading-tight md:col-span-3">{t.label}</div>
      {[0, 1].map((i) => (
        <div key={i} className={record ? "grid" : "grid grid-cols-[1fr_120px] gap-2"}>
          <Field label={`Player ${i + 1}`}>
            <select value={slots[i].playerId} onChange={(e) => setSlot(i, { playerId: e.target.value })}>
              <option value="">—</option>
              {players
                .filter((p) => record || p.active || String(p.id) === slots[i].playerId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </Field>
          {!record && (
            <Field label={t.players[i]?.seedOverride ? "Prev. season hcp*" : "Prev. season hcp"}>
              <input className="num" inputMode="decimal" value={slots[i].seed} onChange={(e) => setSlot(i, { seed: e.target.value })} />
            </Field>
          )}
        </div>
      ))}
      <div className="flex gap-2">
        <button type="button" className="btn btn-sm" disabled={save.isPending} onClick={submit}>
          <Spin on={save.isPending} /> Save
        </button>
        <ConfirmButton
          className="btn-sm"
          label="Delete team"
          message={`Delete ${t.label}?`}
          yes="Delete"
          danger
          disabled={locked}
          pending={del.isPending}
          onConfirm={() => del.mutate({ teamId: t.id })}
        >
          <Spin on={del.isPending} /> <Trash2 className="size-3.5" />
        </ConfirmButton>
      </div>
      <div className="flex flex-wrap gap-4 md:col-span-3">
        {!record &&
          t.players.map((p) => (
            <span key={p.playerId} className="text-[13px] text-faint">
              {p.name}: live handicap <span className="num text-dim">{fmtHcp(p.current, 2)}</span>
            </span>
          ))}
        <Saved on={save.isSuccess} />
        <FormError error={save.error ?? del.error} />
      </div>
    </div>
  );
}

function Schedule({ d }: { d: AdminSeasonDetail }) {
  const gen = useSeasonGenerateSchedule();
  const [start, setStart] = useState("");
  const s = d.season;
  const total = s.warmupWeeks + s.regularWeeks;
  return (
    <Panel title="Schedule">
      <Note className="mb-4">
        Builds a shuffled round-robin: {s.warmupWeeks} warm-up
        {s.warmupWeeks === 1 ? "" : "s"} and {s.regularWeeks} regular weeks ({total} total), rotating through the course's nines. Every regenerate draws new
        matchups; in the regular season each team meets every other team the same number of times when the week count allows (otherwise within one). Dates step
        weekly from the start date; leave it empty to set dates later on the Weeks tab. Regenerating replaces every week and matchup, and is blocked once a
        match has started.
      </Note>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="First date (optional)">
          <input type="date" className="num" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <ConfirmButton
          className="btn-solid"
          ask={d.weeks.length > 0}
          message="Replace every week and matchup?"
          yes="Regenerate"
          disabled={d.teams.length < 2}
          pending={gen.isPending}
          onConfirm={() => gen.mutate({ seasonId: s.id, startDate: start || null })}
        >
          <Spin on={gen.isPending} /> <CalendarPlus className="size-3.5" /> {d.weeks.length ? "Regenerate schedule" : "Generate schedule"}
        </ConfirmButton>
        <Saved on={gen.isSuccess} />
      </div>
      <FormError error={gen.error} />
    </Panel>
  );
}

function Danger({ d }: { d: AdminSeasonDetail }) {
  const snap = useSeasonSnapshot();
  const remove = useSeasonRemove();
  const s = d.season;
  return (
    <Panel title="Records" className="border-red/30">
      <div className="flex flex-wrap items-center gap-3">
        {s.detail === "full" && s.status !== "complete" && (
          <button type="button" className="btn" disabled={snap.isPending} onClick={() => snap.mutate({ seasonId: s.id })}>
            <Spin on={snap.isPending} /> Store final handicaps &amp; standings
          </button>
        )}
        <ConfirmButton
          danger
          message={`Delete the ${s.year} season and everything in it?`}
          yes="Delete for good"
          disabled={s.status !== "setup" && !d.recordOnly}
          pending={remove.isPending}
          onConfirm={() => remove.mutate({ seasonId: s.id })}
        >
          <Spin on={remove.isPending} /> <Trash2 className="size-3.5" /> Delete season
        </ConfirmButton>
        <Saved on={snap.isSuccess} />
      </div>
      <Note className="mt-3">
        Final handicaps and standings are stored automatically when you mark the season complete; storing early just saves a checkpoint. Only a season still in
        setup, or a champions-only past year, can be deleted.
      </Note>
      <FormError error={snap.error ?? remove.error} />
    </Panel>
  );
}
