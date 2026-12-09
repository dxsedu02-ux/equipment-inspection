const $ = id => document.getElementById(id);
const make = (tag, value, className) => {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  if (className) node.className = className;
  return node;
};
const preview = window.LOCAL_PREVIEW;
const api = window.INSPECTION_API;
const sessionKey = 'inspection-access';
let accessCode = sessionStorage.getItem(sessionKey) || '';
let equipment = [];
let visible = [];
let pendingOperation = 0;

function notice(text = '', error = false) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
  $('notice').dataset.error = error;
}

function equipmentUrl(code) {
  const target = new URL(location.href);
  target.search = new URLSearchParams({equipment: code});
  target.hash = '';
  return target.href;
}

async function request(action, payload = {}) {
  if (preview) {
    if (action === 'list') {
      const dates = JSON.parse(localStorage.getItem('preview-dates') || '{}');
      return {equipment: preview.map(item => ({...item, last: dates[item.code] || item.last}))};
    }
    const date = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul'}).format(new Date());
    const dates = JSON.parse(localStorage.getItem('preview-dates') || '{}');
    dates[payload.equipmentCode] = date;
    localStorage.setItem('preview-dates', JSON.stringify(dates));
    return {id: payload.requestId, date, status: payload.answers.some(item => item.status === '이상') ? '이상' : '정상'};
  }
  let result;
  try {
    const response = await fetch(api, {method:'POST', body: JSON.stringify({action, accessCode, ...payload}),
      headers: {'Content-Type':'text/plain;charset=UTF-8'}, credentials:'omit', cache:'no-store',
      signal: AbortSignal.timeout(30000)});
    result = await response.json();
  } catch (_) {
    throw new Error('서버에 연결할 수 없습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.');
  }
  if (!result.ok) throw Object.assign(new Error(result.message), {code: result.code});
  return result;
}

function showAccess() {
  pendingOperation++;
  sessionStorage.removeItem(sessionKey);
  accessCode = '';
  equipment = [];
  $('key').value = '';
  $('rows').replaceChildren();
  $('inspection').replaceChildren();
  $('catalog').hidden = $('inspection').hidden = $('logout').hidden = true;
  $('access').hidden = false;
}

async function load() {
  const operation = ++pendingOperation;
  try {
    const result = await request('list');
    if (operation !== pendingOperation) return;
    equipment = result.equipment;
    if (!preview) sessionStorage.setItem(sessionKey, accessCode);
    $('access').hidden = true;
    $('logout').hidden = Boolean(preview);
    const lines = [...new Set(equipment.map(item => item.line).filter(Boolean))].sort();
    const selected = $('line').value;
    $('line').replaceChildren(new Option('전체 구역', ''), ...lines.map(line => new Option(line, line)));
    if (lines.includes(selected)) $('line').value = selected;
    $('total').textContent = equipment.length;
    $('areas').textContent = lines.length;
    $('daily').textContent = equipment.filter(item => item.cycle === '매일').length;
    renderRoute();
  } catch (error) {
    if (operation !== pendingOperation) return;
    showAccess();
    notice(error.message, true);
  }
}

function renderList() {
  const query = $('search').value.toLocaleLowerCase().trim();
  const line = $('line').value;
  visible = equipment.filter(item => (!line || item.line === line) &&
    [item.name, item.code, item.owner].join(' ').toLocaleLowerCase().includes(query));
  $('count').textContent = `${equipment.length}대 중 ${visible.length}대`;
  $('empty').hidden = Boolean(visible.length);
  $('print-all').disabled = !visible.length;
  $('rows').replaceChildren(...visible.map(item => {
    const row = make('tr');
    const name = make('td');
    name.append(make('span', item.name, 'equipment-name'),make('span', item.code, 'code'));
    const locationCell = make('td');
    locationCell.append(make('span', item.line || '–', 'badge'));
    const actions = make('div', '', 'row-actions');
    const check = make('a', '점검 시작', 'primary');
    check.href = equipmentUrl(item.code);
    check.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      history.pushState({}, '', check.href);
      notice();
      renderRoute();
      window.scrollTo(0, 0);
    });
    const qr = make('button', 'QR', 'secondary');
    qr.type = 'button';
    qr.setAttribute('aria-label', item.name + ' QR 라벨');
    qr.addEventListener('click', () => showQr([item]));
    actions.append(check, qr);
    const cell = make('td');
    cell.append(actions);
    row.append(name, locationCell, make('td', item.cycle || '–'), make('td', item.owner || '–'), make('td', item.last || '–'), cell);
    return row;
  }));
}

function renderRoute() {
  const code = new URLSearchParams(location.search).get('equipment');
  const current = equipment.find(item => item.code === code);
  $('catalog').hidden = Boolean(current);
  $('inspection').hidden = !current;
  if (current) {
    renderInspection(current);
    return;
  }
  if (code) notice('등록된 설비를 찾을 수 없습니다. 설비 목록에서 선택해 주세요.', true);
  renderList();
}

function returnToList() {
  const page = new URL(location.href);
  page.search = '';
  page.hash = '';
  history.pushState({}, '', page);
  renderRoute();
  window.scrollTo(0, 0);
}

