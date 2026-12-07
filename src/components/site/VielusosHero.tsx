import type { HeaderConfig } from '@/lib/blocks';
import { VIELUSOS_BRAND } from '@/lib/vielusos';

export const VIELUSOS_DEFAULT_HERO_VIDEO = '/vielusos/banner.mp4';

export function VielusosHero({ title, logoUrl, config }: { title: string; logoUrl: string; config?: HeaderConfig['vielusosHero'] }) {
  const mediaType = config?.mediaType || 'video';
  const videoUrl = config?.videoUrl || VIELUSOS_DEFAULT_HERO_VIDEO;
  const imageUrl = config?.imageUrl || '';
  // The original banner is shown whole; uploaded media fills the banner unless
  // the admin asks otherwise. Either way the media keeps its proportions.
  const fit = config?.fit || (mediaType === 'video' && !config?.videoUrl ? 'contain' : 'cover');
  const fitClass = fit === 'contain' ? 'object-contain' : 'object-cover';
  const poster = config?.posterUrl || (config?.videoUrl ? undefined : VIELUSOS_BRAND.backgroundUrl);
  return (
    <section className="vielusos-hero relative isolate aspect-video w-full overflow-hidden bg-[#08080c]" aria-label={title}>
      {mediaType === 'video' && (
        <video key={videoUrl} src={videoUrl} className={`absolute inset-0 h-full w-full ${fitClass}`} autoPlay muted loop playsInline preload="metadata" poster={poster} aria-hidden="true" />
      )}
      {mediaType === 'image' && imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={imageUrl} src={imageUrl} alt="" className={`absolute inset-0 h-full w-full ${fitClass}`} decoding="async" fetchPriority="high" aria-hidden="true" />
      )}
      <div className="relative flex h-full items-center justify-center px-6 text-center">
        <div className="flex max-w-xl flex-col items-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {config?.showLogo !== false && <img src={logoUrl} alt="" className="mb-5 h-32 w-32 object-contain opacity-95 drop-shadow-[0_0_18px_rgba(255,255,255,.18)] md:h-44 md:w-44" />}
          {config?.showName !== false && <p className="vielusos-title text-4xl font-light uppercase leading-none tracking-[0.32em] text-white md:text-6xl">{title.toUpperCase()}</p>}
          {config?.showTagline !== false && <h1 className="vielusos-title mt-5 text-lg font-light uppercase tracking-[0.24em] text-white/85 md:text-2xl">POWER OF EMOTION</h1>}
        </div>
      </div>
    </section>
  );
}
