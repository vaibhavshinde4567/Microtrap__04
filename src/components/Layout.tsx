import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { LogIn, LogOut, Menu, X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { Logo } from "./common";
import { ConnectionSettings, StatusBadge } from "./ConnectionSettings";
import { Button } from "@/components/ui/button";
import { useTelemetry } from "@/store/telemetry";

const links = [{ to: "/", label: "Dashboard" }] as const;

export function Nav() {
  const [open, setOpen] = useState(false);
  const { user, authReady, signIn, signOutUser } = useTelemetry();
  return (
    <header className="sticky top-0 z-40 glass">
      <nav className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4" aria-label="Main">
        <Link to="/" className="flex items-center gap-2" onClick={() => setOpen(false)}>
          <Logo />
          <span className="leading-tight">
            <span className="block font-display text-sm font-bold sm:text-base">
              HydroFiber AI <span className="text-brand">× Micro Trap</span>
            </span>
            <span className="hidden text-[10px] uppercase tracking-widest text-muted-foreground sm:block">
              Aqua Nova · SKSJTI
            </span>
          </span>
        </Link>
        <div className="ml-auto hidden items-center gap-1 lg:flex">
          {links.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              activeOptions={{ exact: true }}
              className="rounded-full px-4 py-2 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
              activeProps={{ className: "bg-secondary text-secondary-foreground" }}
            >
              {l.label}
            </Link>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1.5 lg:ml-2">
          <StatusBadge />
          {authReady &&
            (user ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void signOutUser()}
                title={user.email ?? "Signed in"}
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Sign out</span>
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => void signIn()}>
                <LogIn className="h-4 w-4" />
                <span className="hidden sm:inline">Sign in</span>
              </Button>
            ))}
          <ConnectionSettings />
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>
      </nav>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden border-t lg:hidden"
          >
            <div className="flex flex-col p-3">
              {links.map((l) => (
                <Link
                  key={l.to}
                  to={l.to}
                  onClick={() => setOpen(false)}
                  activeOptions={{ exact: true }}
                  className="rounded-xl px-4 py-3 font-medium text-muted-foreground"
                  activeProps={{ className: "bg-secondary text-secondary-foreground" }}
                >
                  {l.label}
                </Link>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

export const TEAM = ["Noor Afshar", "Vaibhav Vijaykumar Shinde", "Madeeha Yamen"];

export function CreditsStrip() {
  return (
    <div className="rounded-2xl border bg-card p-5 shadow-soft">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-deep">
        About · Team Aqua Nova
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {TEAM.map((n) => (
          <span
            key={n}
            className="rounded-full bg-secondary px-3 py-1 text-sm font-medium text-secondary-foreground"
          >
            {n}
          </span>
        ))}
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        2nd Year Electronics & Communication Engineering (ECE) · Government SKSJTI, Bengaluru,
        Karnataka
      </p>
    </div>
  );
}

export function Footer() {
  return (
    <footer className="mt-16 border-t bg-mint">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 md:grid-cols-3">
        <div>
          <div className="flex items-center gap-2">
            <Logo />
            <span className="font-display font-bold">HydroFiber AI × Micro Trap</span>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Capture the Fibres. Recover the Material. Reuse the Resource.
          </p>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Team Aqua Nova</h3>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {TEAM.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
        <div className="text-sm text-muted-foreground">
          <h3 className="text-sm font-semibold text-foreground">Department</h3>
          <p className="mt-2">2nd Year Electronics & Communication Engineering (ECE)</p>
          <p>Government SKSJTI, Bengaluru, Karnataka</p>
          <p className="mt-3 text-xs">
            College project · Intelligent Microfibre Capture, Monitoring & Reuse System
          </p>
        </div>
      </div>
    </footer>
  );
}
