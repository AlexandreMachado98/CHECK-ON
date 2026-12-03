import { Controller, Get, Header, Injectable, Logger } from '@nestjs/common';

/** Release do GitHub, só com o que interessa (o CI publica uma por versão do app, com o APK assinado). */
export interface GithubRelease {
  tag_name: string;
  draft?: boolean;
  published_at?: string | null;
  prerelease?: boolean;
  assets?: { name: string; browser_download_url: string; size?: number }[];
}

export interface AppVersion {
  versionName: string;
  versionCode: number;
  url: string;
  size: number;
  /** Quando a versão foi publicada (ISO): o app instala sozinho 24 h depois. */
  publishedAt: string | null;
}

const TAG = /^app-v(\d+(?:\.\d+)*)-(\d+)$/;

/** A versão mais nova do app entre as releases publicadas (sem rascunho, pré-lançamento nem APK de teste). */
export function latestAppVersion(releases: GithubRelease[]): AppVersion | null {
  let best: AppVersion | null = null;
  for (const release of releases) {
    if (release.draft || release.prerelease) continue;
    const match = TAG.exec(release.tag_name?.trim() ?? '');
    if (!match) continue;
    const apk = (release.assets ?? []).find((a) => /\.apk$/i.test(a.name) && !/teste/i.test(a.name));
    if (!apk) continue;
    const versionCode = Number(match[2]);
    if (!best || versionCode > best.versionCode) {
      best = { versionName: match[1], versionCode, url: apk.browser_download_url, size: apk.size ?? 0, publishedAt: release.published_at ?? null };
    }
  }
  return best;
}

const RELEASES_URL = 'https://api.github.com/repos/AlexandreMachado98/CHECK-ON/releases?per_page=15';
/**
 * A consulta ao GitHub fica guardada por 1 minuto: o app pode perguntar a cada abertura sem esbarrar no limite do
 * GitHub, e uma versão recém-publicada aparece para os celulares em até ~1 minuto.
 */
const CACHE_MS = 60 * 1000;

@Injectable()
export class AppVersionService {
  private readonly logger = new Logger(AppVersionService.name);
  private cache: { at: number; value: AppVersion | null } | null = null;

  constructor(private readonly fetcher: typeof fetch = fetch) {}

  /** Versão mais nova publicada; null se não deu para saber (o app tenta de novo depois). */
  async latest(now = Date.now()): Promise<AppVersion | null> {
    if (this.cache && now - this.cache.at < CACHE_MS) return this.cache.value;
    try {
      const response = await this.fetcher(RELEASES_URL, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'CHECK-ON-api' },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`GitHub respondeu ${response.status}`);
      const value = latestAppVersion((await response.json()) as GithubRelease[]);
      this.cache = { at: now, value };
      return value;
    } catch (error) {
      this.logger.warn(`Não foi possível consultar a versão do app: ${(error as Error).message}`);
      // Mantém a última resposta boa, se houver.
      return this.cache?.value ?? null;
    }
  }
}

/** Versão mais nova do aplicativo (pública: o app consulta ao abrir, logado ou não). */
@Controller('public/app-version')
export class AppVersionController {
  constructor(private readonly service: AppVersionService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=30')
  async latest() {
    return { latest: await this.service.latest() };
  }
}
