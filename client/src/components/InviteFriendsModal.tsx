import { motion } from 'framer-motion';
import { Share2, Sparkles, X } from 'lucide-react';

interface Props {
  onShare: () => void;
  onClose: () => void;
}

export function InviteFriendsModal({ onShare, onClose }: Props) {
  return (
    <div className="absolute inset-0 z-50 bg-[#2B243A]/65 backdrop-blur-sm flex items-center justify-center p-5">
      <motion.div
        initial={{ scale: 0.92, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.92, opacity: 0 }}
        className="w-full max-w-xs bg-[#FBF7F2] rounded-3xl p-5 shadow-2xl border border-[#EAE1D7] text-center relative space-y-3.5"
      >
        <button
          onClick={onClose}
          className="absolute top-3 right-3 p-1.5 rounded-full hover:bg-[#EDE6F7] text-[#6F6680] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="w-14 h-14 rounded-2xl bg-[#EDE6F7] text-[#6C53A8] flex items-center justify-center mx-auto">
          <Sparkles className="w-7 h-7" />
        </div>

        <div>
          <h3 className="text-lg font-extrabold text-[#2B243A]">Подобається MOKI?</h3>
          <p className="text-xs text-[#5E5470] mt-1 leading-relaxed">
            Поділися додатком зі знайомими художниками! Чим більше митців у спільноті, тим легше знайти свою команду чи арт-друга.
          </p>
        </div>

        <button
          onClick={() => {
            onShare();
            onClose();
          }}
          className="w-full py-3 rounded-2xl bg-[#6C53A8] hover:bg-[#5B4394] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md active:scale-95 transition cursor-pointer"
        >
          <Share2 className="w-4 h-4" />
          Запросити друга
        </button>

        <button
          onClick={onClose}
          className="w-full py-2 text-xs font-bold text-[#8C829E] hover:text-[#2B243A] cursor-pointer"
        >
          Продовжити перегляд
        </button>
      </motion.div>
    </div>
  );
}
