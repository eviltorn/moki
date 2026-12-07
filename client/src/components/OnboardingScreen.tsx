import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Palette, Sparkles, Users } from 'lucide-react';
import { api } from '../api';

interface Props {
  onStart: () => void;
}

export function OnboardingScreen({ onStart }: Props) {
  const [featuredArt, setFeaturedArt] = useState<{ url: string; author: string } | null>(null);

  useEffect(() => {
    api
      .getOnboardingArts()
      .then((res) => {
        if (res.items && res.items.length > 0) {
          const picked = res.items[Math.floor(Math.random() * res.items.length)];
          setFeaturedArt({ url: picked.url, author: picked.author || 'EvilTorn' });
        }
      })
      .catch(() => {});
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#221B31] text-white flex flex-col justify-between">
      {/* Clean brand ambient background */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage: `
            radial-gradient(circle at 20% 18%, rgba(255, 61, 119, 0.28) 0%, transparent 48%),
            radial-gradient(circle at 85% 32%, rgba(255, 107, 74, 0.22) 0%, transparent 46%),
            radial-gradient(circle at 50% 88%, rgba(108, 83, 168, 0.35) 0%, transparent 55%),
            radial-gradient(rgba(255, 255, 255, 0.06) 1px, transparent 1px)
          `,
          backgroundSize: '100% 100%, 100% 100%, 100% 100%, 22px 22px',
        }}
      />

      {/* Top branding */}
      <motion.div
        initial={{ opacity: 0, y: -16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45 }}
        className="relative z-10 pt-12 px-6 text-center"
      >
        <img
          src="/moki_logo_big.svg"
          alt="MOKI"
          className="h-18 mx-auto object-contain drop-shadow-[0_10px_28px_rgba(255,61,119,0.35)]"
        />
        <p className="mt-4 text-base font-extrabold text-[#FBF7F2] tracking-wide">
          Малюй. Об'єднуйся. Колаборуй. Імпровізуй.
        </p>
        <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/15 px-4 py-1.5 text-xs font-bold text-[#F7E3D4]">
          <Sparkles className="w-3.5 h-3.5 text-[#FF6B4A]" />
          Твоя творча спільнота
        </div>
      </motion.div>

      {/* Featured center artwork */}
      {featuredArt && (
        <motion.div
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.45, delay: 0.08 }}
          className="relative z-10 px-6 flex flex-col items-center justify-center min-h-0 my-auto py-2"
        >
          <img
            src={featuredArt.url}
            alt={`Арт ${featuredArt.author}`}
            className="max-h-[210px] w-auto max-w-full object-contain drop-shadow-[0_14px_30px_rgba(0,0,0,0.45)]"
          />
          <p className="mt-1.5 text-[11px] font-semibold text-white/50">
            автор арту {featuredArt.author}
          </p>
        </motion.div>
      )}

      {/* Feature cards & CTA */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, delay: 0.12 }}
        className="relative z-10 px-6 pb-10 space-y-3.5"
      >
        <div className="space-y-2.5 text-xs text-[#EDE6F7]">
          <div className="rounded-2xl bg-white/8 backdrop-blur-md border border-white/10 px-4 py-3 flex items-center gap-3">
            <Palette className="w-5 h-5 text-[#FF6B4A] shrink-0" />
            <span className="font-semibold">Знаходь арт-друзів, обмінюйся скетчами та роби колаби</span>
          </div>
          <div className="rounded-2xl bg-white/8 backdrop-blur-md border border-white/10 px-4 py-3 flex items-center gap-3">
            <Users className="w-5 h-5 text-[#D7BFE8] shrink-0" />
            <span className="font-semibold">Збирай команду для коміксів, ігор, анімацій та проєктів</span>
          </div>
        </div>

        <button
          onClick={onStart}
          className="w-full py-3.5 rounded-full bg-gradient-to-r from-[#FF3D77] to-[#FF6B4A] hover:brightness-110 active:scale-[0.98] transition text-white font-extrabold text-base shadow-[0_10px_28px_rgba(255,61,119,0.4)] cursor-pointer"
        >
          Розпочати
        </button>
        <p className="text-center text-xs text-white/60">
          Вхід автоматично через ваш Telegram-профіль
        </p>
      </motion.div>
    </div>
  );
}
