import { useState } from 'react';
import { motion } from 'framer-motion';
import { Heart, X } from 'lucide-react';
import type { Application } from '../types';

interface Props {
  application: Application;
  onClose: () => void;
  onSubmit: (message: string) => void;
}

export function RespondModal({ application, onClose, onSubmit }: Props) {
  const [message, setMessage] = useState('');

  return (
    <div className="absolute inset-0 z-50 bg-[#2B243A]/60 backdrop-blur-sm flex items-end justify-center">
      <motion.div
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        className="w-full bg-[#FBF7F2] rounded-t-3xl p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src={application.author?.avatar_url || '/uploads/seed/artist_mira.jpg'}
              alt=""
              className="w-10 h-10 rounded-full object-cover"
            />
            <div>
              <h3 className="font-extrabold text-[#2B243A] text-sm">
                Відгукнутися до {application.author?.display_name}
              </h3>
              <p className="text-xs text-[#6F6680] line-clamp-1">{application.title}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-[#EDE6F7] cursor-pointer">
            <X className="w-5 h-5 text-[#2B243A]" />
          </button>
        </div>

        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Напишіть коротке привітання (напр.: Привіт! Крутий стиль, хочеш зробити спільний арт?)"
          rows={3}
          maxLength={400}
          className="w-full rounded-2xl bg-white border border-[#E4DAD0] p-3 text-sm focus:outline-none focus:border-[#6C53A8]"
        />

        <button
          onClick={() => onSubmit(message.trim())}
          className="w-full py-3 rounded-2xl bg-[#6C53A8] hover:bg-[#5B4394] text-white font-extrabold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition cursor-pointer"
        >
          <Heart className="w-4 h-4 fill-current" />
          Надіслати відгук
        </button>
      </motion.div>
    </div>
  );
}
