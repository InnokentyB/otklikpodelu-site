// The candidate chooses the relationship. Never infer proof from a non-empty field.
export function review(rows, conditions) {
  const groups = {
    direct: [], related: [], gaps: [],
    questions: conditions.split('\n').map(line => line.trim()).filter(Boolean),
  };
  for (const [index, row] of rows.entries()) {
    const task = row.task?.trim();
    const proof = row.proof?.trim();
    const invalid = (field, message) => ({ error: { index, field, message } });
    if (!task && !proof) continue;
    if (!task) return invalid('task', 'Укажите, к какому требованию относится этот пример.');
    if (!['direct', 'related', 'none'].includes(row.level)) {
      return invalid('level', 'Выберите, какой у вас опыт по этой задаче.');
    }
    if (row.level === 'none') {
      groups.gaps.push(proof ? task + ' — ' + proof : task);
    } else {
      if (!proof) return invalid('proof', 'Приведите пример или измените оценку опыта.');
      groups[row.level].push({task, proof});
    }
  }
  if (!Object.values(groups).some(group => group.length)) {
    return { error: { index: 0, field: 'task', message: 'Добавьте требование или вопрос работодателю.' } };
  }
  return groups;
}

if (typeof document !== 'undefined') setupChecklist();

function setupChecklist() {
  const byId = id => document.getElementById(id);
  const element = (tag, text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  };
  // Only fixed action names. The page has no analytics endpoint or network access.
  const action = name => document.dispatchEvent(new CustomEvent('otklik:action', { detail: name }));
  const result = byId('result');
  const summary = byId('summary');
  const pairs = byId('pairs');
  const add = byId('add-task');
  const questions = byId('employer-questions');
  const rows = [];
  let started = false;

  function field(row, id, label, hint) {
    const title = element('label', label);
    title.htmlFor = id;
    const input = document.createElement('textarea');
    input.id = id;
    input.rows = 2;
    input.maxLength = 500;
    input.placeholder = hint;
    input.autocomplete = 'off';
    input.spellcheck = false;
    row.append(title, input);
    return input;
  }

  function addRow() {
    const number = rows.length + 1;
    const row = element('div', '');
    const task = field(row, 'task-' + number, number + '. Требование из вакансии', 'Например, проводить интервью с клиентами');
    const level = document.createElement('fieldset');
    level.append(element('legend', 'Мой опыт'));
    for (const [value, text] of [['direct', 'Делал сам'], ['related', 'Есть похожий опыт'], ['none', 'Не делал']]) {
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.value = value;
      radio.name = 'experience-' + number;
      const label = element('label', '');
      label.append(radio, text);
      level.append(label);
    }
    row.append(level);
    const proof = field(row, 'proof-' + number, 'Мой пример', 'Что сделали лично вы? Какой получили результат?');
    level.onchange = event => {
      const gap = event.target.value === 'none';
      proof.labels[0].textContent = gap ? 'Что пока не делал (необязательно)' :
        event.target.value === 'related' ? 'Похожий опыт и его ограничения' : 'Мой пример';
      proof.placeholder = gap ? 'Например, договоры подписывал отдел продаж' :
        event.target.value === 'related' ? 'Например, писал тесты только в учебном проекте' :
        'Что сделали лично вы? Какой получили результат?';
    };
    pairs.append(row);
    rows.push({task, level, proof});
    add.hidden = number === 3;
    return task;
  }
  addRow();
  add.onclick = () => addRow().focus();

  function resetResult() {
    result.hidden = true;
    summary.replaceChildren();
    copyStatus.textContent = '';
    if (!started) {
      started = true;
      action('tool_start');
    }
  }
  byId('worksheet').addEventListener('input', event => {
    resetResult();
    const field = event.target.closest('fieldset') || event.target;
    if (field.hasAttribute('aria-invalid')) clearError();
  });

  function clearError() {
    const field = pairs.querySelector('[aria-invalid]');
    if (!field) return;
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
    byId('warning').remove();
  }

  function missing({ index, field, message }) {
    const input = rows[index][field];
    const warning = element('p', message);
    warning.id = 'warning';
    warning.setAttribute('role', 'alert');
    input.after(warning);
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', warning.id);
    (input.querySelector('input') || input).focus({preventScroll:true});
    input.scrollIntoView({block:'center'});
  }

  byId('build').onclick = () => {
    clearError();
    const groups = review(rows.map(({task, proof, level}) => ({
      task: task.value, proof: proof.value, level: level.querySelector(':checked')?.value,
    })), questions.value);
    if (groups.error) return missing(groups.error);
    summary.replaceChildren();
    for (const [key, title] of [
      ['direct', 'Мои примеры для резюме'],
      ['related', 'Похожий опыт — уточните, чем отличалась задача'],
      ['gaps', 'Пока не делал'],
      ['questions', 'Вопросы работодателю'],
    ]) {
      if (!groups[key].length) continue;
      const list = document.createElement('ul');
      list.dataset.group = key;
      for (const item of groups[key]) {
        if (typeof item === 'string') {
          list.append(element('li', item));
          continue;
        }
        const li = document.createElement('li');
        const requirement = element('span', 'Из вакансии — ' + item.task);
        requirement.className = 'requirement';
        const proof = element('span', item.proof);
        proof.className = 'personal-proof';
        li.append(requirement, proof);
        list.append(li);
      }
      summary.append(element('h4', title), list);
    }
    byId('letter-tip').hidden = !groups.direct.length;
    copyStatus.textContent = '';
    result.hidden = false;
    result.focus({preventScroll:true});
    result.scrollIntoView({block:'start'});
    action('tool_result');
  };

  byId('save-result').onclick = () => {
    const link = document.createElement('a');
    link.download = 'moy-chek-list.txt';
    link.href = URL.createObjectURL(new Blob([summary.innerText], {type:'text/plain;charset=utf-8'}));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  };

  function enableCopy(button, source, eventName) {
    const status = element('span', '');
    status.setAttribute('role', 'status');
    button.after(status);
    button.onclick = async () => {
      const text = source.innerText;
      try {
        await navigator.clipboard.writeText(text);
        if (eventName) action(eventName);
        if (text === source.innerText) status.textContent = ' Скопировано';
      } catch {
        if (text === source.innerText) status.textContent = ' Выделите текст и скопируйте вручную.';
      }
    };
    return status;
  }
  const copyStatus = enableCopy(byId('copy-result'), summary);
  for (const quote of document.querySelectorAll('.example details[name] blockquote')) {
    const button = element('button', 'Скопировать пример');
    button.type = 'button';
    quote.after(button);
    enableCopy(button, quote, 'example_copy');
  }
  // Keep the access status readable without JS and when following a saved link.
  const access = byId('access');
  access.open = location.hash === '#access';
  if (access.open) action('early_access_intent');
  window.addEventListener('hashchange', () => {
    if (location.hash === '#access') access.open = true;
  });
  for (const details of document.querySelectorAll('.example details, #access')) {
    let wasOpen = details.open;
    details.addEventListener('toggle', () => {
      if (!wasOpen && details.open) action(details.id === 'access' ? 'early_access_intent' : 'example_open');
      wasOpen = details.open;
    });
  }
  for (const link of document.querySelectorAll('a[href="#example"]')) {
    link.addEventListener('click', () => action('example_open'));
  }
  document.querySelector('#checklist [download]').onclick = () => action('template_download');
  byId('worksheet').hidden = false;
  byId('manual').hidden = true;
}
