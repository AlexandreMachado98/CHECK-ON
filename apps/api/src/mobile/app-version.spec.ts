import { describe, expect, it, vi } from 'vitest';
import { AppVersionService, latestAppVersion, type GithubRelease } from './app-version';

const rel = (tag: string, apk = `checkon-${tag}.apk`, extra: Partial<GithubRelease> = {}): GithubRelease => ({
  tag_name: tag, published_at: '2026-12-02T20:00:00Z', assets: [{ name: apk, browser_download_url: `https://x/${apk}`, size: 2_000_000 }], ...extra,
});

describe('Versão do aplicativo', () => {
  it('escolhe a release do app com maior código, ignorando rascunho, pré-lançamento, APK de teste e outras tags', () => {
    const latest = latestAppVersion([
      rel('app-v1.4.34-47'),
      rel('app-v1.5.0-50', 'checkon-1.5.0.apk', { draft: true }),
      rel('app-v1.4.40-49', 'checkon-1.4.40.apk', { prerelease: true }),
      rel('app-v1.4.39-48', 'checkon-1.4.39-teste.apk'),
      rel('api-v2-99'),
      rel('app-v1.4.33-46'),
    ]);
    expect(latest).toEqual({ versionName: '1.4.34', versionCode: 47, url: 'https://x/checkon-app-v1.4.34-47.apk', size: 2_000_000, publishedAt: '2026-12-02T20:00:00Z' });
    expect(latestAppVersion([])).toBeNull();
  });

  it('guarda a consulta por 5 minutos e, se o GitHub falhar, devolve a última resposta boa', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => [rel('app-v1.4.34-47')] })
      .mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({}) });
    const service = new AppVersionService(fetcher as never);
    expect((await service.latest(0))?.versionCode).toBe(47);
    expect((await service.latest(60_000))?.versionCode).toBe(47);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect((await service.latest(6 * 60_000))?.versionCode).toBe(47);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('sem resposta boa nenhuma: null (o app tenta depois)', async () => {
    const service = new AppVersionService(vi.fn().mockRejectedValue(new Error('sem rede')) as never);
    expect(await service.latest()).toBeNull();
  });
});
