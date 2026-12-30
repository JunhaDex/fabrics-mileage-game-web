'use client';

import dynamic from 'next/dynamic';

// Phaser는 window를 쓰므로 클라이언트에서만 불러온다.
const PhaserGame = dynamic(() => import('./PhaserGame'), { ssr: false });

export default function Board() {
  return <PhaserGame />;
}
