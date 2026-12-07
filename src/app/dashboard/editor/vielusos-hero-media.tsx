'use client';
import { useEffect, useRef, useState } from 'react';
import { Film, ImageIcon, Ban, Upload, Loader2, RotateCcw } from 'lucide-react';
import type { HeaderConfig } from '@/lib/blocks';
import { VIELUSOS_DEFAULT_HERO_VIDEO } from '@/components/site/VielusosHero';
import {
  HERO_IMAGE_MAX_BYTES,
  HERO_IMAGE_TYPES,
  HERO_VIDEO_MAX_BYTES,
  HERO_VIDEO_TYPES,
} from '@/lib/vielusos-media';

type Hero = NonNullable<HeaderConfig['vielusosHero']>;
type MediaType = NonNullable<Hero['mediaType']>;

const MB = 1024 * 1024;
// Photos are stored exactly as chosen. Only gigantic ones (beyond what any
// screen can show) are brought down to 4K width, at near-lossless quality.
const IMAGE_MAX_DIMENSION = 5000;
const IMAGE_TARGET_DIMENSION = 3840;

async function fail(res: Response): Promise<never> {
  const body = await res.json().catch(() => ({}));
  throw new Error(body.error || 'Envoi impossible, réessayez.');
}

async function uploadMedia(blob: Blob, mimeType: string, onProgress: (ratio: number) => void): Promise<string> {
  const init = await fetch('/api/vielusos/media', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mimeType, size: blob.size }),
  });
  if (!init.ok) await fail(init);
  const { id, url, chunkSize, chunks } = await init.json();

  let sent = 0;
  let next = 0;
  async function worker() {
    while (next < chunks) {
      const index = next++;
      const part = blob.slice(index * chunkSize, (index + 1) * chunkSize);
      for (let attempt = 1; ; attempt++) {
        const res = await fetch(`/api/vielusos/media/${id}?index=${index}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: part,
        }).catch(() => null);
        if (res?.ok) break;
        if (attempt >= 4) {
          if (res) await fail(res);
          throw new Error('Connexion interrompue pendant l’envoi, réessayez.');
        }
        await new Promise((r) => setTimeout(r, 600 * attempt));
      }
      sent += part.size;
      onProgress(sent / blob.size);
    }
  }
  await Promise.all([worker(), worker(), worker()]);

  const done = await fetch(`/api/vielusos/media/${id}`, { method: 'POST' });
  if (!done.ok) await fail(done);
  return url;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Cette photo ne peut pas être lue. Utilisez un fichier JPG, PNG ou WebP.'));
    img.src = URL.createObjectURL(file);
  });
}

async function prepareImage(file: File): Promise<{ blob: Blob; mimeType: string }> {
  const img = await loadImage(file);
  try {
    const largest = Math.max(img.naturalWidth, img.naturalHeight);
    const keepOriginal = HERO_IMAGE_TYPES.includes(file.type) && largest <= IMAGE_MAX_DIMENSION && file.size <= HERO_IMAGE_MAX_BYTES;
    if (keepOriginal) return { blob: file, mimeType: file.type };
    const ratio = Math.min(1, IMAGE_TARGET_DIMENSION / largest);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * ratio);
    canvas.height = Math.round(img.naturalHeight * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Cette photo ne peut pas être préparée.');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.95));
    if (!blob) throw new Error('Cette photo ne peut pas être préparée.');
    return { blob, mimeType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(img.src);
  }
}

// First frame of the video, shown while the video itself loads.
function capturePoster(file: File): Promise<Blob | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const src = URL.createObjectURL(file);
    const finish = (blob: Blob | null) => {
      clearTimeout(timer);
      URL.revokeObjectURL(src);
      resolve(blob);
    };
    const timer = setTimeout(() => finish(null), 8000);
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onerror = () => finish(null);
    video.onloadeddata = () => {
      video.currentTime = Math.min(0.1, (video.duration || 1) / 2);
    };
    video.onseeked = () => {
      try {
        if (!video.videoWidth) return finish(null);
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d')!.drawImage(video, 0, 0);
        canvas.toBlob((blob) => finish(blob), 'image/jpeg', 0.9);
      } catch {
        finish(null);
      }
    };
    video.src = src;
  });
}

function canPlay(file: File): Promise<boolean> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const src = URL.createObjectURL(file);
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      URL.revokeObjectURL(src);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(true), 8000);
    video.muted = true;
    video.preload = 'metadata';
    video.onloadedmetadata = () => finish(video.videoWidth > 0);
    video.onerror = () => finish(false);
    video.src = src;
  });
}

export function VielusosHeroMediaField({ value, onChange }: { value?: Hero; onChange: (hero: Hero) => void }) {
  const hero = value || {};
  const mediaType: MediaType = hero.mediaType || 'video';
  const latest = useRef({ hero, onChange });
  useEffect(() => {
    latest.current = { hero, onChange };
  });
  const patch = (changes: Partial<Hero>) => latest.current.onChange({ ...latest.current.hero, ...changes });

  const videoInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const busy = progress !== null;

  async function onVideo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const mimeType = file.type || (/\.mov$/i.test(file.name) ? 'video/quicktime' : /\.webm$/i.test(file.name) ? 'video/webm' : 'video/mp4');
      if (!HERO_VIDEO_TYPES.includes(mimeType)) throw new Error('Format non accepté. Utilisez une vidéo MP4, WebM ou MOV.');
      if (file.size > HERO_VIDEO_MAX_BYTES) throw new Error(`Vidéo trop lourde (${Math.round(file.size / MB)} Mo). Maximum ${HERO_VIDEO_MAX_BYTES / MB} Mo.`);
      setProgress(0);
      if (!(await canPlay(file))) throw new Error('Cette vidéo ne peut pas être lue par le navigateur. Exportez-la en MP4 (H.264).');
      const poster = await capturePoster(file);
      const videoUrl = await uploadMedia(file, mimeType, (r) => setProgress(r * 0.97));
      const posterUrl = poster ? await uploadMedia(poster, 'image/jpeg', () => {}).catch(() => '') : '';
      patch({ mediaType: 'video', videoUrl, posterUrl, fit: 'cover' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Envoi impossible, réessayez.');
    } finally {
      setProgress(null);
    }
  }

  async function onImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      setProgress(0);
      const { blob, mimeType } = await prepareImage(file);
      const imageUrl = await uploadMedia(blob, mimeType, setProgress);
      patch({ mediaType: 'image', imageUrl, fit: 'cover' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Envoi impossible, réessayez.');
    } finally {
      setProgress(null);
    }
  }

  const options: { v: MediaType; label: string; Icon: typeof Film }[] = [
    { v: 'video', label: 'Vidéo', Icon: Film },
    { v: 'image', label: 'Photo', Icon: ImageIcon },
    { v: 'none', label: 'Aucun', Icon: Ban },
  ];
  const customVideo = !!hero.videoUrl && hero.videoUrl !== VIELUSOS_DEFAULT_HERO_VIDEO;
  const fit = hero.fit || (mediaType === 'video' && !hero.videoUrl ? 'contain' : 'cover');

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-1 rounded-lg border border-gray-200 p-0.5 text-sm">
        {options.map(({ v, label, Icon }) => (
          <button
            key={v}
            type="button"
            disabled={busy}
            onClick={() => patch({ mediaType: v })}
            className={`flex min-h-10 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 ${mediaType === v ? 'bg-brand-600 text-white' : 'text-gray-600 hover:bg-gray-100'}`}
          >
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>

      {mediaType === 'video' && (
        <>
          <div className="overflow-hidden rounded-lg border border-gray-200 bg-black">
            <video key={hero.videoUrl || VIELUSOS_DEFAULT_HERO_VIDEO} src={hero.videoUrl || VIELUSOS_DEFAULT_HERO_VIDEO} poster={hero.posterUrl || undefined} className="aspect-video w-full object-contain" muted loop autoPlay playsInline preload="metadata" />
          </div>
          <input ref={videoInput} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" hidden onChange={onVideo} />
          <button type="button" className="btn btn-ghost w-full text-sm" disabled={busy} onClick={() => videoInput.current?.click()}>
            <Upload className="h-4 w-4" /> {customVideo ? 'Remplacer la vidéo' : 'Importer une vidéo'}
          </button>
          {customVideo && (
            <button type="button" className="btn btn-ghost w-full text-sm" disabled={busy} onClick={() => patch({ videoUrl: '', posterUrl: '', fit: undefined })}>
              <RotateCcw className="h-4 w-4" /> Remettre la vidéo d’origine
            </button>
          )}
          <p className="text-xs leading-5 text-gray-500">MP4, WebM ou MOV, jusqu’à {HERO_VIDEO_MAX_BYTES / MB} Mo. La vidéo est diffusée telle quelle, sans recompression. Elle tourne en boucle, sans le son.</p>
        </>
      )}

      {mediaType === 'image' && (
        <>
          {hero.imageUrl ? (
            <div className="overflow-hidden rounded-lg border border-gray-200 bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={hero.imageUrl} alt="" className="aspect-video w-full object-contain" />
            </div>
          ) : (
            <p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-800">Aucune photo pour l’instant : la bannière reste sur fond noir tant qu’une photo n’est pas importée.</p>
          )}
          <input ref={imageInput} type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden onChange={onImage} />
          <button type="button" className="btn btn-ghost w-full text-sm" disabled={busy} onClick={() => imageInput.current?.click()}>
            <Upload className="h-4 w-4" /> {hero.imageUrl ? 'Remplacer la photo' : 'Importer une photo'}
          </button>
          <p className="text-xs leading-5 text-gray-500">JPG, PNG ou WebP. La photo est affichée en pleine qualité, sans recompression. Idéal : format paysage, 2560 px de large ou plus.</p>
        </>
      )}

      {mediaType === 'none' && (
        <p className="rounded-xl bg-gray-50 p-3 text-xs leading-5 text-gray-600">La bannière s’affiche sur fond noir, sans vidéo ni photo. Votre vidéo et votre photo restent enregistrées : il suffit de re-sélectionner « Vidéo » ou « Photo » pour les retrouver.</p>
      )}

      {busy && (
        <div>
          <div className="h-2 overflow-hidden rounded-full bg-gray-100">
            <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${Math.round((progress || 0) * 100)}%` }} />
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Envoi en cours… {Math.round((progress || 0) * 100)} % — gardez cette page ouverte.
          </p>
        </div>
      )}
      {error && <p className="rounded-xl bg-red-50 p-3 text-xs leading-5 text-red-700">{error}</p>}

      {mediaType !== 'none' && (
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500">Cadrage</label>
          <select className="input" value={fit} disabled={busy} onChange={(e) => patch({ fit: e.target.value as Hero['fit'] })}>
            <option value="cover">Remplir la bannière (recadrage, sans déformation)</option>
            <option value="contain">Afficher en entier (bandes noires si besoin)</option>
          </select>
        </div>
      )}
    </div>
  );
}
