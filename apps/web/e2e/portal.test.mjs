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
    '/dashboard/bafometro',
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

describe('Bafômetro', () => {
  const serial = `BAF-${RUN}`;
  // PNG de 1 pixel: o suficiente para a API aceitar como imagem.
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  let overId;
  let driverName;

  before(async () => {
    // Quem liga a função é o administrador da empresa: o da plataforma entra no painel dela.
    const platform = await apiToken(SUPER);
    const tenants = await api(platform, 'GET', '/admin/tenants');
    const alpha = (Array.isArray(tenants) ? tenants : tenants.items ?? tenants.data).find((t) => /alpha/i.test(t.name));
    const inside = await api(platform, 'POST', `/admin/tenants/${alpha.id}/access`);
    await api(inside.access_token, 'PATCH', '/company', { breathEnabled: true, breathLimit: 0 });

    const token = await apiToken(GESTOR);
    const device = await api(token, 'POST', '/breath-devices', { brand: 'Etilo', model: 'E2E', serialNumber: serial, calibrationExpiresAt: '2020-01-01' });
    // Dois motoristas: um testado pelo próprio gestor (vínculo) e depois trocado, para o gestor poder decidir.
    driverName = `=Bafo ${RUN}`;
    const driver = await api(token, 'POST', '/employees', { name: driverName, jobTitle: 'MOTORISTA', matricula: `BF-${RUN}` });
    const other = await api(token, 'POST', '/employees', { name: `Outro ${RUN}`, jobTitle: 'MOTORISTA', matricula: `BO-${RUN}` });
    const me = await api(token, 'GET', '/auth/me');
    await api(token, 'PATCH', `/users/${me.id}`, { employeeId: driver.id });
    const app = await apiToken(GESTOR);
    const upload = async () => {
      const form = new FormData();
      form.append('file', new Blob([PNG], { type: 'image/png' }), 'foto.png');
      const res = await fetch(`${API}/mobile/breath-tests/photos`, { method: 'POST', headers: { authorization: `Bearer ${app}` }, body: form });
      assert.equal(res.status, 201, await res.clone().text());
      return (await res.json()).photoKey;
    };
    const photoKey = await upload();
    const send = (body) => api(app, 'POST', '/mobile/breath-tests', { clientId: randomUUID(), deviceId: device.id, photoKey, signatureKey: photoKey, ...body });
    const over = { clientId: randomUUID(), resultMgL: 0.12, testedAt: new Date(Date.now() - 40 * 60_000).toISOString() };
    assert.equal((await send(over)).status, 'ACIMA');
    assert.equal((await send(over)).result, 'DUPLICATE');
    // O app recebe o próprio teste e o aparelho no pacote do dia.
    const pack = await api(app, 'GET', '/mobile/bootstrap');
    assert.equal(pack.breath.tests.at(-1).status, 'ACIMA');
    assert.ok(pack.breath.devices.some((d) => d.id === device.id && d.calibrationExpired));
    // Foto e assinatura não têm endereço público.
    for (const url of [`${API}/uploads/${photoKey}`, `${API}/fotos/${photoKey}`, `${API}/storage/fotos/${photoKey}`]) assert.notEqual((await fetch(url)).status, 200, url);
    const report = await api(token, 'GET', '/breath-tests?period=7d');
    overId = report.tests.find((t) => t.driver.name === driverName).id;
    assert.ok(!JSON.stringify(report).includes('breath-photos'));
    assert.equal((await fetch(`${API}/breath-tests/${overId}/photo`)).status, 401);
    assert.equal((await fetch(`${API}/breath-tests/${overId}/photo`, { headers: { authorization: `Bearer ${token}` } })).status, 200);
    // Ninguém decide sobre o próprio teste.
    const own = await fetch(`${API}/breath-tests/${overId}/decision`, { method: 'PUT', headers: { authorization: `Bearer ${app}`, 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'LIBERADO', note: 'eu mesmo' }) });
    assert.equal(own.status, 403);
    await api(app, 'PATCH', `/users/${me.id}`, { employeeId: other.id });
    // O outro motorista sai para rota sem teste: vira pendência.
    const [unit] = await api(token, 'GET', '/units');
    const fleet = await api(token, 'POST', '/fleets', { name: `Frota BF ${RUN}`, unitId: unit.id });
    const letter = () => String.fromCharCode(65 + Math.floor(Math.random() * 26));
    const vehicle = await api(token, 'POST', '/vehicles', { plate: `B${letter()}${letter()}${String(Date.now()).slice(-4)}`, fleetId: fleet.id });
    const { results } = await api(await apiToken(GESTOR), 'POST', '/routes/sync', { legs: [{ clientId: randomUUID(), tripId: randomUUID(), vehicleId: vehicle.id, kind: 'IDA', destinationName: 'Obra', startKm: 100, startedAt: new Date().toISOString() }] });
    assert.equal(results[0].status, 'CREATED', JSON.stringify(results));
  });

  test('gestor vê a foto, corrige, decide e baixa a planilha e os PDFs', async () => {
    const page = await newPage();
    await login(page, GESTOR);
    await page.goto(`${PORTAL}/dashboard/bafometro`, { waitUntil: 'networkidle' });
    await page.getByRole('row', { name: new RegExp(driverName) }).getByText('Não pode dirigir').waitFor();
    await page.getByRole('tab', { name: 'Histórico' }).click();
    await page.getByRole('button', { name: `Ver o teste de ${driverName}` }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByAltText('Foto do visor do bafômetro').waitFor();
    await dialog.getByLabel('Justificativa *').fill('Aguardando novo teste');
    await dialog.getByRole('button', { name: 'Afastar' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: `Ver o teste de ${driverName}` }).click();
    await dialog.getByRole('button', { name: 'Corrigir resultado' }).click();
    await dialog.getByLabel('Resultado que está na foto (mg/L) *').fill('0,10');
    await dialog.getByLabel('Motivo da correção *').fill('Digitado errado');
    await dialog.getByRole('button', { name: 'Salvar correção' }).click();
    await dialog.waitFor({ state: 'hidden' });

    const [sheet] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Baixar planilha' }).click()]);
    assert.match(sheet.suggestedFilename(), /^bafometro-\d{4}-\d{2}-\d{2}\.xlsx$/);
    const book = readXlsx(await sheet.path());
    assert.deepEqual(Object.keys(book), ['Resumo', 'Por motorista', 'Registros', 'Pendências', 'Aparelhos']);
    const row = book.Registros.rows.find((r) => r[2] === driverName);
    assert.deepEqual([row[5], row[6], row[7], row[11]], ['Acima do limite', 0.1, 0, 'Afastado']);
    assert.match(row[14], /Era 0,12 mg\/L/);
    assert.ok(book.Pendências.rows.some((r) => r[4] === 'Saiu para rota sem teste válido'), 'saída sem teste');
    assert.equal(book.Aparelhos.rows.find((r) => r[2] === serial)[4], 'Vencida');
    for (const { xml } of Object.values(book)) assert.ok(!xml.includes('<f>'));

    const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Relatório PDF' }).click()]);
    assert.match(pdf.suggestedFilename(), /^bafometro-.*\.pdf$/);
    assert.equal(readFileSync(await pdf.path()).subarray(0, 4).toString(), '%PDF');
    await page.getByRole('button', { name: `Ver o teste de ${driverName}` }).click();
    const [single] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Baixar PDF' }).click()]);
    assert.match(single.suggestedFilename(), /^teste-bafometro-.*\.pdf$/);
    if (process.env.E2E_OUT) {
      for (const file of [sheet, pdf, single]) await file.saveAs(`${process.env.E2E_OUT}/${file.suggestedFilename()}`);
      await page.screenshot({ path: `${process.env.E2E_OUT}/detalhe.png` });
      await page.keyboard.press('Escape');
      await page.screenshot({ path: `${process.env.E2E_OUT}/historico.png` });
      await page.getByRole('tab', { name: 'Hoje' }).click();
      await page.screenshot({ path: `${process.env.E2E_OUT}/hoje.png` });
    }
    await assertHealthy(page, 'bafômetro');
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
