'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import Image from '@/components/security/CspImage';
import React, { useRef, useState, useEffect, useCallback } from 'react';

interface SignatureCanvasProps {
  onSave: (dataUrl: string) => void;
  existingSignature?: string;
  disabled?: boolean;
}

export default function SignatureCanvas({ onSave, existingSignature, disabled = false }: SignatureCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawingRef = useRef(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  const getContext = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    return canvas.getContext('2d');
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * 2;
    canvas.height = rect.height * 2;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(2, 2);
      ctx.strokeStyle = '#1a1a1a'; // polish-allow:colour-literal Saved signature ink stays dark on white paper
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }
  }, [existingSignature]);

  const getPos = (e: React.TouchEvent | React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if ('touches' in e) {
      const touch = e.touches[0];
      return { x: touch.clientX - rect.left, y: touch.clientY - rect.top };
    }
    return { x: (e as React.MouseEvent).clientX - rect.left, y: (e as React.MouseEvent).clientY - rect.top };
  };

  const startDraw = (e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault();
    const ctx = getContext();
    if (!ctx) return;
    const pos = getPos(e);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    isDrawingRef.current = true;
    setHasDrawn(true);
  };

  const draw = (e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault();
    if (!isDrawingRef.current) return;
    const ctx = getContext();
    if (!ctx) return;
    const pos = getPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  };

  const endDraw = (e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault();
    isDrawingRef.current = false;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const saveSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    onSave(dataUrl);
  };

  if (existingSignature) {
    return (
      // flat-allow: signature pad
      <div className="light-surface border border-neutral-200 rounded-lg p-4 bg-[var(--color-white)]">
        <Image src={existingSignature} alt="Signature" width={320} height={128} unoptimized className="max-h-32 mx-auto w-auto h-auto" />
      </div>
    );
  }

  if (disabled) {
    return (
      // flat-allow: signature pad (locked)
      <div className="border border-dashed border-neutral-300 rounded-lg p-4 bg-neutral-50 text-center text-xs text-neutral-500">
        No signature captured — this inspection is locked.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {/* flat-allow: signature pad */}
      <div className="light-surface border-2 border-dashed border-neutral-300 rounded-lg bg-[var(--color-white)] overflow-hidden">
        <canvas
          ref={canvasRef}
          className="w-full h-40 cursor-crosshair touch-none"
          onMouseDown={startDraw}
          onMouseMove={draw}
          onMouseUp={endDraw}
          onMouseLeave={endDraw}
          onTouchStart={startDraw}
          onTouchMove={draw}
          onTouchEnd={endDraw}
        />
      </div>
      <p className="text-xs text-neutral-500 text-center">Draw your signature above</p>
      <div className="flex gap-2 justify-end">
        <button
          type="button"
          onClick={clearCanvas}
          // flat-allow: Clear button
          className="interactive dashboard-touch px-4 py-2 text-sm border border-neutral-300 rounded-md hover:bg-neutral-50 touch-manipulation"
        >
          Clear
        </button>
        <button
          type="button"
          onClick={saveSignature}
          disabled={!hasDrawn}
          className={`interactive dashboard-touch px-4 py-2 text-sm bg-primary text-[var(--color-on-primary)] rounded-md hover:bg-primary-dark touch-manipulation ${DISABLED_CONTROL}`}
        >
          Save Signature
        </button>
      </div>
    </div>
  );
}
