'use client';

import { useEffect, useState } from 'react';

import { formatWelcomeDateTime } from '@/components/hub-home/welcome-time';

/** The one client piece on Home: the date line, which follows the viewer's own clock. */
export function WelcomeClock() {
  const [text, setText] = useState('');
  useEffect(() => {
    setText(formatWelcomeDateTime(new Date()));
    // Minute resolution; a 10 s tick is plenty.
    const timer = setInterval(() => setText(formatWelcomeDateTime(new Date())), 10_000);
    return () => clearInterval(timer);
  }, []);
  return <p className="hub-home__date">{text || ' '}</p>;
}
