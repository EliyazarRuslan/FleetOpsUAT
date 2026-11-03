'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchStatementBlob } from '@/lib/accidents/mobile/files';

interface AuthedImageProps {
  /** Access-checked file route (bearer auth). */
  path: string;
  alt: string;
  className?: string;
}

const toDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/** Fetch with auth; images become an in-memory data URL (nothing to revoke, nothing cached on disk). */
async function loadPreview(path: string, signal: AbortSignal): Promise<{ url: string | null }> {
  const blob = await fetchStatementBlob(path, signal);
  return { url: blob.type.startsWith('image/') ? await toDataUrl(blob) : null };
}

/**
 * An image from an access-checked route. gcTime 0: the bytes leave memory
 * with the component (this query key is not on the persistence allowlist).
 */
export default function AuthedImage({ path, alt, className }: AuthedImageProps) {
  const { data, isError } = useQuery({
    queryKey: ['mobile-accident-file', path],
    queryFn: ({ signal }) => loadPreview(path, signal),
    staleTime: Infinity,
    gcTime: 0,
    retry: 1,
  });
  const url = data?.url ?? null;
  if (isError) return <p className="text-mobile-support text-neutral-600">Preview unavailable</p>;
  if (data && !url) return <p className="text-mobile-support text-neutral-700">PDF document</p>;
  if (!url) return <div aria-hidden className={`animate-pulse bg-[var(--color-cream)] ${className ?? ''}`} />;
  // eslint-disable-next-line @next/next/no-img-element -- data URL of an access-checked file; next/image cannot load it
  return <img src={url} alt={alt} className={className} />;
}