function renderInspection(item) {
  const header = make('div', '', 'panel-heading');
  const heading = make('h2', item.name);
  heading.tabIndex = -1;
  const back = make('button', '목록으로', 'secondary');
  back.type = 'button';
  back.addEventListener('click', () => { notice(); returnToList(); });
  header.append(heading, back);
  const meta = make('div', '', 'form-meta');
  meta.append(make('span', item.code, 'badge'), make('span', [item.line, item.cycle].filter(Boolean).join(' · ')),
    make('span', item.type ? item.type + ' 점검 기준' : '점검 기준 미등록'));
  $('inspection').replaceChildren(header, meta);
  heading.focus({preventScroll: true});
  if (!item.items.length) return;
  const form = make('form');
  const inspector = make('input');
  inspector.required = true;
  inspector.maxLength = 50;
  inspector.autocomplete = 'name';
  inspector.placeholder = '이름을 입력하세요';
  const inspectorLabel = make('label', '점검자');
  inspectorLabel.append(inspector);
  form.append(inspectorLabel);
  const groups = item.items.map(({title, standard}, index) => {
    const field = make('fieldset', '', 'check');
    const choices = make('div', '', 'choices');
    const inputs = ['정상','이상'].map(status => {
      const label = make('label', '', status === '이상' ? 'choice abnormal' : 'choice');
      const input = make('input');
      input.type = 'radio';
      input.name = `status-${index}`;
      input.value = status;
      input.required = true;
      label.append(input, document.createTextNode(status));
      choices.append(label);
      return input;
    });
    field.append(make('legend', title), make('p', '기준 · ' + standard, 'standard'), choices);
    form.append(field);
    return inputs;
  });
  const memo = make('textarea');
  memo.maxLength = 500;
  memo.rows = 3;
  memo.placeholder = '이상 상태와 조치 내용을 입력하세요.';
  const memoLabel = make('label', '', 'memo');
  const memoTitle = make('span', '메모 (선택)');
  memoLabel.append(memoTitle, memo);
  const button = make('button', preview ? '미리보기 기록 저장' : '점검 결과 저장', 'primary submit');
  button.type = 'submit';
  form.append(memoLabel, button);
  $('inspection').append(form);
  form.addEventListener('change', () => {
    memo.required = groups.some(inputs => inputs[1].checked);
    memoTitle.textContent = memo.required ? '이상 내용 및 조치 사항 (필수)' : '메모 (선택)';
  });
  let lastPayload = '';
  let requestId = '';
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const answers = item.items.map(({id}, index) => ({id, status: groups[index].find(input => input.checked).value}));
    const payload = {equipmentCode:item.code, inspector:inspector.value.trim(), memo:memo.value.trim(), answers};
    if (!payload.inspector || (memo.required && !payload.memo)) {
      notice('점검자와 필수 메모를 확인해 주세요.', true);
      return;
    }
    const serialized = JSON.stringify(payload);
    if (serialized !== lastPayload) {
      requestId = crypto.randomUUID();
      lastPayload = serialized;
    }
    for (const control of form.elements) control.disabled = true;
    back.disabled = $('logout').disabled = true;
    notice('점검 결과를 저장하는 중입니다.');
    try {
      const result = await request('save', {...payload, requestId});
      item.last = result.date > item.last ? result.date : item.last;
      notice(`${preview ? '미리보기 기록을 저장했습니다' : 'Google Sheets에 저장했습니다'}. ${item.name} · ${result.status} · ${result.date}`);
      returnToList();
    } catch (error) {
      if (error.code === 'AUTH') showAccess();
      notice(error.message, true);
      for (const control of form.elements) control.disabled = false;
      if (error.code === 'STALE') {
        const refresh = make('button', '목록 새로 불러오기', 'secondary');
        refresh.type = 'button';
        refresh.addEventListener('click', () => { notice(); load(); });
        back.parentElement.append(refresh);
      }
      $('notice').scrollIntoView({block: 'nearest'});
    } finally {
      back.disabled = $('logout').disabled = false;
    }
  });
}

function showQr(items) {
  try {
    $('labels').replaceChildren(...items.map(item => {
      const url = equipmentUrl(item.code);
      const matrix = qrcode(0, 'M');
      matrix.addData(url);
      matrix.make();
      const canvas = make('canvas');
      const modules = matrix.getModuleCount();
      const step = 6;
      canvas.width = canvas.height = (modules + 8) * step;
      canvas.setAttribute('role','img');
      canvas.setAttribute('aria-label', item.code + ' 설비 점검 QR');
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle = '#000';
      for (let row = 0; row < modules; row++) {
        for (let col = 0; col < modules; col++) {
          if (matrix.isDark(row,col)) ctx.fillRect((col + 4) * step,(row + 4) * step,step,step);
        }
      }
      const label = make('article', '', 'qr-label');
      label.append(canvas, make('strong', item.name), make('span', item.code, 'code'));
      return label;
    }));
    $('qr').showModal();
  } catch (_) {
    notice('QR을 생성하지 못했습니다. 사이트를 새로고침한 뒤 다시 시도해 주세요.', true);
  }
}

$('login').addEventListener('submit', async event => {
  event.preventDefault();
  accessCode = $('key').value.trim();
  const button = event.currentTarget.querySelector('button');
  button.disabled = true;
  notice('설비 목록을 불러오는 중입니다.');
  await load();
  if (!$('access').hidden && !accessCode) { $('key').focus(); }
  else notice();
  button.disabled = false;
});
$('logout').addEventListener('click', () => { showAccess(); notice(); $('key').focus(); });
$('search').addEventListener('input', renderList);
$('line').addEventListener('change', renderList);
$('print-all').addEventListener('click', () => showQr(visible));
$('close-qr').addEventListener('click', () => $('qr').close());
$('print-qr').addEventListener('click', () => window.print());
window.addEventListener('popstate', () => { if ($('access').hidden && equipment.length) { notice(); renderRoute(); } });

if (preview) {
  $('mode').textContent = '로컬 미리보기';
  $('mode').hidden = false;
  load();
} else if (!api) {
  notice('운영용 Google Apps Script 연결을 준비 중입니다.');
} else if (accessCode) {
  load();
} else {
  showAccess();
}

