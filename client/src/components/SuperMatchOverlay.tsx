import { motion } from 'framer-motion';
import { MessageCircle, Sparkles } from 'lucide-react';
import type { AppResponse, User } from '../types';

interface Props {
  me: User;
  peer: { display_name: string; avatar_url: string };
  matchResponse: AppResponse;
  onOpenChat: (resp: AppResponse) => void;
  onClose: () => void;
}

const CONFETTI = Array.from({ length: 24 }, (_, i) => {
  const angle = (i / 24) * Math.PI * 2 + (i % 3) * 0.12;
  const dist = 95 + (i % 4) * 38;
  const colors = ['#FF4F79', '#F3B76B', '#8B6FC9', '#34D399', '#38BDF8', '#F472B6'];
  return {
    id: i,
    x: Math.round(Math.cos(angle) * dist),
    y: Math.round(Math.sin(angle) * dist - 20),
    rotate: (i % 2 === 0 ? 1 : -1) * (120 + (i % 5) * 60),
    color: colors[i % colors.length],
    size: 6 + (i % 3) * 3,
    delay: (i % 6) * 0.03,
  };
});

export function SuperMatchOverlay({ me, peer, matchResponse, onOpenChat, onClose }: Props) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="absolute inset-0 z-[90] bg-[#1F1A2B]/85 backdrop-blur-md flex items-center justify-center p-5 overflow-hidden"
    >
      <motion.div
        initial={{ scale: 0.85, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        transition={{ type: 'spring', damping: 20, stiffness: 260 }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[330px] rounded-[32px] bg-gradient-to-b from-[#34294D] to-[#231B34] border border-white/15 p-6 text-center shadow-[0_24px_70px_rgba(0,0,0,0.65)] space-y-5"
      >
        {/* Confetti burst from center */}
        <div className="pointer-events-none absolute left-1/2 top-28">
          {CONFETTI.map((c) => (
            <motion.span
              key={c.id}
              initial={{ x: 0, y: 0, scale: 0, opacity: 1, rotate: 0 }}
              animate={{
                x: c.x,
                y: [0, c.y, c.y + 45],
                scale: [0, 1.2, 0.9],
                opacity: [1, 1, 0],
                rotate: c.rotate,
              }}
              transition={{ duration: 1.5, delay: 0.15 + c.delay, ease: 'easeOut' }}
              style={{
                width: `${c.size}px`,
                height: `${Math.round(c.size * 0.65)}px`,
                backgroundColor: c.color,
              }}
              className="absolute block rounded-xs"
            />
          ))}
        </div>

        {/* Badge pill */}
        <motion.div
          initial={{ y: -12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.1 }}
          className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-gradient-to-r from-[#FF4F79]/25 to-[#F3B76B]/25 border border-[#F3B76B]/40 text-[#F3B76B] text-[11px] font-extrabold tracking-wider uppercase"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Взаємна симпатія
        </motion.div>

        {/* Two avatars flying together */}
        <div className="relative h-24 flex items-center justify-center">
          <motion.img
            src={me.avatar_url || '/artlink_logo.svg'}
            alt={me.display_name}
            initial={{ x: -85, rotate: -18, opacity: 0, scale: 0.7 }}
            animate={{ x: -24, rotate: -6, opacity: 1, scale: 1 }}
            transition={{ type: 'spring', damping: 14, stiffness: 220, delay: 0.08 }}
            className="w-20 h-20 rounded-full object-cover border-4 border-[#F3B76B] shadow-[0_0_24px_rgba(243,183,107,0.45)] relative z-10"
          />
          <motion.div
            initial={{ scale: 0, rotate: -30 }}
            animate={{ scale: [0, 1.35, 1], rotate: 0 }}
            transition={{ delay: 0.28, duration: 0.45 }}
            className="absolute z-20 w-9 h-9 rounded-full bg-gradient-to-br from-[#FF4F79] to-[#F3B76B] flex items-center justify-center text-base shadow-lg border-2 border-[#231B34]"
          >
            💖
          </motion.div>
          <motion.img
            src={peer.avatar_url || '/artlink_logo.svg'}
            alt={peer.display_name}
            initial={{ x: 85, rotate: 18, opacity: 0, scale: 0.7 }}
            animate={{ x: 24, rotate: 6, opacity: 1, scale: 1 }}
            transition={{ type: 'spring', damping: 14, stiffness: 220, delay: 0.08 }}
            className="w-20 h-20 rounded-full object-cover border-4 border-[#FF4F79] shadow-[0_0_24px_rgba(255,79,121,0.45)] relative z-10"
          />
        </div>

        {/* Title */}
        <div className="space-y-1">
          <h2 className="text-2xl font-black tracking-tight bg-gradient-to-r from-[#F3B76B] via-[#FF859D] to-[#D7BFE8] bg-clip-text text-transparent">
            СУПЕР МЕТЧ!
          </h2>
          <p className="text-xs text-white/80 leading-relaxed">
            Ви з <span className="font-extrabold text-white">{peer.display_name}</span> взаємно вподобали одне одного!
          </p>
        </div>

        {/* Actions */}
        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={() => onOpenChat(matchResponse)}
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#8B6FC9] to-[#FF4F79] hover:brightness-110 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer active:scale-95 transition"
          >
            <MessageCircle className="w-4 h-4" />
            Написати зараз
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-2xl bg-white/10 hover:bg-white/15 text-white/85 font-bold text-xs cursor-pointer transition"
          >
            Продовжити свайпи
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
