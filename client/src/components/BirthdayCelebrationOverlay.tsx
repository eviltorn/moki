import { motion } from 'framer-motion';

interface Props {
  displayName: string;
  avatarUrl: string;
  onClose: () => void;
}

const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  id: i,
  left: `${(i * 37) % 100}%`,
  delay: (i % 7) * 0.14,
  duration: 2.2 + (i % 4) * 0.45,
  color: ['#FF4F79', '#F3B76B', '#A78BFA', '#38BDF8', '#34D399', '#FACC15'][i % 6],
  size: 6 + (i % 4) * 2,
}));

export function BirthdayCelebrationOverlay({ displayName, avatarUrl, onClose }: Props) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="absolute inset-0 z-[90] bg-[#1A1328]/94 flex items-center justify-center p-5 overflow-hidden"
    >
      {/* Falling Confetti */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {CONFETTI.map((c) => (
          <motion.span
            key={c.id}
            initial={{ y: -20, opacity: 1, rotate: 0 }}
            animate={{ y: '105vh', opacity: [1, 1, 0], rotate: 360 }}
            transition={{ duration: c.duration, delay: c.delay, repeat: Infinity, ease: 'linear' }}
            style={{
              left: c.left,
              width: c.size,
              height: c.size * 1.4,
              backgroundColor: c.color,
            }}
            className="absolute rounded-xs"
          />
        ))}
      </div>

      <motion.div
        initial={{ scale: 0.85, y: 24, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 20 }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-xs rounded-3xl bg-gradient-to-b from-[#3A2863] to-[#251B3D] border border-white/15 p-6 text-center text-white shadow-2xl space-y-4"
      >
        <div className="relative mx-auto w-24 h-24">
          <div className="absolute inset-0 rounded-full bg-[#F3B76B]/30 blur-xl animate-pulse" />
          <img
            src={avatarUrl || '/artlink_logo.svg'}
            alt={displayName}
            className="relative w-24 h-24 rounded-full object-cover border-4 border-[#F3B76B] shadow-lg"
            loading="lazy" decoding="async"
          />
          <span className="absolute -bottom-1 -right-1 text-3xl drop-shadow">🎂</span>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-extrabold uppercase tracking-widest text-[#F3B76B]">
            Свято в MOKI
          </div>
          <h2 className="text-xl font-black leading-tight">
            З Днем народження, {displayName}!
          </h2>
          <p className="text-xs text-white/80 leading-relaxed">
            Уся творча спільнота MOKI бажає тобі натхнення, крутих ідей, легких дедлайнів та теплих знайомств!
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#F3B76B] to-[#FF6B8B] text-[#2B243A] font-black text-sm shadow-lg hover:brightness-105 active:scale-95 transition cursor-pointer"
        >
          Дякую! ✨
        </button>
      </motion.div>
    </motion.div>
  );
}
