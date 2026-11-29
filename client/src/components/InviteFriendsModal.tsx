import { motion } from 'framer-motion';
import { MessageSquareHeart, Share2, Sparkles, X } from 'lucide-react';

interface Props {
  onShare: () => void;
  onOpenFeedback: () => void;
  onClose: () => void;
}

export function InviteFriendsModal({ onShare, onOpenFeedback, onClose }: Props) {
  const feedbackSent = Boolean(localStorage.getItem('moki_feedback_sent'));

  return (
    <div className="absolute inset-0 z-50 bg-[#2B243A]/65 backdrop-blur-sm flex items-center justify-center p-5">
      <motion.div
        initial={{ scale: 0.92, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.92, opacity: 0 }}
        className="w-full max-w-xs bg-[#FBF7F2] rounded-3xl p-5 shadow-2xl border border-[#EAE1D7] text-center relative space-y-3"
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
            Поділися додатком зі знайомими художниками або напиши короткий відгук - це дуже допомагає нам розвивати спільноту!
          </p>
        </div>

        {!feedbackSent && (
          <button
            onClick={() => {
              onClose();
              onOpenFeedback();
            }}
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#FF3D77] to-[#FF6B4A] hover:brightness-105 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md active:scale-95 transition cursor-pointer"
          >
            <MessageSquareHeart className="w-4 h-4" />
            Написати відгук про MOKI
          </button>
        )}

        <button
          onClick={() => {
            onShare();
            onClose();
          }}
          className={`w-full py-3 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2 active:scale-95 transition cursor-pointer ${
            feedbackSent
              ? 'bg-[#6C53A8] hover:bg-[#5B4394] text-white shadow-md'
              : 'bg-[#EDE6F7] hover:bg-[#E1D5F4] text-[#4E3B7D]'
          }`}
        >
          <Share2 className="w-4 h-4" />
          Запросити друга
        </button>

        <button
          onClick={onClose}
          className="w-full py-1.5 text-xs font-bold text-[#8C829E] hover:text-[#2B243A] cursor-pointer"
        >
          Продовжити перегляд
        </button>
      </motion.div>
    </div>
  );
}
