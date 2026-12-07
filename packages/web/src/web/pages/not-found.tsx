import { Link } from "wouter";
import { Page, PageHead } from "../components/kit";

export default function NotFound() {
  return (
    <Page>
      <PageHead kicker="404" title="Out of bounds" sub="That page isn't on the course." />
      <Link href="/" className="btn">
        Back to the clubhouse
      </Link>
    </Page>
  );
}
