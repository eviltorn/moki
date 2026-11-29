import { motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';

interface Props {
  onStart: () => void;
}

export function OnboardingScreen({ onStart }: Props) {
  return (
    <div className="relative h-full w-full overflow-hidden bg-[#2B243A] text-white flex flex-col justify-between">
      {/* Background artwork */}
      <img
        src="/uploads/seed/onboarding_hero.jpg"
        alt="ArtLink Twilight"
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#2B243A]/70 via-[#2B243A]/20 to-[#2B243A]/95" />

      {/* Top branding */}
      <motion.div
        initial={{ opacity: 0, y: -16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="relative z-10 pt-14 px-6 text-center"
      >
        <img
          src="/moki_logo_big.svg"
          alt="MOKI"
          className="h-16 mx-auto object-contain drop-shadow-[0_6px_18px_rgba(43,36,58,0.75)]"
        />
        <p className="mt-3 text-sm font-extrabold text-[#FBF7F2] drop-shadow">
          Малюй. Об'єднуйся. Колаборуй. Імпровізуй.
        </p>
        <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#2B243A]/60 backdrop-blur-md border border-white/15 px-3.5 py-1 text-xs font-semibold text-[#EDE6F7]">
          <Sparkles className="w-3.5 h-3.5 text-[#F3B76B]" />
          Твоя творча спільнота
        </div>
      </motion.div>

      {/* Bottom CTA */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.15 }}
        className="relative z-10 px-6 pb-10 space-y-3"
      >
        <div className="grid grid-cols-2 gap-2 text-xs text-[#F7E3D4]/90 mb-3">
          <div className="rounded-2xl bg-[#2B243A]/55 backdrop-blur-md border border-white/10 px-3 py-2">
            🎨 Арт-друзі та трейди
          </div>
          <div className="rounded-2xl bg-[#2B243A]/55 backdrop-blur-md border border-white/10 px-3 py-2">
            🚀 Команди й колаби
          </div>
        </div>

        <button
          onClick={onStart}
          className="w-full py-3.5 rounded-full bg-[#D7BFE8] hover:bg-[#E5D3F2] active:scale-[0.98] transition text-[#2B243A] font-extrabold text-base shadow-[0_8px_24px_rgba(43,36,58,0.45)] cursor-pointer"
        >
          Розпочати
        </button>
        <p className="text-center text-xs text-white/70">
          Вхід автоматично через ваш Telegram-профіль
        </p>
      </motion.div>
    </div>
  );
}
