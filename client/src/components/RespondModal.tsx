import { useState } from 'react';
import { motion } from 'framer-motion';
import { Heart, PlusCircle, Send, X } from 'lucide-react';
import type { Application } from '../types';

interface Props {
  application: Application;
  hasOwnApp: boolean;
  onClose: () => void;
  onSubmit: (message: string, kind: 'like' | 'response') => void;
  onGoCreateApp: () => void;
}

export function RespondModal({ application, hasOwnApp, onClose, onSubmit, onGoCreateApp }: Props) {
  const [message, setMessage] = useState('');

  return (
    <div className="absolute inset-0 z-[70] bg-[#2B243A]/88 flex items-end justify-center">
      <motion.div
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        className="w-full bg-[#FBF7F2] rounded-t-3xl p-5 shadow-2xl space-y-4"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={application.author?.avatar_url || '/artlink_logo.svg'}
              alt=""
              className="w-10 h-10 rounded-full object-cover shrink-0 border border-[#E4DAD0]"
              loading="lazy" decoding="async"
            />
            <div className="min-w-0">
              <h3 className="font-extrabold text-[#2B243A] text-sm truncate">
                {application.author?.display_name}
              </h3>
              <p className="text-xs text-[#6F6680] truncate">{application.title}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-[#EDE6F7] cursor-pointer shrink-0">
            <X className="w-5 h-5 text-[#2B243A]" />
          </button>
        </div>

        {/* Clean Like button */}
        <button
          onClick={() => onSubmit('', 'like')}
          className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#FF3D77] to-[#FF6B4A] hover:brightness-105 text-white font-extrabold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition cursor-pointer shadow-md"
        >
          <Heart className="w-4 h-4 fill-current" />
          Поставити лайк
        </button>

        {/* Text Response section (gated behind having own application) */}
        {hasOwnApp ? (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-[11px] font-bold text-[#8C829E]">
              <div className="h-px flex-1 bg-[#E4DAD0]" />
              <span>або написати повідомлення</span>
              <div className="h-px flex-1 bg-[#E4DAD0]" />
            </div>

            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Напишіть коротке привітання (без посилань та @)..."
              rows={3}
              maxLength={400}
              className="w-full rounded-2xl bg-white border border-[#E4DAD0] p-3 text-sm focus:outline-none focus:border-[#6C53A8]"
            />

            <button
              onClick={() => onSubmit(message.trim(), 'response')}
              className="w-full py-3 rounded-2xl bg-[#6C53A8] hover:bg-[#5B4394] text-white font-extrabold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition cursor-pointer"
            >
              <Send className="w-4 h-4" />
              Надіслати відгук
            </button>
          </div>
        ) : (
          <div className="rounded-2xl bg-white border border-[#E4DAD0] p-3.5 text-center space-y-2.5">
            <p className="text-xs font-semibold text-[#5E5470] leading-relaxed">
              Щоб написати текстовий відгук і почати спілкування, спочатку створіть власну анкету.
            </p>
            <button
              onClick={onGoCreateApp}
              className="w-full py-2.5 rounded-xl bg-[#EDE6F7] hover:bg-[#DFD2F2] text-[#4E3B7D] font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              Створити свою анкету
            </button>
          </div>
        )}
      </motion.div>
    </div>
  );
}
