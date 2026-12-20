'use client';
import { useState } from 'react';

export function CopyJoinCodeButton({ value, locale }: { value: string; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="text-xs font-bold text-navy-900 hover:underline"
    >
      {copied ? (hi ? 'कॉपी हो गया ✓' : 'Copied ✓') : (hi ? 'कॉपी करें' : 'Copy')}
    </button>
  );
}
