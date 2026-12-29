// Testes do portal no navegador (Playwright + node:test): abrem o portal de verdade contra a API e um banco de teste.
// Rodar: com a API em :3333 e o portal em :3000 (com o seed do banco), `node --test apps/web/e2e/*.test.mjs`.
// Variáveis: PORTAL_URL (padrão http://localhost:3000) e API_URL (padrão http://localhost:3333).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// require (e não import): acha o Playwright instalado no projeto ou no sistema (NODE_PATH).
const { chromium } = createRequire(import.meta.url)('playwright');

const PORTAL = process.env.PORTAL_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:3333';
const GESTOR = { email: 'gestor@alpha.com', password: 'admin123' };
const SUPER = { email: 'admin@checkon.com', password: 'admin123' };
// Nomes únicos: o teste pode rodar de novo no mesmo banco.
const RUN = Date.now().toString(36).toUpperCase();

let browser;

/** Página nova com a lista de erros de JavaScript da tela (um erro na tela reprova o teste). */
async function newPage() {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, locale: 'pt-BR' });
  page.jsErrors = [];
  page.on('pageerror', (e) => page.jsErrors.push(e.message));
  return page;
}

async function login(page, who) {
  await page.goto(`${PORTAL}/login`, { waitUntil: 'networkidle' });
  await page.fill('#email', who.email);
  await page.fill('#password', who.password);
  await page.click('button[type=submit]');
  await page.waitForURL(/\/dashboard/, { timeout: 60_000 });
}

/** Token da API para preparar dados (mais rápido e estável que pela tela). */
async function apiToken(who) {
  const res = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(who) });
  assert.ok(res.ok, `login na API: ${res.status}`);
  return (await res.json()).access_token;
}

