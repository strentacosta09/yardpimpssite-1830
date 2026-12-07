import { ShieldCheck } from "lucide-react";
import { useEffect } from "react";
import { Redirect, useLocation, useSearch } from "wouter";
import { CoursesTab } from "../components/admin/courses";
import { ImportTab } from "../components/admin/import";
import { PlayersTab } from "../components/admin/players";
import { PlayoffsTab } from "../components/admin/playoffs";
import { SeasonSetup } from "../components/admin/season-setup";
import { SideBetsTab } from "../components/admin/skins";
import { SignoffTab } from "../components/admin/signoff";
import { WeeksTab } from "../components/admin/weeks";
import { Empty, ErrorBox, Loading, Page, PageHead, Reveal, SeasonSelect, Tabs } from "../components/kit";
import { useSeasonParam } from "../hooks/use-season";
import { useMe } from "../queries/auth";
import { useAdminSeasons } from "../queries/admin";

const TABS = [
  { id: "season", label: "Season" },
  { id: "weeks", label: "Weeks" },
  { id: "side-bets", label: "Side Bets" },
  { id: "playoffs", label: "Playoffs" },
  { id: "signoff", label: "Sign-off" },
  { id: "players", label: "Players" },
  { id: "courses", label: "Courses" },
  { id: "import", label: "Import" },
] as const;
type Tab = (typeof TABS)[number]["id"];
const SEASON_TABS: Tab[] = ["season", "weeks", "playoffs", "side-bets"];

export default function AdminPage() {
  const me = useMe();
  if (me.isLoading) {
    return (
      <Page>
        <Loading />
      </Page>
    );
  }
  const kind = me.data?.kind;
  if (!kind || kind === "public") return <Redirect to="/login?next=/admin" />;
  if (kind !== "admin") {
    return (
      <Page>
        <PageHead kicker="Admin" title="Commissioner only" />
        <Reveal>
          <Empty>This area is for the commissioner. Sign out and sign in as the commissioner to use it.</Empty>
        </Reveal>
      </Page>
    );
  }
  return <Admin />;
}

function Admin() {
  const search = useSearch();
  const [loc, nav] = useLocation();
  const params = new URLSearchParams(search);
  const requestedTab = params.get("tab");
  const raw = requestedTab === "skins" ? "side-bets" : requestedTab;
  const tab: Tab = TABS.some((t) => t.id === raw) ? (raw as Tab) : "season";
  const setTab = (t: Tab) => {
    const p = new URLSearchParams(search);
    p.set("tab", t);
    nav(`${loc}?${p.toString()}`, { replace: true });
  };

  const seasons = useAdminSeasons();
  const [seasonParam, setSeason] = useSeasonParam();
  const list = seasons.data ?? [];
  const seasonId = seasonParam && list.some((s) => s.id === seasonParam) ? seasonParam : (list[0]?.id ?? null);
  const season = list.find((s) => s.id === seasonId) ?? null;

  // keep ?season= pointing at something real once the list arrives (e.g. after a delete)
  useEffect(() => {
    if (seasons.data && seasonParam && !seasons.data.some((s) => s.id === seasonParam)) setSeason(null);
  }, [seasons.data, seasonParam, setSeason]);

  const showSeason = SEASON_TABS.includes(tab);
  return (
    <Page>
      <PageHead
        kicker={
          <span className="inline-flex items-center gap-2 text-gold">
            <ShieldCheck className="size-3.5" /> Commissioner
          </span>
        }
        title="Admin"
        right={showSeason && list.length > 0 ? <SeasonSelect seasons={list} value={seasonId} onChange={(id) => setSeason(id)} /> : undefined}
      />
      <Tabs tabs={[...TABS]} value={tab} onChange={setTab} />
      {showSeason && seasons.isLoading && <Loading label="Loading seasons" />}
      {showSeason && seasons.error && <ErrorBox error={seasons.error} retry={() => seasons.refetch()} />}
      {tab === "season" && seasons.data && <SeasonSetup seasonId={seasonId} seasons={list} onCreated={(id) => setSeason(id)} />}
      {tab === "weeks" && seasons.data && (season ? <WeeksTab seasonId={season.id} /> : <Empty>Create a season first.</Empty>)}
      {tab === "side-bets" && seasons.data && (season ? <SideBetsTab key={season.id} seasonId={season.id} /> : <Empty>Create a season first.</Empty>)}
      {tab === "playoffs" && seasons.data && (season ? <PlayoffsTab seasonId={season.id} /> : <Empty>Create a season first.</Empty>)}
      {tab === "signoff" && <SignoffTab />}
      {tab === "players" && <PlayersTab />}
      {tab === "courses" && <CoursesTab />}
      {tab === "import" && <ImportTab />}
    </Page>
  );
}
