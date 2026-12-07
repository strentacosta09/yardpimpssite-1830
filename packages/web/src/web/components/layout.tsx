import { LogIn, Menu, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { cn } from "../lib/utils";
import { useMe } from "../queries/auth";

const PUBLIC = [
  { href: "/", label: "Home" },
  { href: "/schedule", label: "Schedule" },
  { href: "/standings", label: "Standings" },
  { href: "/handicaps", label: "Handicaps" },
  { href: "/side-bets", label: "Side bets" },
  { href: "/teams", label: "Teams" },
  { href: "/history", label: "History" },
];

export function Layout({ children }: { children: ReactNode }) {
  const me = useMe();
  const [loc] = useLocation();
  const [open, setOpen] = useState(false);
  const v = me.data;
  const member = v && v.kind !== "public";
  const links = [
    ...PUBLIC,
    ...(v?.kind === "player" ? [{ href: "/play", label: "Play" }] : []),
    ...(v?.kind === "admin" ? [{ href: "/admin", label: "Admin" }] : []),
  ];
  const active = (href: string) => (href === "/" ? loc === "/" : loc === href || loc.startsWith(`${href}/`));

  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [loc]);

  const who = v?.kind === "player" ? v.name.split(" ")[0] : v?.kind === "admin" ? "Commissioner" : null;

  return (
    <div className="min-h-dvh">
      <header className="no-print sticky top-0 z-40 bg-bg/90 px-3 pt-3 backdrop-blur md:px-5">
        <nav className="mx-auto flex h-14 max-w-[1100px] items-center justify-between border border-rule bg-bg/80 pl-3 pr-1.5">
          <Link href="/" className="flex shrink-0 items-center gap-3">
            <img src="/logo-mark.png" alt="" className="h-8 w-8 object-contain" />
            <span className="label hidden text-ink sm:inline lg:hidden xl:inline">Yard Pimps Golf League</span>
            <span className="label text-[10px] leading-[1.35] text-ink sm:hidden lg:inline xl:hidden">Yard Pimps<br />Golf League</span>
          </Link>
          <div className="hidden items-center lg:flex">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className={cn("label flex h-14 items-center px-2.5 transition-colors xl:px-3 hover:text-ink", active(l.href) && "text-ink underline decoration-1 underline-offset-[22px]")}
              >
                {l.label}
              </Link>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Link href="/login" className={cn("btn btn-sm h-11 border-rule", who && "border-transparent")}>
              {who ? (
                <>
                  <span className={cn("size-1.5 rounded-full", v?.kind === "admin" ? "bg-gold" : "bg-live")} />
                  {who}
                </>
              ) : (
                <>
                  <LogIn className="size-3.5" /> Sign in
                </>
              )}
            </Link>
            <button type="button" aria-label="Menu" className="flex size-11 items-center justify-center lg:hidden" onClick={() => setOpen((o) => !o)}>
              {open ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </nav>
        {open && (
          <div className="mx-auto max-w-[1100px] border-x border-b border-rule bg-bg lg:hidden">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className={cn("flex min-h-[52px] items-center justify-between border-t border-rule px-4 font-display text-lg font-semibold", active(l.href) ? "text-ink" : "text-dim")}
              >
                {l.label}
                {active(l.href) && <span className="size-1.5 bg-ink" />}
              </Link>
            ))}
          </div>
        )}
      </header>
      {children}
      <footer className="no-print mx-auto mt-10 flex max-w-[1100px] items-center justify-between gap-4 border-t border-rule px-5 py-8">
        <div className="flex items-center gap-3">
          <img src="/logo-mark.png" alt="" className="h-6 w-6 object-contain opacity-60" />
          <span className="label">Yard Pimps Golf League · Est. 2018</span>
        </div>
        <Link href="/login" className="label hover:text-ink">
          {member ? "Account" : "Members"}
        </Link>
      </footer>
    </div>
  );
}