async function api(token, method, path, body) {
  const res = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  assert.ok(res.ok, `${method} ${path}: ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

/** A tela abriu sem o aviso de erro do portal e sem erro de JavaScript. */
async function assertHealthy(page, where) {
  await page.waitForTimeout(800);
  assert.equal(await page.getByText('Não foi possível exibir esta tela').count(), 0, `${where}: a tela quebrou`);
  assert.deepEqual(page.jsErrors, [], `${where}: erro de JavaScript`);
}

before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

describe('Login', () => {
  test('senha errada mostra o aviso e não entra', async () => {
    const page = await newPage();
    await page.goto(`${PORTAL}/login`, { waitUntil: 'networkidle' });
    await page.fill('#email', GESTOR.email);
    await page.fill('#password', 'senha-errada-123');
    await page.click('button[type=submit]');
    await page.locator('[role=alert]').first().waitFor({ timeout: 20_000 });
    assert.match(page.url(), /\/login/);
    await page.close();
  });

  test('gestor entra e vê o painel', async () => {
    const page = await newPage();
    await login(page, GESTOR);
    await page.getByText('Painel do dia').first().waitFor();
    await assertHealthy(page, 'painel');
    await page.close();
  });
});

describe('Telas principais do gestor', () => {
  const paths = [
    '/dashboard',
    '/dashboard/escala',
    '/dashboard/executions',
    '/dashboard/ncs',
    '/dashboard/vehicles',
    '/dashboard/employees',
    '/dashboard/users',
    '/dashboard/routes',
    '/dashboard/fuel',
    '/dashboard/maintenance',
    '/dashboard/vencimentos',
    '/dashboard/settings',
  ];
  test('abrem sem quebrar', async () => {
    const page = await newPage();
    await login(page, GESTOR);
    for (const path of paths) {
      await page.goto(`${PORTAL}${path}`, { waitUntil: 'networkidle' });
      await assertHealthy(page, path);
    }
    await page.close();
  });

  test('Usuários: "Conceder acesso" abre o formulário sem quebrar', async () => {
    const page = await newPage();
    await login(page, GESTOR);
    await page.goto(`${PORTAL}/dashboard/users`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Conceder acesso/ }).first().click();
    await page.getByRole('dialog').waitFor();
    await assertHealthy(page, 'usuários / novo');
    await page.close();
  });
});

describe('Escala', () => {
  let token;
  const name = `TESTE E2E ${RUN}`;
  before(async () => {
    token = await apiToken(GESTOR);
    const employee = await api(token, 'POST', '/employees', { name, jobTitle: 'MOTORISTA', matricula: `E2E-${RUN}` });
    // Um dia de trabalho hoje: a grade só mostra quem tem escala no mês.
    const today = new Date().toISOString().slice(0, 10);
    await api(token, 'PUT', '/assignments', { day: today, driverId: employee.id, shiftStart: '07:00', shiftEnd: '16:00', acceptRisk: true, riskNote: 'teste automático do portal' });
  });

  test('colaborador com dia de escala aparece na grade do mês', async () => {
    const page = await newPage();
    await login(page, GESTOR);
    await page.goto(`${PORTAL}/dashboard/escala`, { waitUntil: 'networkidle' });
    await page.getByText(name).first().waitFor({ timeout: 20_000 });
    await assertHealthy(page, 'escala');
    await page.close();
  });

  test('lançar no app e tirar do app', async () => {
    const page = await newPage();
    await login(page, GESTOR);
    await page.goto(`${PORTAL}/dashboard/escala`, { waitUntil: 'networkidle' });
    // Começa sem lançar (se um teste anterior deixou lançado, tira antes).
    const month = new Date().toISOString().slice(0, 7);
    await api(token, 'PUT', '/assignments/publication', { month, published: false });
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByText('ainda não lançada no app').waitFor();
    await page.getByRole('button', { name: 'Lançar no app' }).click();
    await page.getByText('lançada no app', { exact: false }).first().waitFor();
    await page.getByRole('button', { name: 'Tirar do app' }).first().click();
    await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Tirar do app' }).click();
    await page.getByText('ainda não lançada no app').waitFor();
    await assertHealthy(page, 'escala / lançar');
    await page.close();
  });

  test('assistente da escala automática abre no passo 1', async () => {
    const page = await newPage();
    await login(page, GESTOR);
    await page.goto(`${PORTAL}/dashboard/escala`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Escala automática' }).click();
    await page.getByRole('dialog').getByText('1. Frentes').waitFor();
    await assertHealthy(page, 'escala automática');
    await page.close();
  });
});

/** Lê o .xlsx baixado: nome da aba → linhas → valores das células (o suficiente para conferir os números). */
function readXlsx(path) {
  const files = createRequire(import.meta.url)('fflate').unzipSync(readFileSync(path));
  const xml = (name) => new TextDecoder().decode(files[name]);
  const text = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const strings = [...xml('xl/sharedStrings.xml').matchAll(/<si>(.*?)<\/si>/gs)].map((m) => text(m[1]));
  const names = [...xml('xl/workbook.xml').matchAll(/<sheet [^>]*?name="([^"]+)"/g)].map((m) => m[1]);
  return Object.fromEntries(names.map((name, i) => {
    const sheet = xml(`xl/worksheets/sheet${i + 1}.xml`);
    const rows = [...sheet.matchAll(/<row [^>]*?(?:\/>|>(.*?)<\/row>)/gs)].map((r) => [...(r[1] ?? '').matchAll(/<c ([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)].map(([, attrs, body]) => {
      const value = body?.match(/<v>(.*?)<\/v>/)?.[1];
      if (value === undefined) return '';
      return attrs.includes('t="s"') ? strings[Number(value)] : Number(value);
    }));
    return [name, { rows, xml: sheet }];
  }));
}

describe('Planilha de km', () => {
  const norte = `Norte ${RUN}`;
  const sul = `Sul ${RUN}`;
  const plate = `E${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${String(Date.now()).slice(-4)}`;

  before(async () => {
    const token = await apiToken(GESTOR);
    const [unit] = await api(token, 'GET', '/units');
    const fleet = await api(token, 'POST', '/fleets', { name: `Frota ${RUN}`, unitId: unit.id });
    const vehicle = await api(token, 'POST', '/vehicles', { plate, prefix: 'KM-01', fleetId: fleet.id });
    const fronts = [];
    for (const name of [norte, sul]) fronts.push(await api(token, 'POST', '/work-fronts', { name, unitId: unit.id }));
    // O próprio gestor registra as rotas: basta estar vinculado a um colaborador.
    const employee = await api(token, 'POST', '/employees', { name: `=KM ${RUN}`, jobTitle: 'MOTORISTA', matricula: `KM-${RUN}` });
    const me = await api(token, 'GET', '/auth/me');
    await api(token, 'PATCH', `/users/${me.id}`, { employeeId: employee.id });
    const driver = await apiToken(GESTOR);
    // Ontem, de hora em hora: 1000→1050 (Norte), 1050→1090 (Sul), falha de 25 km, 1115→1145 (Norte) e uma rota ainda aberta.
    const start = Date.now() - 24 * 3_600_000;
    const at = (hours) => new Date(start + hours * 3_600_000).toISOString();
    const leg = (hour, front, startKm, endKm) => ({
      clientId: randomUUID(), tripId: randomUUID(), vehicleId: vehicle.id, workFrontId: front.id, kind: 'IDA', destinationName: 'Pátio & Oficina', startKm, startedAt: at(hour),
      ...(endKm ? { endKm, endedAt: at(hour + 0.5) } : {}),
    });
    const legs = [leg(0, fronts[0], 1000, 1050), leg(1, fronts[1], 1050, 1090), leg(2, fronts[0], 1115, 1145), leg(3, fronts[1], 1145)];
    const { results } = await api(driver, 'POST', '/routes/sync', { legs });
    assert.equal(results.filter((r) => r.status === 'CREATED').length, 4, JSON.stringify(results));
  });

  async function download(page) {
    await page.getByRole('button', { name: 'Exportar planilha' }).click();
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /Planilha completa/ }).click()]);
    assert.match(file.suggestedFilename(), /^controle-de-km-\d{4}-\d{2}-\d{2}\.xlsx$/);
    return readXlsx(await file.path());
  }
  const rowOf = (sheet, first) => sheet.rows.find((r) => r[0] === first);

  test('traz o km por frente, por veículo e o que conferir', async () => {
    const page = await newPage();
    await login(page, GESTOR);
    await page.goto(`${PORTAL}/dashboard/routes`, { waitUntil: 'networkidle' });
    const book = await download(page);
    assert.deepEqual(Object.keys(book), ['Resumo', 'Por frente', 'Por veículo', 'Km por dia', 'Registros', 'A conferir']);
    assert.equal(rowOf(book.Resumo, norte)[2], 80);
    assert.equal(rowOf(book.Resumo, sul)[2], 40);
    assert.equal(rowOf(book['Por frente'], `Total ${norte}`)[4], 80);
    // Placa, prefixo, hodômetro inicial e final, km no hodômetro, em rota e sem registro.
    assert.deepEqual(rowOf(book['Por veículo'], plate).slice(0, 7), [plate, 'KM-01', 1000, 1145, 145, 120, 25]);
    assert.equal(rowOf(book['Km por dia'], plate).at(-1), 120);
    assert.equal(book.Registros.rows.filter((r) => r[5] === plate).length, 4);
    const reasons = book['A conferir'].rows.filter((r) => r[2] === plate).map((r) => r[0]);
    for (const reason of ['Km sem registro', 'Rota em andamento', 'Sem checklist']) assert.ok(reasons.includes(reason), `${reason}: ${reasons}`);
    // Os totais das abas batem entre si, e nada digitado vira fórmula.
    const total = rowOf(book.Resumo, 'Total')[2];
    assert.equal(rowOf(book['Km por dia'], 'Total').at(-1), total);
    assert.equal(book['Por veículo'].rows.find((r) => r[0] === 'Total')[5], total);
    assert.equal(book.Registros.rows.slice(3).reduce((sum, r) => sum + (r[12] || 0), 0), total);
    for (const { xml } of Object.values(book)) assert.ok(!xml.includes('<f>'));
    await assertHealthy(page, 'rotas / planilha');
    await page.close();
  });

  test('com filtro de frente, o km da outra frente não vira km sem registro', async () => {
    const page = await newPage();
    await login(page, GESTOR);
    await page.goto(`${PORTAL}/dashboard/routes`, { waitUntil: 'networkidle' });
    await page.getByRole('combobox', { name: 'Frente de trabalho' }).click();
    await page.getByRole('option', { name: norte }).click();
    const book = await download(page);
    assert.equal(rowOf(book.Resumo, 'Total')[2], 80);
    // ... km em rota, sem registro e nos filtros.
    assert.deepEqual(rowOf(book['Por veículo'], plate).slice(4, 8), [145, 120, 25, 80]);
    assert.equal(book.Registros.rows.filter((r) => r[5] === plate).length, 2);
    await assertHealthy(page, 'rotas / planilha filtrada');
    await page.close();
  });
});

describe('Erros do sistema', () => {
  test('o gestor não vê o menu; o administrador da plataforma vê a tela', async () => {
    const gestor = await newPage();
    await login(gestor, GESTOR);
    assert.equal(await gestor.getByRole('link', { name: 'Erros do sistema' }).count(), 0);
    await gestor.close();

    const admin = await newPage();
    await login(admin, SUPER);
    await admin.goto(`${PORTAL}/dashboard/erros`, { waitUntil: 'networkidle' });
    await admin.getByRole('heading', { name: /Erros do sistema/ }).waitFor();
    await assertHealthy(admin, 'erros do sistema');
    await admin.close();
  });
});
