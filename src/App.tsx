/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef } from 'react';
import { Game } from './core/Game';

/**
 * Thin React shell that mounts the isolated WebGL canvas container and hands
 * full lifecycle ownership to the framework-independent OFFROAD Game runtime.
 */
export default function App() {
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const uiHostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvasHost = canvasHostRef.current;
    const uiHost = uiHostRef.current;
    if (!canvasHost || !uiHost) return;

    const game = new Game(canvasHost, uiHost);
    void game.init();

    return () => {
      game.dispose();
    };
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0e1012]">
      <div ref={canvasHostRef} className="absolute inset-0 w-full h-full" />
      <div ref={uiHostRef} className="absolute inset-0 w-full h-full pointer-events-none" />
    </main>
  );
}
