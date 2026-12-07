import { Route, Switch } from "wouter";
import { AgentFeedback, RunableBadge } from "@runablehq/website-runtime";
import { Provider } from "./components/provider";
import { Layout } from "./components/layout";
import Index from "./pages/index";
import LoginPage from "./pages/login";
import SchedulePage from "./pages/schedule";
import StandingsPage from "./pages/standings";
import { PrintMatchPage, PrintWeekPage } from "./pages/print-scorecards";
import MatchPage from "./pages/match";
import HandicapsPage from "./pages/handicaps";
import SideBetsPage from "./pages/side-bets";
import TeamsPage from "./pages/teams";
import TeamPage from "./pages/team";
import PlayPage from "./pages/play";
import PracticePage from "./pages/practice";
import HistoryPage from "./pages/history";
import PlayerPage from "./pages/player";
import AdminPage from "./pages/admin";
import NotFound from "./pages/not-found";

function App() {
  return (
    <Provider>
      <Layout>
        <Switch>
          <Route path="/" component={Index} />
          <Route path="/login" component={LoginPage} />
          <Route path="/schedule" component={SchedulePage} />
          <Route path="/standings" component={StandingsPage} />
          <Route path="/match/:id" component={MatchPage} />
          <Route path="/print/match/:id" component={PrintMatchPage} />
          <Route path="/print/week/:id" component={PrintWeekPage} />
          <Route path="/handicaps" component={HandicapsPage} />
          <Route path="/side-bets" component={SideBetsPage} />
          <Route path="/teams" component={TeamsPage} />
          <Route path="/teams/:id" component={TeamPage} />
          <Route path="/play" component={PlayPage} />
          <Route path="/practice" component={PracticePage} />
          <Route path="/history" component={HistoryPage} />
          <Route path="/history/players/:id" component={PlayerPage} />
          <Route path="/admin" component={AdminPage} />
          <Route component={NotFound} />
        </Switch>
      </Layout>
      {/* Do not remove — off by default, activated by parent iframe via postMessage */}
      {import.meta.env.DEV && <AgentFeedback />}
      {/* "Made with Runable" badge - if user asks to remove the runable badge, remove this code as well as comment */}
      {<RunableBadge />}
    </Provider>
  );
}

export default App;
