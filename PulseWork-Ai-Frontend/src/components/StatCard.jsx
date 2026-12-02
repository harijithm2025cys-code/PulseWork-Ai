import { motion } from "framer-motion";
import { card, heading } from "@/theme";

// One number card on the dashboard
function StatCard({ icon: Icon, label, value, delay = 0, warn = false }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay }}
      className={`${card} flex items-center gap-4 p-5`}
    >
      <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${warn ? "bg-orange-500/15 text-orange-400" : "bg-mist/10 text-mist"}`}>
        <Icon size={22} />
      </span>
      <div>
        <p className={`text-3xl font-bold ${heading}`}>{value}</p>
        <p className="text-sm text-mist/60">{label}</p>
      </div>
    </motion.div>
  );
}
export default StatCard;
