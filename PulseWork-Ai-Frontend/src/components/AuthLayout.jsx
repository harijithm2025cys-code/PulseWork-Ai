import { motion } from "framer-motion";
import { Check } from "lucide-react";
import Logo from "@/components/Logo";
import { card, heading } from "@/theme";

const points = ["Create tasks in seconds", "Assign work to your team", "Track priorities and deadlines"];

// Split screen used by Login and Register
function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="grid min-h-screen bg-ink text-mist lg:grid-cols-2">

      {/* LEFT: brand panel (hidden on phones) */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-ink-deep via-ink to-ink-soft p-12 lg:flex">
        <Logo />

        {/* Breathing orb: slow pulse feels calming */}
        <motion.div
          animate={{ scale: [0.9, 1.05, 0.9] }}
          transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }}
          className="pointer-events-none absolute -bottom-24 -right-16 h-96 w-96 rounded-full bg-gradient-to-tr from-mist/20 via-mist/10 to-transparent blur-3xl"
        />

        <div className="relative max-w-md">
          <h1 className={`text-4xl font-bold leading-tight text-mist ${heading}`}>Work that fits the way you think.</h1>
          <ul className="mt-8 space-y-4">
            {points.map((p) => (
              <li key={p} className="flex items-center gap-3 text-mist/80">
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-mist/15 bg-mist/10">
                  <Check size={15} className="text-mist" />
                </span>
                {p}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-mist/50">Trusted by 500+ students and teams</p>
      </aside>

      {/* RIGHT: form card */}
      <main className="flex flex-col items-center justify-center p-6">
        <div className="mb-6 lg:hidden"><Logo /></div>
        <motion.section
          initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}
          className={`${card} w-full max-w-md p-8 shadow-2xl shadow-black/20`}
        >
          <h2 className={`text-2xl font-bold text-mist ${heading}`}>{title}</h2>
          <p className="mb-6 mt-1 text-mist/60">{subtitle}</p>
          {children}
          {footer && <div className="mt-6 border-t border-mist/10 pt-5 text-center text-sm text-mist/60">{footer}</div>}
        </motion.section>
      </main>
    </div>
  );
}
export default AuthLayout;
